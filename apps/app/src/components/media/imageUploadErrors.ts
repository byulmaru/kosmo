import { z } from 'zod';
import { GraphQLHttpError } from '@/relay/network';
import { RelayTransportError } from '@/relay/transportError';

export type ImageUploadStage = 'issue' | 'transfer' | 'complete';

export type ImageUploadOperation = 'issue' | 'normalize' | 'read' | 'put' | 'complete';

const imageUploadCodeSchema = z.enum([
  'unsupported_image',
  'content_type_mismatch',
  'size_limit_exceeded',
  'pixel_limit_exceeded',
  'dimension_limit_exceeded',
  'invalid_image',
]);

export type ImageUploadCode = z.infer<typeof imageUploadCodeSchema>;

/** How the failing operation ended, independent of the user-facing reason. */
export type ImageUploadFailureKind = 'transport' | 'http' | 'graphql' | 'exception';

export type ImageUploadObservation = {
  readonly causeName?: string;
  readonly code?: string;
  readonly failureKind?: ImageUploadFailureKind;
  readonly operation: ImageUploadOperation;
  readonly status?: number;
};

// Machine identifiers only, so a server or SDK cannot smuggle free text into Sentry tags.
const safeMachineCodePattern = /^[a-z][a-z0-9_]{0,63}$/;
const safeErrorNamePattern = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export type ImageUploadReason =
  | 'unsupported-format'
  | 'file-too-large'
  | 'image-too-large'
  | 'invalid-image'
  | 'transient';

export type ImageUploadFailure = {
  readonly reason: ImageUploadReason;
  readonly stage: ImageUploadStage;
};

export class ImageUploadError extends Error {
  readonly failure: ImageUploadFailure;
  readonly observation?: ImageUploadObservation;

  constructor(
    failure: ImageUploadFailure,
    observation?: ImageUploadObservation,
    options?: ErrorOptions,
  ) {
    super('Image upload failed', options);
    this.name = 'ImageUploadError';
    this.failure = failure;
    this.observation = observation;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function safeMachineCode(value: unknown): string | undefined {
  return typeof value === 'string' && safeMachineCodePattern.test(value) ? value : undefined;
}

function firstGraphQLErrorCode(errors: unknown): string | undefined {
  if (!Array.isArray(errors)) {
    return undefined;
  }
  for (const error of errors) {
    const code = isRecord(error) && isRecord(error.extensions) ? error.extensions.code : undefined;
    if (typeof code === 'string') {
      return safeMachineCode(code.toLowerCase());
    }
  }
  return undefined;
}

/** GraphQL errors that arrived with a response, so callers can reject without losing their code. */
export class ImageUploadGraphQLError extends Error {
  readonly errors: readonly unknown[];

  constructor(message: string, errors: readonly unknown[]) {
    super(message);
    this.name = 'ImageUploadGraphQLError';
    this.errors = errors;
  }
}

type ImageUploadCauseObservation = Omit<ImageUploadObservation, 'operation'>;

/** Derives bounded diagnostics from an original error without its message, URI, or stack. */
export function describeImageUploadCause(error: unknown): ImageUploadCauseObservation {
  const causeName =
    error instanceof Error && safeErrorNamePattern.test(error.name) ? error.name : undefined;
  const base = causeName ? { causeName } : {};

  if (error instanceof RelayTransportError) {
    return { ...base, failureKind: 'transport' };
  }
  if (error instanceof GraphQLHttpError) {
    return {
      ...base,
      failureKind: 'http',
      ...(Number.isFinite(error.status) ? { status: error.status } : {}),
    };
  }
  // Relay rejects a response without data with its GraphQL errors attached as `source.errors`.
  const relaySource: unknown = error instanceof Error ? Reflect.get(error, 'source') : undefined;
  const graphQLErrors =
    error instanceof ImageUploadGraphQLError
      ? error.errors
      : isRecord(relaySource)
        ? relaySource.errors
        : undefined;
  if (Array.isArray(graphQLErrors)) {
    const code = firstGraphQLErrorCode(graphQLErrors);
    return { ...base, failureKind: 'graphql', ...(code ? { code } : {}) };
  }
  return { ...base, failureKind: 'exception' };
}

/** The storage service answers 409 when an earlier PUT to the same upload URL already stored its source. */
export function isAlreadyUploadedError(error: unknown): boolean {
  return (
    error instanceof ImageUploadError &&
    error.observation?.operation === 'put' &&
    error.observation.status === 409 &&
    error.observation.code === 'already_uploaded'
  );
}

function getTransferReason(status: number, code: ImageUploadCode | undefined): ImageUploadReason {
  if (status === 415 && (code === 'unsupported_image' || code === 'content_type_mismatch')) {
    return 'unsupported-format';
  }
  if (status === 413 && code === 'size_limit_exceeded') {
    return 'file-too-large';
  }
  if (status === 422 && (code === 'pixel_limit_exceeded' || code === 'dimension_limit_exceeded')) {
    return 'image-too-large';
  }
  if (status === 422 && code === 'invalid_image') {
    return 'invalid-image';
  }
  return 'transient';
}

export async function assertImageUploadResponse(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }

  let code: string | undefined;
  try {
    const body: unknown = await response.json();
    const error = isRecord(body) ? body.error : undefined;
    code = safeMachineCode(isRecord(error) ? error.code : undefined);
  } catch {
    // A malformed or empty response is a transient transfer failure.
  }
  const parsedCode = imageUploadCodeSchema.safeParse(code);

  throw new ImageUploadError(
    {
      reason: getTransferReason(response.status, parsedCode.success ? parsedCode.data : undefined),
      stage: 'transfer',
    },
    {
      ...(code ? { code } : {}),
      failureKind: 'http',
      operation: 'put',
      ...(Number.isFinite(response.status) ? { status: response.status } : {}),
    },
  );
}

export function asImageUploadError(
  error: unknown,
  stage: ImageUploadStage,
  operation?: ImageUploadOperation,
): ImageUploadError {
  if (error instanceof ImageUploadError) {
    return error;
  }

  return new ImageUploadError(
    { reason: 'transient', stage },
    operation ? { ...describeImageUploadCause(error), operation } : undefined,
    { cause: error },
  );
}

export function formatImageUploadFailureMessage(
  subject: string,
  failure: ImageUploadFailure,
): string {
  switch (failure.reason) {
    case 'unsupported-format':
      return `${subject}는 지원하지 않는 이미지 형식이에요.`;
    case 'file-too-large':
      return `${subject} 파일이 너무 커요. 16 MiB 이하의 이미지를 선택해 주세요.`;
    case 'image-too-large':
      return `${subject} 해상도가 너무 커요. 더 작은 이미지를 선택해 주세요.`;
    case 'invalid-image':
      return `${subject} 파일을 읽을 수 없어요. 다른 이미지를 선택해 주세요.`;
    case 'transient':
      switch (failure.stage) {
        case 'issue':
          return `${subject} 업로드를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.`;
        case 'transfer':
          return `${subject}를 업로드하지 못했어요. 잠시 후 다시 시도해 주세요.`;
        case 'complete':
          return `${subject} 업로드를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.`;
      }
  }
}

export function formatImageUploadRetryLabel(subject: string): string {
  return `${subject} 업로드 다시 시도`;
}
