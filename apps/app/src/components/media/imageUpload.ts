import { z } from 'zod';
import { captureHandledError } from '@/observability/sentry';
import {
  asImageUploadError,
  assertImageUploadResponse,
  describeImageUploadCause,
  ImageUploadError,
  isAlreadyUploadedError,
} from './imageUploadErrors';
import type { ImageManipulatorContext, ImageRef, ImageResult } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import type { AppState as AppStateModule } from 'react-native';
import type { ImageUploadOperation, ImageUploadStage } from './imageUploadErrors';

type IssuedImageUpload = {
  readonly mediaId: string;
  readonly uploadUrl: string;
};

type NormalizedImage = {
  readonly body: ArrayBuffer;
  readonly contentType: 'image/png' | 'image/webp';
};

const imageUploadMaxDimension = 2048;
const imageUploadWebpQuality = 0.8;
const imageDimensionsSchema = z.object({
  height: z.number().finite().positive(),
  width: z.number().finite().positive(),
});

function getImageResizeDimensions(
  image: Pick<ImageRef, 'height' | 'width'>,
): { readonly height: number; readonly width: number } | null {
  const longestDimension = Math.max(image.width, image.height);
  if (longestDimension <= imageUploadMaxDimension) {
    return null;
  }

  const scale = imageUploadMaxDimension / longestDimension;
  return {
    height: Math.max(1, Math.min(imageUploadMaxDimension, Math.round(image.height * scale))),
    width: Math.max(1, Math.min(imageUploadMaxDimension, Math.round(image.width * scale))),
  };
}

async function createNormalizedImageBody(asset: ImagePickerAsset): Promise<NormalizedImage> {
  let context: ImageManipulatorContext | undefined;
  let sourceImage: ImageRef | undefined;
  let normalizedImage: ImageRef | undefined;
  let normalizedImageUri: string | undefined;

  try {
    const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
    context = ImageManipulator.manipulate(asset.uri);
    const assetDimensions = imageDimensionsSchema.safeParse(asset);
    const resizeDimensions = assetDimensions.success
      ? getImageResizeDimensions(assetDimensions.data)
      : undefined;
    if (resizeDimensions) {
      context.resize(resizeDimensions);
    }

    if (resizeDimensions !== undefined) {
      normalizedImage = await context.renderAsync();
    } else {
      sourceImage = await context.renderAsync();
      const decodedDimensions = imageDimensionsSchema.parse(sourceImage);
      const decodedResizeDimensions = getImageResizeDimensions(decodedDimensions);
      if (decodedResizeDimensions) {
        context.resize(decodedResizeDimensions);
        normalizedImage = await context.renderAsync();
      } else {
        normalizedImage = sourceImage;
      }
    }

    if (!normalizedImage) {
      throw new Error('Unable to render normalized image');
    }

    let contentType: NormalizedImage['contentType'] = 'image/webp';
    let result: ImageResult;
    try {
      result = await normalizedImage.saveAsync({
        compress: imageUploadWebpQuality,
        format: SaveFormat.WEBP,
      });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.startsWith(
          'The browser does not support encoding "image/webp" images. Got "image/png" instead.',
        )
      ) {
        throw error;
      }
      contentType = 'image/png';
      result = await normalizedImage.saveAsync({ format: SaveFormat.PNG });
    }
    normalizedImageUri = result.uri;

    let response: Response;
    try {
      response = await fetch(normalizedImageUri);
    } catch (error) {
      throw new ImageUploadError(
        { reason: 'transient', stage: 'transfer' },
        { ...describeImageUploadCause(error), failureKind: 'transport', operation: 'read' },
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new ImageUploadError(
        { reason: 'transient', stage: 'transfer' },
        {
          failureKind: 'http',
          operation: 'read',
          ...(Number.isFinite(response.status) ? { status: response.status } : {}),
        },
      );
    }
    try {
      return { body: await response.arrayBuffer(), contentType };
    } catch (error) {
      throw new ImageUploadError(
        { reason: 'transient', stage: 'transfer' },
        {
          ...describeImageUploadCause(error),
          failureKind: 'transport',
          operation: 'read',
          ...(Number.isFinite(response.status) ? { status: response.status } : {}),
        },
        { cause: error },
      );
    }
  } catch (error) {
    if (error instanceof ImageUploadError) {
      throw error;
    }
    throw new ImageUploadError(
      { reason: 'transient', stage: 'transfer' },
      { ...describeImageUploadCause(error), operation: 'normalize' },
      { cause: error },
    );
  } finally {
    for (const imageUri of new Set([
      normalizedImageUri,
      ...[sourceImage, normalizedImage].map((image) =>
        image && 'uri' in image && typeof image.uri === 'string' ? image.uri : undefined,
      ),
    ])) {
      if (imageUri) {
        releaseImagePreview(imageUri);
      }
    }
    if (normalizedImage && normalizedImage !== sourceImage) {
      normalizedImage.release();
    }
    sourceImage?.release();
    context?.release();
  }
}

export function releaseImagePreview(
  uri: string,
  revokeObjectUrl: (url: string) => void = URL.revokeObjectURL,
): void {
  if (uri.startsWith('blob:')) {
    revokeObjectUrl(uri);
  }
}

function assertSupportedImageAsset(asset: ImagePickerAsset): void {
  if (
    asset.file &&
    ([asset.mimeType, asset.file.type].some((mimeType) =>
      ['image/heic', 'image/heif'].includes(mimeType?.toLowerCase() ?? ''),
    ) ||
      /\.(heic|heif)$/i.test(asset.file.name))
  ) {
    throw new ImageUploadError(
      { reason: 'unsupported-format', stage: 'transfer' },
      { operation: 'normalize' },
    );
  }
}

export type ImageTransferResult = {
  /** The storage service already held this upload's source, so only completion can confirm it. */
  readonly alreadyUploaded: boolean;
};

/**
 * Transfers an already issued image; GraphQL actions retain their own lifecycle.
 *
 * Pass `completesUpload` only when the caller always completes the Media afterwards: a 409
 * `already_uploaded` means an earlier, possibly unvalidated PUT stored the source, and only
 * completion re-validates it.
 */
export async function transferImage(
  asset: ImagePickerAsset,
  uploadUrl: string,
  { completesUpload = false }: { readonly completesUpload?: boolean } = {},
): Promise<ImageTransferResult> {
  let operation: ImageUploadOperation = 'normalize';
  try {
    assertSupportedImageAsset(asset);
    const normalizedImage = await createNormalizedImageBody(asset);
    operation = 'put';
    let response: Response;
    try {
      response = await fetch(uploadUrl, {
        body: normalizedImage.body,
        headers: { 'content-type': normalizedImage.contentType },
        method: 'PUT',
      });
    } catch (error) {
      throw new ImageUploadError(
        { reason: 'transient', stage: 'transfer' },
        { ...describeImageUploadCause(error), failureKind: 'transport', operation: 'put' },
        { cause: error },
      );
    }
    await assertImageUploadResponse(response);
  } catch (error) {
    if (completesUpload && isAlreadyUploadedError(error)) {
      return { alreadyUploaded: true };
    }
    throw asImageUploadError(error, 'transfer', operation);
  }
  return { alreadyUploaded: false };
}

export type ImageUploadReportDiagnostics = {
  /** The transfer was accepted from a 409 `already_uploaded`, so a later failure may be a 422 the client never saw. */
  readonly alreadyUploaded?: boolean;
  readonly fallbackOperation?: ImageUploadOperation;
  /** Whether the app left the foreground at any point of this upload; undefined when unknown. */
  readonly leftForeground?: boolean;
  readonly stageElapsedMs?: number;
  readonly totalElapsedMs?: number;
};

export function reportImageUploadError(
  error: ImageUploadError,
  {
    alreadyUploaded,
    fallbackOperation,
    leftForeground,
    stageElapsedMs,
    totalElapsedMs,
  }: ImageUploadReportDiagnostics = {},
): void {
  try {
    const { failure, observation } = error;
    const operation =
      observation?.operation ??
      fallbackOperation ??
      (failure.stage === 'transfer' ? 'put' : failure.stage);
    const status =
      typeof observation?.status === 'number' && Number.isFinite(observation.status)
        ? observation.status
        : undefined;
    const tags: Record<string, string> = {
      'image_upload.operation': operation,
      'image_upload.reason': failure.reason,
      'image_upload.stage': failure.stage,
    };
    if (status !== undefined) {
      tags['image_upload.status'] = String(status);
    }
    if (observation?.code) {
      tags['image_upload.code'] = observation.code;
    }
    if (observation?.failureKind) {
      tags['image_upload.failure_kind'] = observation.failureKind;
    }
    if (observation?.causeName) {
      tags['image_upload.cause'] = observation.causeName;
    }
    if (alreadyUploaded) {
      tags['image_upload.already_uploaded'] = 'true';
    }
    if (leftForeground !== undefined) {
      tags['image_upload.left_foreground'] = String(leftForeground);
    }

    // Elapsed times stay out of tags and the fingerprint because every value would be unique.
    const context: Record<string, number> = {};
    if (stageElapsedMs !== undefined) {
      context.stageElapsedMs = stageElapsedMs;
    }
    if (totalElapsedMs !== undefined) {
      context.totalElapsedMs = totalElapsedMs;
    }

    captureHandledError(new ImageUploadError(failure, observation), context, {
      fingerprint: [
        'image-upload',
        failure.stage,
        operation,
        status !== undefined ? String(status) : (observation?.failureKind ?? 'unknown'),
      ],
      tags,
    });
  } catch {
    // Observability must not change the upload result.
  }
}

type ForegroundWatch = { readonly leftForeground: () => boolean; readonly stop: () => void };

// The JS app-state module is optional at this boundary, so a missing or mocked one only drops the signal.
async function watchForeground(): Promise<ForegroundWatch | undefined> {
  try {
    type ReactNativeModule = { readonly AppState?: typeof AppStateModule };
    const reactNative: ReactNativeModule & { readonly default?: ReactNativeModule } =
      await import('react-native');
    // Node's CommonJS interop exposes the package only as `default`; bundlers expose named exports.
    const AppState = reactNative.AppState ?? reactNative.default?.AppState;
    if (!AppState) {
      return undefined;
    }
    let left = AppState.currentState !== 'active';
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        left = true;
      }
    });
    return {
      leftForeground: () => left,
      stop: () => subscription.remove(),
    };
  } catch {
    return undefined;
  }
}

export async function uploadImage({
  asset,
  complete,
  isActive,
  issue,
}: {
  readonly asset: ImagePickerAsset;
  readonly complete?: (mediaId: string) => Promise<void>;
  readonly isActive: () => boolean;
  readonly issue: () => Promise<IssuedImageUpload>;
}): Promise<string | null> {
  if (!isActive()) {
    return null;
  }

  const foreground = await watchForeground();
  const startedAt = Date.now();
  let stageStartedAt = startedAt;
  let alreadyUploaded = false;

  let operation: ImageUploadOperation = 'issue';
  let issued: IssuedImageUpload;
  try {
    assertSupportedImageAsset(asset);
    issued = await issue();
    operation = 'normalize';
    if (!isActive()) {
      return null;
    }
    stageStartedAt = Date.now();
    ({ alreadyUploaded } = await transferImage(asset, issued.uploadUrl, {
      completesUpload: complete !== undefined,
    }));
    if (!isActive()) {
      return null;
    }

    if (complete) {
      operation = 'complete';
      stageStartedAt = Date.now();
      await complete(issued.mediaId);
    }
  } catch (error) {
    const stage: ImageUploadStage =
      operation === 'issue' ? 'issue' : operation === 'complete' ? 'complete' : 'transfer';
    const uploadError = asImageUploadError(error, stage, operation);
    try {
      if (isActive()) {
        const now = Date.now();
        reportImageUploadError(uploadError, {
          alreadyUploaded,
          fallbackOperation: operation,
          ...(foreground ? { leftForeground: foreground.leftForeground() } : {}),
          stageElapsedMs: now - stageStartedAt,
          totalElapsedMs: now - startedAt,
        });
      }
    } catch {
      // Observability must not change the upload result.
    }
    throw uploadError;
  } finally {
    foreground?.stop();
  }
  return isActive() ? issued.mediaId : null;
}
