import { z } from 'zod';

export const feedbackBodyMaxLength = 2_000;

export const feedbackAttachmentLimit = 3;
export const feedbackAttachmentMaxBytes = 5_000_000;
export const feedbackAttachmentsMaxBytes = 15_000_000;

export type FeedbackAttachmentContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export const isFeedbackAttachmentContentType = (
  value: string,
): value is FeedbackAttachmentContentType =>
  value === 'image/jpeg' || value === 'image/png' || value === 'image/webp';

export const feedbackBodySchema = z
  .string()
  .trim()
  .min(1, '피드백 내용을 입력해주세요.')
  .max(feedbackBodyMaxLength, '피드백은 2,000자 이내로 입력해주세요.');
