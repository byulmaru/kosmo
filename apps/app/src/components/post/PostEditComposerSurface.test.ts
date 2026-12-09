import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { PostEditComposerSurface as PostEditComposerSurfaceComponent } from './PostEditComposerSurface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ControllerProps = {
  editPostId?: string;
  initialBodyText?: string;
  initialContentWarning?: string | null;
  initialMedia?: {
    altText: string | null;
    mediaId: string;
    thumbhash: string | null;
    url: string;
  }[];
  initialSensitiveMedia?: boolean;
  onSubmitEdit?: (input: unknown) => Promise<void>;
  onSubmittingChange?: (submitting: boolean) => void;
  replyParentId?: string;
  repostSourceId?: string;
};

type MutationConfig = {
  onCompleted: (
    response: unknown,
    errors: { extensions?: Record<string, unknown>; message: string }[] | null,
  ) => void;
  onError?: (error: unknown) => void;
  variables: unknown;
};

let controllerProps: ControllerProps | undefined;
let renderer: ReactTestRenderer | null = null;
let mutationResponse: unknown = null;
let mutationErrors: { extensions?: Record<string, unknown>; message: string }[] | null = null;
let mutationFailure: unknown = null;
const mutationVariables: unknown[] = [];
const closeCalls: string[] = [];
const toastCalls: { message: string; options: unknown }[] = [];

const shellControls = {
  close: () => {
    closeCalls.push('close');
  },
  contextGuard: {},
  editorRef: { current: null },
  presentation: 'fullscreen',
  registerNativeBackHandler: () => undefined,
  renderSurface: ({ form }: { form: ReactNode }) => form,
  requestClose: () => undefined,
  setSubmitting: () => undefined,
  showToast: (message: string, options: unknown) => {
    toastCalls.push({ message, options });
  },
};

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: (_fragment: unknown, value: unknown) => value,
  useMutation: () => [
    (config: MutationConfig) => {
      mutationVariables.push(config.variables);
      if (mutationFailure) {
        config.onError?.(mutationFailure);
        return;
      }
      config.onCompleted(mutationResponse, mutationErrors);
    },
    false,
  ],
});
mockModule('relay-runtime', {
  getDataIDsFromFragment: (_fragment: unknown, value: { id?: string } | null) => value?.id,
  getFragment: () => ({}),
});
mockModule(new URL('./ReplyComposerSurface.tsx', import.meta.url), {
  ReplyComposerSurfaceProfileFragment: {},
});
mockModule(new URL('./ComposerSurfaceShell.tsx', import.meta.url), {
  ComposerSurfaceShell: ({
    children,
  }: {
    children: (controls: typeof shellControls) => ReactNode;
  }) => createElement('ComposerSurfaceShell', null, children(shellControls)),
});
mockModule(new URL('./PostComposerController.tsx', import.meta.url), {
  PostComposerController: (props: ControllerProps) => {
    controllerProps = props;
    return createElement('PostComposer');
  },
});

let PostEditComposerSurface: typeof PostEditComposerSurfaceComponent;

before(async () => {
  ({ PostEditComposerSurface } = await import('./PostEditComposerSurface'));
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = null;
  controllerProps = undefined;
  mutationResponse = null;
  mutationErrors = null;
  mutationFailure = null;
  mutationVariables.length = 0;
  closeCalls.length = 0;
  toastCalls.length = 0;
});

const post = {
  content: {
    bodyText: '기존 본문',
    contentWarning: '스포일러',
    document: { body: { attrs: { sensitiveMedia: true } }, summary: null, version: 1 },
    media: [
      {
        altText: '첫 번째',
        id: 'media-1',
        rights: { commercial: 'DENY', noncommercial: 'ORIGINAL', personal: 'EDIT' },
        thumbhash: 'thumb-1',
        url: 'https://example.test/1.png',
      },
      { altText: null, id: 'media-2', rights: null, thumbhash: null, url: null },
    ],
  },
  id: 'post-1',
};

const profile = { composer: {}, id: 'profile-1', relativeHandle: '@writer' };

const renderSurface = async () => {
  await act(async () => {
    renderer = create(
      createElement(PostEditComposerSurface, {
        onRequestClose: () => undefined,
        open: true,
        post: post as never,
        profile: profile as never,
      }),
    );
  });
};

test('수정 Composer는 기존 게시글의 본문, 경고, 미디어를 초기값으로 넘긴다', async () => {
  await renderSurface();

  assert.equal(controllerProps?.editPostId, post.id);
  assert.equal(controllerProps?.initialBodyText, '기존 본문');
  assert.equal(controllerProps?.initialContentWarning, '스포일러');
  assert.equal(controllerProps?.initialSensitiveMedia, true);
  assert.deepEqual(controllerProps?.initialMedia, [
    {
      altText: '첫 번째',
      mediaId: 'media-1',
      rights: { commercial: 'DENY', noncommercial: 'ORIGINAL', personal: 'EDIT' },
      thumbhash: 'thumb-1',
      url: 'https://example.test/1.png',
    },
    { altText: null, mediaId: 'media-2', rights: null, thumbhash: null, url: '' },
  ]);
  assert.equal(controllerProps?.replyParentId, undefined);
  assert.equal(controllerProps?.repostSourceId, undefined);
});

test('수정 제출은 editPost mutation에 입력을 그대로 넘기고 완료되면 resolve한다', async () => {
  await renderSurface();
  mutationResponse = { editPost: { post: { id: 'post-1' } } };

  const input = {
    bodyText: '수정된 본문',
    contentWarning: null,
    id: 'post-1',
    media: [{ altText: null, mediaId: 'media-1' }],
    mentions: [],
    sensitiveMedia: false,
  };

  await controllerProps?.onSubmitEdit?.(input);

  assert.deepEqual(mutationVariables, [{ input }]);
});

test('수정 응답에 post가 없으면 서버 오류 메시지로 reject한다', async () => {
  await renderSurface();
  mutationResponse = { editPost: null };
  mutationErrors = [{ message: '수정할 수 없어요' }];

  await assert.rejects(
    controllerProps?.onSubmitEdit?.({ id: 'post-1', media: [] }) ?? Promise.resolve(),
    { message: '수정할 수 없어요' },
  );
});

test('수정 응답 오류의 extensions를 reject 값에 실어 controller가 오류 코드를 볼 수 있게 한다', async () => {
  await renderSurface();
  mutationResponse = { editPost: null };
  mutationErrors = [
    { extensions: { code: 'MEDIA_PROCESSING', field: 'media' }, message: '준비 중' },
  ];

  await assert.rejects(
    controllerProps?.onSubmitEdit?.({ id: 'post-1', media: [] }) ?? Promise.resolve(),
    {
      extensions: { code: 'MEDIA_PROCESSING', field: 'media' },
      message: '준비 중',
    },
  );
});

test('수정 요청 network 오류도 GraphQL extensions를 reject 값에 실어 보낸다', async () => {
  await renderSurface();
  mutationFailure = Object.assign(new Error('network'), {
    source: { errors: [{ extensions: { code: 'MEDIA_PROCESSING' }, message: '준비 중' }] },
  });

  await assert.rejects(
    controllerProps?.onSubmitEdit?.({ id: 'post-1', media: [] }) ?? Promise.resolve(),
    {
      extensions: { code: 'MEDIA_PROCESSING' },
      message: 'network',
    },
  );
});

test('게시글 내용이나 Media를 불러오지 못하면 Composer를 열지 않고 닫은 뒤 danger toast를 표시한다', async () => {
  await act(async () => {
    renderer = create(
      createElement(PostEditComposerSurface, {
        onRequestClose: () => undefined,
        open: true,
        post: null as never,
        profile: profile as never,
      }),
    );
  });

  assert.equal(controllerProps, undefined);
  assert.deepEqual(closeCalls, ['close']);
  assert.deepEqual(toastCalls, [
    { message: '게시글을 불러오지 못했어요', options: { tone: 'danger' } },
  ]);
});
