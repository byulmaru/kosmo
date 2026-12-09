import { MediaUsePermission } from '@kosmo/core/media-metadata';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { FeatureFlagsContext } from '@/components/FeatureFlagsContext';
import { ComposerMediaEditor } from '@/components/post/ComposerMediaEditor';
import { useTheme } from '@/theme/ThemeProvider';
import { borderWidths } from '@/theme/tokens';
import ogImage from '../../../public/og-default.png?url';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PropsWithChildren } from 'react';
import type { ComposerMediaEditorProps } from '@/components/post/ComposerMediaEditor';
import type { ComposerMediaItem } from '@/components/post/PostComposerMediaControls';

const editModeMedia: readonly ComposerMediaItem[] = [
  {
    altText: '이미 게시된 노을 사진',
    key: 'existing-1',
    kind: 'existing',
    mediaId: 'existing-media-1',
    rights: {
      commercial: MediaUsePermission.DENY,
      noncommercial: MediaUsePermission.ORIGINAL,
      personal: MediaUsePermission.EDIT,
    },
    state: 'ready',
    thumbhash: null,
    url: ogImage,
  },
];

export const editorMedia: readonly ComposerMediaItem[] = [
  {
    applyAiProhibitFilter: false,
    altText: '노을빛 밤하늘 아래 모인 사람들',
    asset: { height: 390, uri: ogImage, width: 560 },
    key: 'media-1',
    mediaId: 'media-1',
    state: 'ready',
  },
  {
    applyAiProhibitFilter: false,
    altText: '',
    asset: { height: 390, uri: ogImage, width: 560 },
    key: 'media-2',
    mediaId: 'media-2',
    state: 'ready',
  },
];

const reorderMedia: readonly ComposerMediaItem[] = [
  {
    applyAiProhibitFilter: false,
    altText: '첫 번째 이미지',
    asset: { height: 390, uri: ogImage, width: 560 },
    key: 'media-1',
    mediaId: 'media-1',
    state: 'ready',
  },
  {
    applyAiProhibitFilter: false,
    altText: '두 번째 이미지',
    asset: { height: 390, uri: ogImage, width: 560 },
    key: 'media-2',
    mediaId: 'media-2',
    state: 'ready',
  },
  {
    applyAiProhibitFilter: false,
    altText: '세 번째 이미지',
    asset: { height: 390, uri: ogImage, width: 560 },
    key: 'media-3',
    mediaId: 'media-3',
    state: 'ready',
  },
];

const meta = {
  args: {
    media: editorMedia,
    mobileState: undefined,
    onAltTextChange: fn(),
    onApplyAiProhibitFilterChange: fn(),
    onRightsChange: fn(),
    onBack: fn(),
    onClose: fn(),
    onDone: fn(),
    onSelectMedia: fn(),
    onSensitiveMediaChange: fn(),
    onToolChange: fn(),
    presentation: 'web',
    selectedKey: 'media-1',
    sensitiveMedia: false,
    showImageEditPreview: false,
    tool: 'alt',
  },
  argTypes: {
    media: { control: 'object' },
    mobileState: {
      control: 'select',
      options: ['default', 'alt', 'sensitive', 'nightshade', 'rights'],
    },
    onAltTextChange: { action: 'altTextChange', control: false },
    onApplyAiProhibitFilterChange: { action: 'applyAiProhibitFilterChange', control: false },
    onRightsChange: { action: 'rightsChange', control: false },
    onBack: { action: 'back', control: false },
    onClose: { action: 'close', control: false },
    onDone: { action: 'done', control: false },
    onSelectMedia: { action: 'selectMedia', control: false },
    onSensitiveMediaChange: { action: 'sensitiveMediaChange', control: false },
    onToolChange: { action: 'toolChange', control: false },
    presentation: { control: 'inline-radio', options: ['web', 'mobile'] },
    selectedKey: { control: 'text' },
    sensitiveMedia: { control: 'boolean' },
    showImageEditPreview: {
      control: 'boolean',
      name: '미래 이미지 편집 미리보기',
    },
    tool: { control: 'inline-radio', options: ['alt', 'sensitive', 'nightshade', 'rights'] },
  },
  component: ComposerMediaEditor,
  excludeStories: [
    'InteractionContract',
    'FutureImageEditPreviewContract',
    'MobileAltKeyboardGeometryContract',
    'MobileDefaultGeometryContract',
    'MobileSensitiveGeometryContract',
    'MobileNightshadeGeometryContract',
    'MobileToolInteractionContract',
    'RightsInteractionContract',
    'MobileRightsInteractionContract',
    'FeatureFlagOffContract',
    'MobileFeatureFlagOffContract',
    'StaleFeatureFlagDropContract',
    'MobileStaleFeatureFlagDropContract',
    'AltTextCodePointLimitContract',
    'EditModeContract',
    'SubmittedRightsLockedContract',
    'MobileSubmittedRightsLockedContract',
    'ReorderContract',
    'editModeMedia',
    'editorMedia',
  ],
  parameters: {
    controls: {
      include: [
        'media',
        'mobileState',
        'selectedKey',
        'sensitiveMedia',
        'showImageEditPreview',
        'tool',
      ],
    },
    layout: 'centered',
  },
  title: 'KOSMO/Components/Composer Media Editor',
} satisfies Meta<typeof ComposerMediaEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

type StoryStateArgs = Pick<
  ComposerMediaEditorProps,
  'media' | 'mobileState' | 'selectedKey' | 'sensitiveMedia' | 'tool'
>;
type InteractiveEditorProps = ComposerMediaEditorProps & {
  // 시스템 키보드가 올라온 상황을 스토리가 흉내 낼지 정한다. 컴포넌트는 키보드를 모른다.
  initialKeyboard?: boolean;
  updateArgs?: (update: Partial<StoryStateArgs>) => void;
};

// 시스템 키보드가 차지하는 높이만큼 편집기 뷰포트가 줄어드는 상황을 보여 주는 스토리 전용 자리표시다.
function StoryKeyboardPlaceholder() {
  const theme = useTheme();
  return (
    <View
      style={{
        backgroundColor: theme.backgroundSurface,
        borderColor: theme.borderSubtle,
        borderTopWidth: borderWidths[1],
        height: 336,
        width: '100%',
      }}
      testID="story-keyboard-placeholder"
    />
  );
}

function NightshadeFlagScope({
  children,
  enabled,
}: PropsWithChildren<{ readonly enabled: boolean }>) {
  return (
    <FeatureFlagsContext.Provider value={(key) => key === 'post-composer-nightshade' && enabled}>
      {children}
    </FeatureFlagsContext.Provider>
  );
}

function NightshadeFlagToggleFixture({ children }: PropsWithChildren) {
  const [enabled, setEnabled] = useState(true);

  return (
    <NightshadeFlagScope enabled={enabled}>
      <Pressable
        accessibilityLabel={enabled ? 'Nightshade 플래그 끄기' : 'Nightshade 플래그 켜기'}
        accessibilityRole="button"
        onPress={() => setEnabled((current) => !current)}
      >
        <Text>{enabled ? 'Nightshade 플래그 끄기' : 'Nightshade 플래그 켜기'}</Text>
      </Pressable>
      {children}
    </NightshadeFlagScope>
  );
}

export const Playground: Story = {
  render: (args, context) => {
    const [, updateArgs] = useArgs<ComposerMediaEditorProps>();
    return (
      <ViewportAwareEditor
        {...args}
        mobile={context.globals.viewport?.value === 'kosmoMobile'}
        updateArgs={updateArgs}
      />
    );
  },
};

export const Sensitive: Story = {
  args: { sensitiveMedia: true, tool: 'sensitive' },
  render: (args) => <WebEditorStory {...args} />,
};

export const CompactWebAlt: Story = {
  render: (args) => (
    <View style={{ height: 678, width: 720 }}>
      <ComposerMediaEditor {...args} />
    </View>
  ),
};

export const MobileDefault: Story = {
  args: { mobileState: 'default', presentation: 'mobile' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  render: (args) => <InteractiveEditor {...args} />,
};

export const MobileAltKeyboard: Story = {
  args: { mobileState: 'alt', presentation: 'mobile' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  render: (args) => <InteractiveEditor {...args} initialKeyboard />,
};

export const MobileSensitive: Story = {
  args: {
    mobileState: 'sensitive',
    presentation: 'mobile',
    sensitiveMedia: true,
    tool: 'sensitive',
  },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  render: (args) => <InteractiveEditor {...args} />,
};

export const MobileNightshade: Story = {
  args: {
    mobileState: 'nightshade',
    presentation: 'mobile',
    tool: 'nightshade',
  },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  render: (args) => <InteractiveEditor {...args} />,
};

export const Rights: Story = {
  args: { tool: 'rights' },
  render: (args) => <WebEditorStory {...args} />,
};

export const MobileRights: Story = {
  args: {
    mobileState: 'rights',
    presentation: 'mobile',
    tool: 'rights',
  },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  render: (args) => <InteractiveEditor {...args} />,
};

function InteractiveEditor(props: InteractiveEditorProps) {
  const { initialKeyboard = false, updateArgs, ...editorProps } = props;
  const [media, setMedia] = useState(props.media);
  const [keyboardOpen, setKeyboardOpen] = useState(initialKeyboard);
  const [mobileState, setMobileState] = useState(props.mobileState);
  const [selectedKey, setSelectedKey] = useState(props.selectedKey);
  const [sensitiveMedia, setSensitiveMedia] = useState(props.sensitiveMedia);
  const [tool, setTool] = useState(props.tool);

  useEffect(() => setMedia(props.media), [props.media]);
  useEffect(() => {
    setMobileState(props.mobileState);
    setKeyboardOpen(initialKeyboard);
  }, [initialKeyboard, props.mobileState]);
  useEffect(() => setSelectedKey(props.selectedKey), [props.selectedKey]);
  useEffect(() => setSensitiveMedia(props.sensitiveMedia), [props.sensitiveMedia]);
  useEffect(() => setTool(props.tool), [props.tool]);

  const editor = (
    <ComposerMediaEditor
      {...editorProps}
      media={media}
      mobileState={mobileState}
      onAltTextChange={(key, altText) => {
        props.onAltTextChange(key, altText);
        const nextMedia = media.map((item) => (item.key === key ? { ...item, altText } : item));
        setMedia(nextMedia);
        updateArgs?.({ media: nextMedia });
      }}
      onApplyAiProhibitFilterChange={(key, value) => {
        props.onApplyAiProhibitFilterChange(key, value);
        const nextMedia = media.map((item) =>
          item.key === key ? { ...item, applyAiProhibitFilter: value } : item,
        );
        setMedia(nextMedia);
        updateArgs?.({ media: nextMedia });
      }}
      onMoveMedia={
        props.onMoveMedia
          ? (key, toIndex) => {
              props.onMoveMedia?.(key, toIndex);
              const fromIndex = media.findIndex((item) => item.key === key);
              if (fromIndex < 0) {
                return;
              }
              const nextMedia = [...media];
              const [moved] = nextMedia.splice(fromIndex, 1);
              if (!moved) {
                return;
              }
              const targetIndex = Math.max(0, Math.min(toIndex, media.length - 1));
              nextMedia.splice(targetIndex, 0, moved);
              setMedia(nextMedia);
              updateArgs?.({ media: nextMedia });
            }
          : undefined
      }
      onRightsChange={(key, rights) => {
        props.onRightsChange(key, rights);
        const nextMedia = media.map((item) =>
          item.key === key ? { ...item, rights: rights ? { ...rights } : undefined } : item,
        );
        setMedia(nextMedia);
        updateArgs?.({ media: nextMedia });
      }}
      onSelectMedia={(key) => {
        props.onSelectMedia(key);
        setSelectedKey(key);
        updateArgs?.({ selectedKey: key });
      }}
      onSensitiveMediaChange={(value) => {
        props.onSensitiveMediaChange(value);
        setSensitiveMedia(value);
        updateArgs?.({ sensitiveMedia: value });
      }}
      onToolChange={(value) => {
        props.onToolChange(value);
        setTool(value);
        if (props.presentation === 'mobile') {
          const keyboardWasOpen = value === 'alt' && keyboardOpen;
          const nextMobileState = keyboardWasOpen ? 'default' : value;
          setKeyboardOpen(value === 'alt' && !keyboardWasOpen);
          setMobileState(nextMobileState);
          updateArgs?.({ tool: value, mobileState: nextMobileState });
        } else {
          updateArgs?.({ tool: value });
        }
      }}
      selectedKey={selectedKey}
      sensitiveMedia={sensitiveMedia}
      tool={tool}
    />
  );

  return props.presentation === 'mobile' ? (
    <View
      style={{ height: '100dvh' as never, width: '100%' }}
      testID="composer-media-editor-story-surface"
    >
      <View style={{ flex: 1, minHeight: 0 }}>{editor}</View>
      {keyboardOpen ? <StoryKeyboardPlaceholder /> : null}
    </View>
  ) : (
    editor
  );
}

function WebEditorStory(props: InteractiveEditorProps) {
  return (
    <View style={{ height: 678, width: 920 }} testID="composer-media-editor-story-surface">
      <InteractiveEditor {...props} />
    </View>
  );
}

function ViewportAwareEditor({ mobile, ...props }: InteractiveEditorProps & { mobile: boolean }) {
  return mobile ? (
    <InteractiveEditor {...props} presentation="mobile" />
  ) : (
    <WebEditorStory {...props} presentation="web" />
  );
}

export const InteractionContract: Story = {
  play: async ({ args, canvasElement }) => {
    args.onAltTextChange.mockClear();
    args.onApplyAiProhibitFilterChange.mockClear();
    args.onBack.mockClear();
    args.onClose.mockClear();
    args.onDone.mockClear();
    args.onSelectMedia.mockClear();
    args.onSensitiveMediaChange.mockClear();
    args.onToolChange.mockClear();
    const canvas = within(canvasElement);

    expect(canvas.getByRole('heading', { name: '미디어 편집' })).toBeVisible();
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: '미디어 편집에서 뒤로' })).toHaveFocus(),
    );
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toHaveValue(
      '노을빛 밤하늘 아래 모인 사람들',
    );
    expect(canvas.getByText('1 / 2')).toBeVisible();
    expect(canvas.queryByRole('tab', { name: '이미지 편집 (준비 중)' })).toBeNull();
    expect(
      getComputedStyle(canvas.getByTestId('composer-media-editor-gallery')).borderTopWidth,
    ).toBe('0px');
    expect(
      getComputedStyle(canvas.getByTestId('composer-media-editor-footer')).borderTopWidth,
    ).toBe('0px');

    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 2 선택' }));
    expect(args.onSelectMedia).toHaveBeenLastCalledWith('media-2');
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toHaveValue('');

    await userEvent.type(canvas.getByRole('textbox', { name: '이미지 설명' }), '두 번째 이미지');
    expect(args.onAltTextChange).toHaveBeenLastCalledWith('media-2', '두 번째 이미지');
    const altText = canvas.getByRole('textbox', { name: '이미지 설명' });
    const altTextFrame = altText.parentElement as HTMLElement;
    const focusedAltTextFrame = getComputedStyle(altTextFrame);
    expect(focusedAltTextFrame.borderWidth).toBe('2px');
    expect(focusedAltTextFrame.outlineWidth).toBe('2px');
    altText.blur();
    await waitFor(() => expect(altText).not.toHaveFocus());
    expect(getComputedStyle(altTextFrame).borderWidth).toBe('1px');
    expect(getComputedStyle(altTextFrame).outlineStyle).toBe('none');
    expect(altText).toHaveValue('두 번째 이미지');
    const sensitiveTab = canvas.getByRole('tab', { name: '민감도' });
    sensitiveTab.focus();
    expect(sensitiveTab).toHaveFocus();

    await userEvent.click(canvas.getByRole('tab', { name: '민감도' }));
    expect(args.onToolChange).toHaveBeenLastCalledWith('sensitive');
    await userEvent.click(canvas.getByRole('switch', { name: '민감한 이미지' }));
    expect(args.onSensitiveMediaChange).toHaveBeenLastCalledWith(true);

    await userEvent.click(canvas.getByRole('tab', { name: 'AI 학습 방지 필터(베타)' }));
    expect(args.onToolChange).toHaveBeenLastCalledWith('nightshade');
    const secondImageNightshade = canvas.getByRole('switch', {
      name: '첨부 이미지 2 AI 학습 방지 필터 적용',
    });
    expect(secondImageNightshade).not.toBeChecked();
    await userEvent.click(secondImageNightshade);
    expect(args.onApplyAiProhibitFilterChange).toHaveBeenLastCalledWith('media-2', true);
    expect(secondImageNightshade).toBeChecked();

    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 선택' }));
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    ).not.toBeChecked();
    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 2 선택' }));
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 2 AI 학습 방지 필터 적용' }),
    ).toBeChecked();

    await userEvent.click(canvas.getByRole('button', { name: '완료' }));
    expect(args.onDone).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole('button', { name: '미디어 편집에서 뒤로' }));
    expect(args.onBack).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole('button', { name: '미디어 편집 닫기' }));
    expect(args.onClose).toHaveBeenCalledOnce();
  },
  render: (args) => <WebEditorStory {...args} />,
};

export const RightsInteractionContract: Story = {
  args: { tool: 'rights' },
  play: async ({ args, canvasElement }) => {
    args.onRightsChange.mockClear();
    const canvas = within(canvasElement);
    const deniedRights: MediaPublicationRights = {
      personal: MediaUsePermission.DENY,
      noncommercial: MediaUsePermission.DENY,
      commercial: MediaUsePermission.DENY,
    };
    const personal = () => within(canvas.getByRole('radiogroup', { name: '개인적 이용' }));
    const noncommercial = () => within(canvas.getByRole('radiogroup', { name: '비상업적 이용' }));
    const commercial = () => within(canvas.getByRole('radiogroup', { name: '상업적 이용' }));

    await userEvent.click(canvas.getByRole('tab', { name: '대체 텍스트' }));
    await userEvent.type(canvas.getByRole('textbox', { name: '이미지 설명' }), ' 추가 설명');
    await userEvent.click(canvas.getByRole('tab', { name: 'AI 학습 방지 필터(베타)' }));
    await userEvent.click(
      canvas.getByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    );
    await userEvent.click(canvas.getByRole('tab', { name: '이용조건' }));

    const rightsSwitch = canvas.getByRole('switch', { name: '라이센스 설정' });
    expect(rightsSwitch).not.toBeChecked();
    expect(canvas.queryByRole('radiogroup', { name: '개인적 이용' })).toBeNull();
    await userEvent.click(rightsSwitch);

    expect(args.onRightsChange).toHaveBeenLastCalledWith('media-1', deniedRights);
    expect(canvas.getByText('저작권을 보유한 이미지에만 설정하세요.')).toBeVisible();
    expect(canvas.getByRole('link', { name: '이용조건 보기' }).getAttribute('href')).toContain(
      '/terms/image-use/v1?personal=DENY&noncommercial=DENY&commercial=DENY',
    );
    expect(personal().getByRole('radio', { name: '사용 금지' })).toBeChecked();
    expect(noncommercial().getByRole('radio', { name: '무수정 사용' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(commercial().getByRole('radio', { name: '수정 가능' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await userEvent.click(personal().getByRole('radio', { name: '수정 가능' }));
    expect(args.onRightsChange).toHaveBeenLastCalledWith('media-1', {
      ...deniedRights,
      personal: MediaUsePermission.EDIT,
    });
    await userEvent.click(noncommercial().getByRole('radio', { name: '무수정 사용' }));
    await userEvent.click(commercial().getByRole('radio', { name: '무수정 사용' }));

    expect(personal().getByRole('radio', { name: '수정 가능' })).toBeChecked();
    expect(noncommercial().getByRole('radio', { name: '무수정 사용' })).toBeChecked();
    expect(commercial().getByRole('radio', { name: '무수정 사용' })).toBeChecked();
    expect(personal().getByRole('radio', { name: '사용 금지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(noncommercial().getByRole('radio', { name: '사용 금지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(commercial().getByRole('radio', { name: '수정 가능' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(canvas.getByRole('link', { name: '이용조건 보기' }).getAttribute('href')).toContain(
      '/terms/image-use/v1?personal=EDIT&noncommercial=ORIGINAL&commercial=ORIGINAL',
    );

    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 2 선택' }));
    const secondImageRightsSwitch = canvas.getByRole('switch', { name: '라이센스 설정' });
    expect(secondImageRightsSwitch).not.toBeChecked();
    await userEvent.click(secondImageRightsSwitch);
    expect(args.onRightsChange).toHaveBeenLastCalledWith('media-2', deniedRights);
    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 선택' }));
    await userEvent.click(canvas.getByRole('tab', { name: 'AI 학습 방지 필터(베타)' }));
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    ).toBeChecked();
    await userEvent.click(canvas.getByRole('tab', { name: '대체 텍스트' }));
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toHaveValue(
      '노을빛 밤하늘 아래 모인 사람들 추가 설명',
    );
    await userEvent.click(canvas.getByRole('tab', { name: '이용조건' }));
    expect(personal().getByRole('radio', { name: '수정 가능' })).toBeChecked();

    await userEvent.click(canvas.getByRole('switch', { name: '라이센스 설정' }));
    expect(canvas.queryByRole('radiogroup', { name: '개인적 이용' })).toBeNull();
    expect(canvas.queryByRole('link', { name: '이용조건 보기' })).toBeNull();
    expect(args.onRightsChange).toHaveBeenLastCalledWith('media-1', undefined);
    await userEvent.click(canvas.getByRole('switch', { name: '라이센스 설정' }));
    expect(personal().getByRole('radio', { name: '사용 금지' })).toBeChecked();
  },
  render: (args) => <WebEditorStory {...args} />,
};

export const MobileRightsInteractionContract: Story = {
  ...MobileDefault,
  play: async ({ args, canvasElement }) => {
    args.onRightsChange.mockClear();
    const canvas = within(canvasElement);
    const deniedRights: MediaPublicationRights = {
      personal: MediaUsePermission.DENY,
      noncommercial: MediaUsePermission.DENY,
      commercial: MediaUsePermission.DENY,
    };

    await userEvent.click(canvas.getByRole('button', { name: '이용조건' }));
    const rightsSwitch = canvas.getByRole('switch', { name: '라이센스 설정' });
    expect(rightsSwitch).not.toBeChecked();
    await userEvent.click(rightsSwitch);

    expect(args.onRightsChange).toHaveBeenLastCalledWith('media-1', deniedRights);
    expect(canvas.getByRole('radiogroup', { name: '개인적 이용' })).toBeVisible();
    expect(canvas.getByRole('link', { name: '이용조건 보기' })).toBeVisible();

    const rightsRows = ['개인적 이용', '비상업적 이용', '상업적 이용'].map((name) =>
      within(canvas.getByRole('radiogroup', { name })).getAllByRole('radio'),
    );
    expect(rightsRows.map((row) => row.length)).toEqual([3, 3, 3]);
    const rowRects = rightsRows.map((row) => row.map((option) => option.getBoundingClientRect()));
    for (let column = 0; column < 3; column += 1) {
      const lefts = rowRects.map((row) => row[column]!.left);
      expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThan(1);
    }
    for (const row of rowRects) {
      const tops = row.map(({ top }) => top);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
    }
    expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
  },
};

export const AltTextCodePointLimitContract: Story = {
  play: async ({ args, canvasElement }) => {
    args.onAltTextChange.mockClear();
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: '이미지 설명' });
    const atLimit = '😀'.repeat(1_000);

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.paste(atLimit);
    await waitFor(() => {
      expect(input).toHaveValue(atLimit);
      expect(canvas.getByText('1000 / 1000')).toBeVisible();
    });
    expect(args.onAltTextChange).toHaveBeenLastCalledWith('media-1', atLimit);

    fireEvent.change(input, { target: { value: `${atLimit}😀` } });
    await waitFor(() => {
      expect(input).toHaveValue(atLimit);
      expect(canvas.getByText('1000 / 1000')).toBeVisible();
    });
    expect(args.onAltTextChange).toHaveBeenLastCalledWith('media-1', atLimit);
  },
  render: (args) => <WebEditorStory {...args} />,
};

export const FutureImageEditPreviewContract: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('tab', { name: '이미지 편집 (준비 중)' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  },
  render: (args) => <WebEditorStory {...args} showImageEditPreview />,
};

export const MobileDefaultGeometryContract: Story = {
  ...MobileDefault,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = canvas.getByTestId('composer-media-editor-story-surface');
    const editor = canvas.getByTestId('mobile-composer-media-editor');
    expect(surface.getBoundingClientRect().width).toBe(390);
    expect(surface.getBoundingClientRect().height).toBe(844);
    expect(editor.getBoundingClientRect().width).toBe(390);
    expect(editor.getBoundingClientRect().height).toBe(844);
    expect(canvas.getByRole('button', { name: '미디어 편집에서 뒤로' })).toBeVisible();
    expect(canvas.getByRole('button', { name: '완료' })).toBeVisible();
    expect(canvas.getByRole('button', { name: '대체 텍스트 편집' })).toBeVisible();
    expect(canvas.queryByTestId('mobile-composer-media-editor-tool-sheet')).toBeNull();
    expect(canvas.queryByTestId('story-keyboard-placeholder')).toBeNull();
  },
};

export const MobileAltKeyboardGeometryContract: Story = {
  ...MobileAltKeyboard,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('mobile-composer-media-editor-tool-sheet')).toHaveStyle({
      height: '176px',
    });
    expect(canvas.getByTestId('story-keyboard-placeholder')).toHaveStyle({
      height: '336px',
    });
  },
};

export const MobileSensitiveGeometryContract: Story = {
  ...MobileSensitive,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('mobile-composer-media-editor-tool-sheet')).toHaveStyle({
      height: '184px',
    });
    expect(canvas.queryByTestId('story-keyboard-placeholder')).toBeNull();
  },
};

export const MobileNightshadeGeometryContract: Story = {
  ...MobileNightshade,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('mobile-composer-media-editor-tool-sheet')).toHaveStyle({
      height: '184px',
    });
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    ).not.toBeChecked();
  },
};

export const MobileToolInteractionContract: Story = {
  ...MobileDefault,
  play: async ({ args, canvasElement }) => {
    args.onApplyAiProhibitFilterChange.mockClear();
    args.onToolChange.mockClear();
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));

    expect(args.onToolChange).toHaveBeenLastCalledWith('alt');
    expect(canvas.getByRole('button', { name: '대체 텍스트 편집' })).toHaveTextContent('ALT');
    expect(canvas.getByTestId('mobile-composer-media-editor-tool-sheet')).toHaveStyle({
      height: '176px',
    });
    expect(canvas.getByTestId('story-keyboard-placeholder')).toHaveStyle({
      height: '336px',
    });

    const altText = canvas.getByRole('textbox', { name: '이미지 설명' });
    await userEvent.clear(altText);
    await userEvent.type(altText, '작성한 설명');
    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.queryByTestId('story-keyboard-placeholder')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.getByTestId('story-keyboard-placeholder')).toBeVisible();
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toHaveValue('작성한 설명');
    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.queryByTestId('story-keyboard-placeholder')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toHaveValue('작성한 설명');

    await userEvent.click(canvas.getByRole('button', { name: 'AI 학습 방지 필터(베타)' }));
    expect(args.onToolChange).toHaveBeenLastCalledWith('nightshade');
    const nightshadeSwitch = canvas.getByRole('switch', {
      name: '첨부 이미지 1 AI 학습 방지 필터 적용',
    });
    expect(nightshadeSwitch).not.toBeChecked();
    await userEvent.click(nightshadeSwitch);
    expect(args.onApplyAiProhibitFilterChange).toHaveBeenLastCalledWith('media-1', true);
    expect(nightshadeSwitch).toBeChecked();
  },
};

export const FeatureFlagOffContract: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(canvas.queryByRole('tab', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
    expect(
      canvas.queryByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    ).toBeNull();
    expect(canvas.getByRole('tab', { name: '대체 텍스트' })).toBeVisible();
    expect(canvas.getByRole('tab', { name: '민감도' })).toBeVisible();

    await userEvent.click(canvas.getByRole('tab', { name: '민감도' }));
    const sensitiveMedia = canvas.getByRole('switch', { name: '민감한 이미지' });
    await userEvent.click(sensitiveMedia);
    expect(sensitiveMedia).toBeChecked();

    await userEvent.click(canvas.getByRole('tab', { name: '대체 텍스트' }));
    const altText = canvas.getByRole('textbox', { name: '이미지 설명' });
    await userEvent.type(altText, ' 추가 설명');
    expect(altText).toHaveValue('노을빛 밤하늘 아래 모인 사람들 추가 설명');
  },
  render: (args) => (
    <NightshadeFlagScope enabled={false}>
      <WebEditorStory {...args} />
    </NightshadeFlagScope>
  ),
};

export const MobileFeatureFlagOffContract: Story = {
  args: { mobileState: 'default', presentation: 'mobile', tool: 'alt' },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(canvas.queryByRole('button', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
    expect(canvas.queryByTestId('mobile-composer-media-editor-tool-sheet')).toBeNull();
    expect(
      canvas.queryByRole('switch', { name: '첨부 이미지 1 AI 학습 방지 필터 적용' }),
    ).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: '민감도 편집' }));
    const sensitiveMedia = canvas.getByRole('switch', { name: '민감한 이미지' });
    await userEvent.click(sensitiveMedia);
    expect(sensitiveMedia).toBeChecked();
  },
  render: (args) => (
    <NightshadeFlagScope enabled={false}>
      <InteractiveEditor {...args} />
    </NightshadeFlagScope>
  ),
};

export const StaleFeatureFlagDropContract: Story = {
  args: { selectedKey: 'media-2', tool: 'nightshade' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nightshadeSwitch = canvas.getByRole('switch', {
      name: '첨부 이미지 2 AI 학습 방지 필터 적용',
    });

    await userEvent.click(nightshadeSwitch);
    expect(nightshadeSwitch).toBeChecked();
    await userEvent.click(canvas.getByRole('button', { name: 'Nightshade 플래그 끄기' }));
    expect(canvas.queryByRole('tab', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
    expect(
      canvas.queryByRole('switch', { name: '첨부 이미지 2 AI 학습 방지 필터 적용' }),
    ).toBeNull();
    expect(canvas.getByRole('tab', { name: '대체 텍스트' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Nightshade 플래그 켜기' }));
    await userEvent.click(canvas.getByRole('tab', { name: 'AI 학습 방지 필터(베타)' }));
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 2 AI 학습 방지 필터 적용' }),
    ).toBeChecked();
  },
  render: (args) => (
    <NightshadeFlagToggleFixture>
      <WebEditorStory {...args} />
    </NightshadeFlagToggleFixture>
  ),
};

export const MobileStaleFeatureFlagDropContract: Story = {
  args: {
    mobileState: 'nightshade',
    presentation: 'mobile',
    selectedKey: 'media-2',
    tool: 'nightshade',
  },
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nightshadeSwitch = canvas.getByRole('switch', {
      name: '첨부 이미지 2 AI 학습 방지 필터 적용',
    });

    await userEvent.click(nightshadeSwitch);
    expect(nightshadeSwitch).toBeChecked();
    await userEvent.click(canvas.getByRole('button', { name: 'Nightshade 플래그 끄기' }));
    expect(canvas.queryByRole('button', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
    expect(
      canvas.queryByRole('switch', { name: '첨부 이미지 2 AI 학습 방지 필터 적용' }),
    ).toBeNull();
    expect(canvas.queryByTestId('mobile-composer-media-editor-tool-sheet')).toBeNull();
    expect(canvas.getByRole('button', { name: '대체 텍스트 편집' })).toBeVisible();
    expect(canvas.getByRole('button', { name: '민감도 편집' })).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: '대체 텍스트 편집' }));
    expect(canvas.getByRole('textbox', { name: '이미지 설명' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Nightshade 플래그 켜기' }));
    await userEvent.click(canvas.getByRole('button', { name: 'AI 학습 방지 필터(베타)' }));
    expect(
      canvas.getByRole('switch', { name: '첨부 이미지 2 AI 학습 방지 필터 적용' }),
    ).toBeChecked();
  },
  render: (args) => (
    <NightshadeFlagToggleFixture>
      <InteractiveEditor {...args} />
    </NightshadeFlagToggleFixture>
  ),
};

export const WideImagePreviewContract: Story = {
  ...Playground,
  args: { mobileState: 'default', presentation: 'web' },
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  parameters: { layout: 'centered' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const preview = canvas.getAllByRole('img', { name: '선택한 첨부 이미지 1 미리보기' })[0];
    expect(preview.firstElementChild).toHaveStyle({ backgroundSize: 'contain' });
  },
};

export const PlaygroundMobileViewportContract: Story = {
  ...Playground,
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('mobile-composer-media-editor')).toBeVisible();
    expect(canvas.queryByTestId('web-composer-media-editor')).toBeNull();
  },
};

export const EditModeContract: Story = {
  args: {
    allowAiProhibitFilter: false,
    media: editModeMedia,
    selectedKey: 'existing-1',
    tool: 'alt',
  },
  play: async ({ args, canvasElement }) => {
    args.onSensitiveMediaChange.mockClear();
    const canvas = within(canvasElement);

    expect(canvas.queryByRole('tab', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
    expect(canvas.queryByRole('textbox', { name: '이미지 설명' })).toBeNull();
    expect(canvas.getByText('이미 게시된 노을 사진')).toBeVisible();
    expect(
      canvas.getByText('이미 올린 이미지의 대체 텍스트 수정은 곧 지원할 예정이에요.'),
    ).toBeVisible();

    await userEvent.click(canvas.getByRole('tab', { name: '이용조건' }));
    expect(canvas.queryByRole('radiogroup', { name: '개인적 이용' })).toBeNull();
    expect(canvas.getByText('개인적 이용')).toBeVisible();
    expect(canvas.getByText('수정 가능')).toBeVisible();
    expect(
      canvas.getByText('이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.'),
    ).toBeVisible();

    await userEvent.click(canvas.getByRole('tab', { name: '민감도' }));
    const sensitiveMedia = canvas.getByRole('switch', { name: '민감한 이미지' });
    await userEvent.click(sensitiveMedia);
    expect(args.onSensitiveMediaChange).toHaveBeenCalledWith(true);
    expect(sensitiveMedia).toBeChecked();
  },
  render: (args) => <WebEditorStory {...args} />,
};

export const SubmittedRightsLockedContract: Story = {
  args: {
    allowAiProhibitFilter: false,
    rightsLockedMediaIds: new Set(['media-2']),
    selectedKey: 'media-2',
    tool: 'rights',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(canvas.getByText('이용조건을 설정하지 않았어요.')).toBeVisible();
    expect(
      canvas.getByText('이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.'),
    ).toBeVisible();
    expect(canvas.queryByRole('switch', { name: '라이센스 설정' })).toBeNull();
    expect(canvas.queryByRole('radiogroup', { name: '개인적 이용' })).toBeNull();
  },
  render: (args) => <WebEditorStory {...args} />,
};

export const MobileSubmittedRightsLockedContract: Story = {
  ...MobileRights,
  args: {
    ...MobileRights.args,
    allowAiProhibitFilter: false,
    rightsLockedMediaIds: new Set(['media-2']),
    selectedKey: 'media-2',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(
      canvas.getByText('이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.'),
    ).toBeVisible();
    expect(canvas.queryByRole('switch', { name: '라이센스 설정' })).toBeNull();
    expect(canvas.queryByRole('button', { name: 'AI 학습 방지 필터(베타)' })).toBeNull();
  },
};

export const ReorderContract: Story = {
  args: { media: reorderMedia, onMoveMedia: fn(), selectedKey: 'media-1' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(canvas.getByRole('button', { name: '앞으로 이동' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(canvas.getByRole('button', { name: '뒤로 이동' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await userEvent.click(canvas.getByRole('button', { name: '뒤로 이동' }));

    expect(canvas.getByText('2 / 3')).toBeVisible();
    expect(canvas.getAllByRole('img', { name: '선택한 첨부 이미지 2 미리보기' })[0]).toBeVisible();
    expect(canvas.getByRole('button', { name: '앞으로 이동' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  },
  render: (args) => <WebEditorStory {...args} />,
};
