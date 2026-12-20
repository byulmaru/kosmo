import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { MediaUsePermission } from '@kosmo/core/media-metadata';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { ImagePickerAsset } from 'expo-image-picker';
import type { ReactTestRenderer } from 'react-test-renderer';
import type {
  PostComposerMediaControls as PostComposerMediaControlsComponent,
  PostComposerMediaControlsRenderProps,
  PostComposerMediaValue,
} from './PostComposerMediaControls';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type IssueMediaResponse = {
  issueMediaUploadUrl: { media: { id: string }; uploadUrl: string };
};
type MediaMutationConfig = {
  readonly variables: {
    readonly input: {
      readonly actorProfileId?: string;
    };
  };
  readonly onCompleted: (
    response: IssueMediaResponse,
    errors?: ReadonlyArray<unknown> | null,
  ) => void;
  readonly onError: (error: Error) => void;
};
type UploadOptions = {
  readonly asset: ImagePickerAsset;
  readonly isActive: () => boolean;
  readonly issue: () => Promise<{ readonly mediaId: string; readonly uploadUrl: string }>;
};
const platform = { OS: 'web' };
const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

let pickerResult: { readonly assets: readonly ImagePickerAsset[]; readonly canceled: boolean } = {
  assets: [],
  canceled: false,
};
let uploadImageImpl: (options: UploadOptions) => Promise<string | null>;
let mediaValues: PostComposerMediaValue[] = [];
let captureMediaValues = true;
let mediaRenderProps: PostComposerMediaControlsRenderProps | undefined;
let issueCalls: MediaMutationConfig[] = [];
let uploadCalls = 0;
let renderer: ReactTestRenderer | null = null;
let nextIssuedId = 0;
let releasePendingUpload: (() => void) | undefined;
let PostComposerMediaControls: typeof PostComposerMediaControlsComponent;

const asset = (): ImagePickerAsset =>
  ({ height: 100, uri: 'file:///local/image.jpg', width: 100 }) as ImagePickerAsset;

mockModule('expo-image-picker', {
  launchImageLibraryAsync: async () => pickerResult,
});
mockModule('@/components/ui/RemoteImage', { Image: 'Image' });
mockModule('react-native', {
  ActivityIndicator: 'ActivityIndicator',
  Platform: platform,
  Pressable: 'Pressable',
  StyleSheet: { absoluteFill: {}, create: <T>(styles: T) => styles },
  Switch: 'Switch',
  Text: 'Text',
  View: 'View',
});
mockModule(require.resolve('lucide-react-native'), {
  ImagePlusIcon: 'ImagePlusIcon',
  RefreshCwIcon: 'RefreshCwIcon',
  XIcon: 'XIcon',
});
mockModule('react-relay', {
  graphql: (parts: TemplateStringsArray) => parts.join(''),
  useMutation: () => [
    (config: MediaMutationConfig) => {
      issueCalls.push(config);
      const id = `media-${++nextIssuedId}`;
      config.onCompleted({
        issueMediaUploadUrl: { media: { id }, uploadUrl: `https://upload.example/${id}` },
      });
    },
  ],
});
mockModule('@/components/ui/IconButton', {
  getIconButtonHitSlop: () => 0,
  IconButton: 'IconButton',
});
mockModule('@/components/ui/TextField', { TextField: 'TextField' });
mockModule('@/components/ui/ToastProvider', {
  useToast: () => ({
    showToast: () => undefined,
  }),
});
mockModule('@/theme/ThemeProvider', {
  useTheme: () => ({ primary: '#00f', text: '#111', textSecondary: '#666' }),
});
mockModule('@/theme/tokens', {
  colors: { light: { fixedBlack: '#000', fixedWhite: '#fff' } },
  fontFamilies: { ui: 'ui' },
  layoutRecipes: { labelSupportStack: {} },
  radii: { full: 999, sm: 8 },
  space: { 12: 12 },
  spacing: { md: 16, xs: 4 },
  textStyles: {},
  typography: { sm: {}, xsm: {} },
});

const onValueChange = (value: PostComposerMediaValue) => {
  if (captureMediaValues) {
    mediaValues.push(value);
  }
};
const renderMedia = (props: PostComposerMediaControlsRenderProps) => {
  mediaRenderProps = props;
  return null;
};

before(async () => {
  mockModule('@/components/media/imageUpload', {
    reportImageUploadError: () => undefined,
    releaseImagePreview: () => undefined,
    uploadImage: (options: UploadOptions) => {
      uploadCalls += 1;
      return uploadImageImpl(options);
    },
  });
  ({ PostComposerMediaControls } = await import('./PostComposerMediaControls'));
});

beforeEach(() => {
  pickerResult = { assets: [asset()], canceled: false };
  uploadImageImpl = async (options) => {
    if (!options.isActive()) {
      return null;
    }
    const issued = await options.issue();
    if (!options.isActive()) {
      return null;
    }
    return issued.mediaId;
  };
  mediaValues = [];
  captureMediaValues = true;
  mediaRenderProps = undefined;
  issueCalls = [];
  uploadCalls = 0;
  nextIssuedId = 0;
  releasePendingUpload = undefined;
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  releasePendingUpload?.();
  releasePendingUpload = undefined;
  mock.restoreAll();
});

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

async function renderControls(
  overrides: Partial<Parameters<typeof PostComposerMediaControlsComponent>[0]> = {},
) {
  await act(async () => {
    renderer = create(
      createElement(PostComposerMediaControls, {
        actions: null,
        disabled: false,
        editorRef: { current: null },
        onValueChange,
        profileId: 'profile-a',
        render: renderMedia,
        ...overrides,
      }),
    );
  });
}

const existingMedia = [
  { altText: 'Original ALT', mediaId: 'media-a', thumbhash: null, url: 'https://cdn.test/a.webp' },
  { altText: null, mediaId: 'media-b', url: 'https://cdn.test/b.webp' },
] as const;

describe('PostComposerMediaControls post request media', () => {
  it('provides ordered media IDs and processing choices after upload', async () => {
    pickerResult = { assets: [asset(), asset()], canceled: false };
    await renderControls();
    await act(async () => mediaRenderProps?.onMediaAction());
    await flush();

    const [first, second] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    assert.ok(second);
    const initialIssueCount = issueCalls.length;
    const initialUploadCount = uploadCalls;
    const rights: MediaPublicationRights = {
      personal: MediaUsePermission.EDIT,
      noncommercial: MediaUsePermission.ORIGINAL,
      commercial: MediaUsePermission.DENY,
    };
    await act(async () => {
      mediaRenderProps?.onAltTextChange(first.key, '  First image  ');
      mediaRenderProps?.onAltTextChange(second.key, 'Second image');
      mediaRenderProps?.onApplyAiProhibitFilterChange(second.key, true);
      mediaRenderProps?.onRightsChange(first.key, rights);
      mediaRenderProps?.onSensitiveMediaChange(true);
    });
    await flush();

    assert.deepEqual(mediaValues.at(-1)?.getPostRequestMedia(), [
      { altText: 'First image', applyAiProhibitFilter: false, mediaId: 'media-1', rights },
      { altText: 'Second image', applyAiProhibitFilter: true, mediaId: 'media-2' },
    ]);
    await act(async () => mediaRenderProps?.onRightsChange(first.key, undefined));
    assert.deepEqual(mediaValues.at(-1)?.getPostRequestMedia(), [
      { altText: 'First image', applyAiProhibitFilter: false, mediaId: 'media-1' },
      { altText: 'Second image', applyAiProhibitFilter: true, mediaId: 'media-2' },
    ]);
    assert.equal(issueCalls.length, initialIssueCount);
    assert.equal(uploadCalls, initialUploadCount);
    assert.equal(mediaValues.at(-1)?.sensitiveMedia, true);
  });

  it('ignores rights and ALT changes while disabled for submission', async () => {
    await renderControls();
    await act(async () => mediaRenderProps?.onMediaAction());
    await flush();

    const [first] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    await act(async () => mediaRenderProps?.onAltTextChange(first.key, 'Before save'));
    await flush();
    const valuesBeforeDisable = mediaValues.length;
    const submittedBefore = mediaValues.at(-1)?.getPostRequestMedia();
    assert.deepEqual(submittedBefore, [
      { altText: 'Before save', applyAiProhibitFilter: false, mediaId: 'media-1' },
    ]);

    await act(async () => {
      renderer?.update(
        createElement(PostComposerMediaControls, {
          actions: null,
          disabled: true,
          editorRef: { current: null },
          onValueChange,
          profileId: 'profile-a',
          render: renderMedia,
        }),
      );
    });
    await flush();

    await act(async () => {
      mediaRenderProps?.onAltTextChange(first.key, 'Changed during save');
      mediaRenderProps?.onRightsChange(first.key, {
        personal: MediaUsePermission.EDIT,
        noncommercial: MediaUsePermission.ORIGINAL,
        commercial: MediaUsePermission.DENY,
      });
      mediaRenderProps?.onApplyAiProhibitFilterChange(first.key, true);
      mediaRenderProps?.onSensitiveMediaChange(true);
    });
    await flush();

    assert.equal(mediaValues.length, valuesBeforeDisable);
    assert.deepEqual(mediaValues.at(-1)?.getPostRequestMedia(), submittedBefore);
    assert.equal(mediaValues.at(-1)?.sensitiveMedia, false);
  });

  it('blocks post request media while a selected image is still uploading', async () => {
    uploadImageImpl = () =>
      new Promise<string | null>((resolve) => {
        releasePendingUpload = () => resolve(null);
      });
    await renderControls();
    await act(async () => mediaRenderProps?.onMediaAction());

    assert.equal(mediaValues.at(-1)?.hasPendingMedia, true);
    assert.throws(() => mediaValues.at(-1)?.getPostRequestMedia());
  });

  it('requires a new file after admission rejects an uploaded image and replaces only that slot', async () => {
    pickerResult = { assets: [asset(), asset()], canceled: false };
    await renderControls();
    await act(async () => mediaRenderProps?.onMediaAction());
    await flush();

    const [first, second] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    assert.ok(second);
    await act(async () => {
      mediaRenderProps?.onAltTextChange(first.key, 'Replace this ALT');
      mediaRenderProps?.onApplyAiProhibitFilterChange(first.key, true);
      mediaRenderProps?.onRightsChange(first.key, {
        personal: MediaUsePermission.EDIT,
        noncommercial: MediaUsePermission.ORIGINAL,
        commercial: MediaUsePermission.DENY,
      });
      mediaRenderProps?.onAltTextChange(second.key, 'Keep sibling ALT');
    });
    mediaValues.at(-1)?.requirePostRequestMediaReselection(first.mediaId!);
    await flush();

    assert.equal(mediaRenderProps?.items[0]?.requiresReselection, true);
    assert.equal(mediaRenderProps?.items[0]?.state, 'failed');
    assert.equal(mediaRenderProps?.items[1]?.state, 'ready');
    assert.throws(() => mediaValues.at(-1)?.getPostRequestMedia());

    const needsReselection = mediaRenderProps?.items[0];
    assert.ok(needsReselection);
    await act(async () => mediaRenderProps?.onMediaRetry(needsReselection));
    await flush();

    assert.equal(uploadCalls, 3);
    assert.equal(issueCalls.length, 3);
    assert.deepEqual(mediaValues.at(-1)?.getPostRequestMedia(), [
      {
        altText: 'Replace this ALT',
        applyAiProhibitFilter: true,
        mediaId: 'media-3',
        rights: {
          personal: MediaUsePermission.EDIT,
          noncommercial: MediaUsePermission.ORIGINAL,
          commercial: MediaUsePermission.DENY,
        },
      },
      { altText: 'Keep sibling ALT', applyAiProhibitFilter: false, mediaId: 'media-2' },
    ]);
    assert.equal(mediaRenderProps?.items[0]?.asset?.uri, 'file:///local/image.jpg');
    assert.equal(mediaRenderProps?.items[1]?.mediaId, 'media-2');
  });

  it('seeds existing media as ready items and submits the remaining IDs in order', async () => {
    await renderControls({ initialExistingMedia: existingMedia });

    assert.deepEqual(
      mediaRenderProps?.items.map((item) => [item.kind, item.state, item.mediaId]),
      [
        ['existing', 'ready', 'media-a'],
        ['existing', 'ready', 'media-b'],
      ],
    );
    const [first] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    assert.equal(first.kind === 'existing' ? first.url : undefined, existingMedia[0].url);
    assert.equal(mediaValues.at(-1)?.hasPendingMedia, false);

    await act(async () => mediaRenderProps?.onMediaRemove(first.key));
    await flush();

    assert.deepEqual(
      mediaValues.at(-1)?.items.map((item) => item.mediaId),
      ['media-b'],
    );
    assert.deepEqual(
      mediaValues
        .at(-1)
        ?.getPostRequestMedia()
        .map((item) => item.mediaId),
      ['media-b'],
    );
    assert.equal(uploadCalls, 0);
  });

  it('submits media in the order it was moved to and clamps the target index', async () => {
    await renderControls({ initialExistingMedia: existingMedia });
    const [first] = mediaRenderProps?.items ?? [];
    assert.ok(first);

    await act(async () => mediaRenderProps?.onMediaMove(first.key, 9));
    await flush();

    assert.deepEqual(
      mediaRenderProps?.items.map((item) => item.mediaId),
      ['media-b', 'media-a'],
    );
    assert.deepEqual(
      mediaValues
        .at(-1)
        ?.getPostRequestMedia()
        .map((item) => item.mediaId),
      ['media-b', 'media-a'],
    );
  });

  it('ignores media moves while disabled for submission', async () => {
    await renderControls({ disabled: true, initialExistingMedia: existingMedia });
    const [first] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    const valuesBeforeMove = mediaValues.length;

    await act(async () => mediaRenderProps?.onMediaMove(first.key, 1));
    await flush();

    assert.equal(mediaValues.length, valuesBeforeMove);
    assert.deepEqual(
      mediaRenderProps?.items.map((item) => item.mediaId),
      ['media-a', 'media-b'],
    );
  });

  it('ignores a move captured before submission started', async () => {
    await renderControls({ disabled: false, initialExistingMedia: existingMedia });
    const [first] = mediaRenderProps?.items ?? [];
    assert.ok(first);
    // 끌기 드롭 타이머는 놓은 시점의 콜백을 들고 있으므로, 제출 중 그 콜백이 불려도 막혀야 한다.
    const staleMove = mediaRenderProps?.onMediaMove;
    assert.ok(staleMove);

    await act(async () => {
      renderer?.update(
        createElement(PostComposerMediaControls, {
          actions: null,
          disabled: true,
          editorRef: { current: null },
          onValueChange,
          profileId: 'profile-a',
          render: renderMedia,
        }),
      );
    });
    await flush();
    const valuesBeforeMove = mediaValues.length;

    await act(async () => staleMove(first.key, 1));
    await flush();

    assert.equal(mediaValues.length, valuesBeforeMove);
    assert.deepEqual(
      mediaRenderProps?.items.map((item) => item.mediaId),
      ['media-a', 'media-b'],
    );
  });

  it('keeps existing media without adding new media when adding is not allowed', async () => {
    await renderControls({ allowMediaAdd: false, initialExistingMedia: existingMedia });
    await act(async () => mediaRenderProps?.onMediaAction());
    await flush();

    assert.deepEqual(
      mediaRenderProps?.items.map((item) => item.mediaId),
      ['media-a', 'media-b'],
    );
    assert.equal(uploadCalls, 0);
    assert.equal(issueCalls.length, 0);
  });
});
