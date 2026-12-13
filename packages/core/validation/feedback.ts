import { z } from 'zod';

export const feedbackBodyMaxLength = 2_000;

export const feedbackAttachmentLimit = 3;
// Sentry Relay의 요청당 첨부 합계 기본 한도(max_attachments_size)와 맞춘다.
export const feedbackAttachmentsMaxBytes = 100 * 1024 * 1024;

export const feedbackBodySchema = z
  .string()
  .trim()
  .min(1, '피드백 내용을 입력해주세요.')
  .max(feedbackBodyMaxLength, '피드백은 2,000자 이내로 입력해주세요.');
