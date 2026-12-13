import { z } from 'zod';

export const feedbackBodyMaxLength = 2_000;

export const feedbackAttachmentLimit = 3;
// Sentry 요청 크기 한도(40MB)에서 본문·헤더 몫으로 1MB를 남긴다.
export const feedbackAttachmentsMaxBytes = 39_000_000;

export const feedbackBodySchema = z
  .string()
  .trim()
  .min(1, '피드백 내용을 입력해주세요.')
  .max(feedbackBodyMaxLength, '피드백은 2,000자 이내로 입력해주세요.');
