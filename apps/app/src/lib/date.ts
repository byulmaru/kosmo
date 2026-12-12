import {
  formatDate,
  formatTime,
  formatTimelineTimestamp as formatTemporalTimelineTimestamp,
} from '@kosmo/core/datetime';
import { Temporal } from 'temporal-polyfill';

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
