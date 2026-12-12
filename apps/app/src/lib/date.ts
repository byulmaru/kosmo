import {
  formatDate,
  formatTime,
  formatTimelineTimestamp as formatTemporalTimelineTimestamp,
} from '@kosmo/core/datetime';
import { Temporal } from 'temporal-polyfill';

// locale 기본값 'ko'는 화면이 i18n으로 옮겨 가기 전의 출력을 유지한다.
// 화면을 옮길 때 `useTranslation().i18n.language`를 넘긴다.
export function formatTimelineTimestamp(
  value: string,
  now: Temporal.Instant = Temporal.Now.instant(),
  locale = 'ko',
): string {
  return formatTemporalTimelineTimestamp(Temporal.Instant.from(value), now, locale);
}

export function formatPostDate(value: string, locale = 'ko'): string {
  const instant = Temporal.Instant.from(value);
  return `${formatTime(instant, locale)} · ${formatDate(instant, locale)}`;
}

export function formatPostEditedDate(value: string, locale = 'ko'): string {
  const instant = Temporal.Instant.from(value);
  return `${formatDate(instant, locale)} ${formatTime(instant, locale)}`;
}
