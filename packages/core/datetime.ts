import { Temporal } from 'temporal-polyfill';

const dateTimeLocaleTags: Readonly<Record<string, string>> = {
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
};

export const toDateTimeLocaleTag = (locale: string) => dateTimeLocaleTags[locale] ?? locale;

const relativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>();

const getRelativeTimeFormat = (locale: string) => {
  let format = relativeTimeFormats.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    relativeTimeFormats.set(locale, format);
  }
  return format;
};

export const formatRelativeTime = (
  instant: Temporal.Instant,
  now = Temporal.Now.instant(),
  locale = 'ko',
) => {
  const relativeTimeFormat = getRelativeTimeFormat(locale);
  const elapsedSeconds = Math.max(
    0,
    Math.floor((now.epochMilliseconds - instant.epochMilliseconds) / 1000),
  );

  if (elapsedSeconds < 60) {
    return relativeTimeFormat.format(-elapsedSeconds, 'second');
  }
  if (elapsedSeconds < 3600) {
    return relativeTimeFormat.format(-Math.floor(elapsedSeconds / 60), 'minute');
  }
  return relativeTimeFormat.format(-Math.floor(elapsedSeconds / 3600), 'hour');
};

export const formatDate = (instant: Temporal.Instant, locale = 'ko') =>
  instant
    .toLocaleString(toDateTimeLocaleTag(locale), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    .replace(/\.$/, '');

export const formatTime = (instant: Temporal.Instant, locale = 'ko') =>
  instant.toLocaleString(toDateTimeLocaleTag(locale), { timeStyle: 'short' });

export const formatTimelineTimestamp = (
  instant: Temporal.Instant,
  now = Temporal.Now.instant(),
  locale = 'ko',
) => {
  const elapsedMilliseconds = now.epochMilliseconds - instant.epochMilliseconds;
  return elapsedMilliseconds < 86_400_000
    ? formatRelativeTime(instant, now, locale)
    : formatDate(instant, locale);
};
