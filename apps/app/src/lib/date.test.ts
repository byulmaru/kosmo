import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDate } from '@kosmo/core/datetime';
import { Temporal } from 'temporal-polyfill';
import { formatPostDate, formatPostEditedDate, formatTimelineTimestamp } from './date';

describe('timeline timestamp', () => {
  const now = Temporal.Instant.from('2026-07-11T12:00:00.000Z');

  it('keeps the existing relative-time copy for posts under one day old', () => {
    assert.equal(formatTimelineTimestamp(now.toString(), now), '지금');
    assert.equal(formatTimelineTimestamp(now.subtract({ seconds: 30 }).toString(), now), '30초 전');
    assert.equal(formatTimelineTimestamp(now.subtract({ minutes: 5 }).toString(), now), '5분 전');
    assert.equal(formatTimelineTimestamp(now.subtract({ hours: 3 }).toString(), now), '3시간 전');
  });

  it('shows the full date after one day', () => {
    const value = now.subtract({ hours: 48 });

    assert.equal(formatTimelineTimestamp(value.toString(), now), formatDate(value));
  });
});

describe('locale-aware formatting', () => {
  const now = Temporal.Instant.from('2026-07-11T12:00:00.000Z');

  it('keeps ko as the default locale', () => {
    const value = now.subtract({ hours: 48 }).toString();

    assert.equal(formatTimelineTimestamp(value, now), formatTimelineTimestamp(value, now, 'ko'));
    assert.equal(formatDate(Temporal.Instant.from(value)), '2026. 07. 09');
  });

  it('formats relative time in the requested locale', () => {
    assert.equal(
      formatTimelineTimestamp(now.subtract({ minutes: 5 }).toString(), now, 'en'),
      '5 minutes ago',
    );
    assert.equal(
      formatTimelineTimestamp(now.subtract({ minutes: 5 }).toString(), now, 'ja'),
      '5 分前',
    );
  });

  it('formats dates in the requested locale without the Korean trailing period rule', () => {
    const instant = Temporal.Instant.from('2026-07-09T12:00:00.000Z');

    assert.equal(formatDate(instant, 'en'), '07/09/2026');
    assert.equal(formatDate(instant, 'ja'), '2026/07/09');
  });

  it('builds post dates from the locale time and date', () => {
    const value = '2026-07-09T12:00:00.000Z';

    assert.match(formatPostDate(value, 'en'), / · 07\/09\/2026$/);
    assert.match(formatPostEditedDate(value, 'ja'), /^2026\/07\/09 /);
  });
});
