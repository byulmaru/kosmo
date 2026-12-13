import { feedbackAttachmentLimit, feedbackAttachmentsMaxBytes } from '@kosmo/core/validation';
import type { ImagePickerAsset } from 'expo-image-picker';

type FeedbackAsset = Pick<ImagePickerAsset, 'file' | 'fileName' | 'uri'> & {
  fileSize?: number | null;
  mimeType?: string | null;
};
type FeedbackAttachmentItem = { readonly asset: FeedbackAsset };
export type FeedbackAttachment = {
  readonly contentType?: string;
  readonly data: Uint8Array;
  readonly filename: string;
};

function getFeedbackAttachmentFilename(asset: FeedbackAsset, index: number) {
  const name = asset.fileName || asset.file?.name || '';
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : '';
  return `feedback-${index + 1}${extension}`;
}

async function readFeedbackAttachment(
  asset: FeedbackAsset,
  index: number,
): Promise<FeedbackAttachment> {
  let bytes: Uint8Array;
  try {
    if (asset.file) {
      bytes = new Uint8Array(await asset.file.arrayBuffer());
    } else {
      const response = await fetch(asset.uri);
      if (!response.ok) {
        throw new Error('이미지 파일을 읽을 수 없어요.');
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    }
  } catch {
    throw new Error('이미지 파일을 읽을 수 없어요.');
  }
  if (bytes.byteLength === 0) {
    throw new Error('이미지 파일을 읽을 수 없어요.');
  }
  return {
    contentType: asset.mimeType || asset.file?.type || undefined,
    data: bytes,
    filename: getFeedbackAttachmentFilename(asset, index),
  };
}

export async function prepareFeedbackAttachments(
  items: readonly FeedbackAttachmentItem[],
): Promise<readonly FeedbackAttachment[]> {
  if (items.length > feedbackAttachmentLimit) {
    throw new Error('이미지는 최대 3장까지 첨부할 수 있어요.');
  }

  const attachments: FeedbackAttachment[] = [];
  let totalBytes = 0;
  for (const [index, { asset }] of items.entries()) {
    const knownBytes = asset.file?.size ?? asset.fileSize ?? null;
    if (knownBytes !== null && knownBytes > feedbackAttachmentsMaxBytes) {
      throw new Error('이미지 용량이 너무 커서 첨부할 수 없어요.');
    }
    const attachment = await readFeedbackAttachment(asset, index);
    totalBytes += attachment.data.byteLength;
    if (totalBytes > feedbackAttachmentsMaxBytes) {
      throw new Error('첨부 이미지의 합계 용량이 너무 커서 보낼 수 없어요.');
    }
    attachments.push(attachment);
  }

  return attachments;
}
