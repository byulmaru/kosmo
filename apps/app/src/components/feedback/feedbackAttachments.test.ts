import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { feedbackAttachmentLimit, feedbackAttachmentsMaxBytes } from '@kosmo/core/validation';
import { prepareFeedbackAttachments } from './feedbackAttachments';

const item = (file: File, extra: Record<string, unknown> = {}) => ({
  asset: { file, fileName: file.name, mimeType: file.type, uri: `blob:${file.name}`, ...extra },
});

const pngBytes = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('파일명 확장자와 MIME을 Sentry 첨부 이름과 타입으로 준비한다', async () => {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9])], 'photo.JPG', {
    type: '',
  });
  const prepared = await prepareFeedbackAttachments([
    item(file, { mimeType: null }),
    item(new File([pngBytes()], 'screen.png', { type: 'image/png' }), { mimeType: 'image/png' }),
  ]);

  assert.deepEqual(
    prepared.map(({ contentType, filename }) => [contentType, filename]),
    [
      [undefined, 'feedback-1.jpg'],
      ['image/png', 'feedback-2.png'],
    ],
  );
  assert.deepEqual([...prepared[0]!.data], [0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]);
});

test('Native URI 바이트도 읽되 실패 응답은 로컬 준비 오류로 처리한다', async () => {
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response(pngBytes()));
  try {
    const prepared = await prepareFeedbackAttachments([
      {
        asset: {
          file: undefined,
          fileName: 'photo.png',
          mimeType: 'image/png',
          uri: 'content://photo',
        },
      },
    ]);
    assert.deepEqual([...prepared[0]!.data], [...pngBytes()]);
    assert.equal(fetchMock.mock.calls[0]?.arguments[0], 'content://photo');
  } finally {
    fetchMock.mock.restore();
  }

  const failedFetch = mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 404 }),
  );
  try {
    await assert.rejects(
      prepareFeedbackAttachments([
        {
          asset: {
            file: undefined,
            fileName: 'photo.png',
            mimeType: 'image/png',
            uri: 'content://missing',
          },
        },
      ]),
      /이미지 파일을 읽을 수 없어요/u,
    );
  } finally {
    failedFetch.mock.restore();
  }
});

test('빈 첨부 바이트를 거부한다', async () => {
  await assert.rejects(
    prepareFeedbackAttachments([item(new File([], 'empty.png', { type: 'image/png' }))]),
    /이미지 파일을 읽을 수 없어요/u,
  );
});

test('첨부 개수와 합계 용량 제한을 로컬에서 검증한다', async () => {
  const small = () => item(new File(['x'], 'small.png', { type: 'image/png' }));
  await assert.rejects(
    prepareFeedbackAttachments(Array.from({ length: feedbackAttachmentLimit + 1 }, small)),
    /이미지는 최대 3장까지 첨부할 수 있어요/u,
  );
  const declaredSize = (size: number) =>
    Object.defineProperty(new File(['x'], 'large.png', { type: 'image/png' }), 'size', {
      value: size,
    });
  await assert.rejects(
    prepareFeedbackAttachments([item(declaredSize(feedbackAttachmentsMaxBytes + 1))]),
    /이미지 용량이 너무 커서 첨부할 수 없어요/u,
  );
  const prepared = await prepareFeedbackAttachments([
    item(declaredSize(feedbackAttachmentsMaxBytes)),
  ]);
  assert.equal(prepared[0]?.filename, 'feedback-1.png');
});
