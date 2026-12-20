import {
  isValidMediaPublicationRights,
  MEDIA_USE_PERMISSION_LABELS,
  MediaUsePermission,
  mediaUseTermsUrl,
} from '@kosmo/core/media-metadata';
import { Link } from 'expo-router';
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyrightIcon,
  ExternalLinkIcon,
  FlagIcon,
  InfoIcon,
  XIcon,
} from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFeatureFlag } from '@/components/FeatureFlagsContext';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import { Image } from '@/components/ui/RemoteImage';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Switch } from '@/components/ui/Switch';
import { Tab, TabList } from '@/components/ui/Tabs';
import { Text } from '@/components/ui/Text';
import { TextArea } from '@/components/ui/TextField';
import { getPublicWebOrigin } from '@/config/origin';
import { space } from '@/theme/tokens';
import { getComposerMediaPreviewUri } from './PostComposerMediaControls';
import type { MediaPublicationRights } from '@kosmo/core/media-metadata';
import type { Href } from 'expo-router';
import type { ReactNode, RefObject } from 'react';
import type { TextTone } from '@/components/ui/Text';
import type { ComposerMediaItem } from './PostComposerMediaControls';

export type ComposerMediaEditorTool = 'alt' | 'nightshade' | 'rights' | 'sensitive';
export type ComposerMediaEditorMobileState =
  | 'alt'
  | 'default'
  | 'nightshade'
  | 'rights'
  | 'sensitive';

export type ComposerMediaEditorProps = {
  readonly allowAiProhibitFilter?: boolean;
  readonly media: readonly ComposerMediaItem[];
  readonly mobileState?: ComposerMediaEditorMobileState;
  readonly onAltTextChange: (key: string, altText: string) => void;
  readonly onApplyAiProhibitFilterChange: (key: string, value: boolean) => void;
  readonly onRightsChange: (key: string, rights: MediaPublicationRights | undefined) => void;
  readonly onBack: () => void;
  readonly onClose: () => void;
  readonly onDone: () => void;
  readonly onMoveMedia?: (key: string, toIndex: number) => void;
  readonly onSelectMedia: (key: string) => void;
  readonly onSensitiveMediaChange: (value: boolean) => void;
  readonly onToolChange: (tool: ComposerMediaEditorTool) => void;
  readonly presentation: 'mobile' | 'web';
  readonly rightsLockedMediaIds?: ReadonlySet<string>;
  readonly selectedKey: string;
  readonly sensitiveMedia: boolean;
  readonly showImageEditPreview?: boolean;
  readonly tool: ComposerMediaEditorTool;
};

const altTextLimit = 1000;
const defaultMediaPublicationRights: MediaPublicationRights = {
  personal: MediaUsePermission.DENY,
  noncommercial: MediaUsePermission.DENY,
  commercial: MediaUsePermission.DENY,
};
const mediaPublicationRightOptions = [
  { label: MEDIA_USE_PERMISSION_LABELS[MediaUsePermission.DENY], value: MediaUsePermission.DENY },
  {
    label: MEDIA_USE_PERMISSION_LABELS[MediaUsePermission.ORIGINAL],
    value: MediaUsePermission.ORIGINAL,
  },
  { label: MEDIA_USE_PERMISSION_LABELS[MediaUsePermission.EDIT], value: MediaUsePermission.EDIT },
] as const;
const mediaPublicationRightPurposes = [
  { label: '개인적 이용', rowLabel: '개인', scope: 'personal' },
  { label: '비상업적 이용', rowLabel: '비상업', scope: 'noncommercial' },
  { label: '상업적 이용', rowLabel: '상업', scope: 'commercial' },
] as const satisfies readonly {
  label: string;
  rowLabel: string;
  scope: keyof MediaPublicationRights;
}[];

export function ComposerMediaEditor(props: ComposerMediaEditorProps) {
  const nightshadeEnabled = useFeatureFlag('post-composer-nightshade');
  const backRef = useRef<View>(null);
  const selectedIndex = Math.max(
    0,
    props.media.findIndex(({ key }) => key === props.selectedKey),
  );
  const selected = props.media[selectedIndex];
  const mobile = props.presentation === 'mobile';
  const aiProhibitFilterAvailable = nightshadeEnabled && (props.allowAiProhibitFilter ?? true);
  const tool = !aiProhibitFilterAvailable && props.tool === 'nightshade' ? 'alt' : props.tool;
  const mobileState = props.mobileState ?? props.tool;
  const mobileTool =
    mobileState === 'default' || (!aiProhibitFilterAvailable && mobileState === 'nightshade')
      ? null
      : mobileState;

  useEffect(() => {
    backRef.current?.focus();
  }, []);

  return (
    <Surface
      style={[styles.root, styles.fillContainer, { width: '100%' }]}
      testID={mobile ? 'mobile-composer-media-editor' : 'web-composer-media-editor'}
      tone="surface"
    >
      <EditorHeader
        backRef={backRef}
        mobile={mobile}
        onBack={props.onBack}
        onClose={props.onClose}
        onDone={props.onDone}
      />

      {mobile ? (
        <>
          <ScrollView
            contentContainerStyle={styles.mobileScrollContent}
            keyboardShouldPersistTaps="handled"
            style={styles.mobileScroll}
          >
            <MediaGallery
              media={props.media}
              mobile
              onSelectMedia={props.onSelectMedia}
              selectedKey={selected?.key}
            />
            {props.onMoveMedia && selected && props.media.length > 1 ? (
              <MediaOrderControls
                mediaCount={props.media.length}
                onMoveMedia={props.onMoveMedia}
                selected={selected}
                selectedIndex={selectedIndex}
              />
            ) : null}
            <View style={styles.mobilePreview}>
              <MediaPreview
                mediaCount={props.media.length}
                selected={selected}
                selectedIndex={selectedIndex}
              />
            </View>
            <Separator />
            <View accessibilityLabel="미디어 편집 도구" style={styles.mobileActions}>
              <MobileToolButton
                icon={(tone) => (
                  <Text tone={tone} variant="labelS">
                    ALT
                  </Text>
                )}
                label="대체 텍스트 편집"
                onPress={() => props.onToolChange('alt')}
                selected={mobileTool === 'alt'}
              />
              <MobileToolButton
                icon={(tone) => <Icon icon={FlagIcon} size={20} tone={tone} />}
                label="민감도 편집"
                onPress={() => props.onToolChange('sensitive')}
                selected={mobileTool === 'sensitive'}
              />
              {aiProhibitFilterAvailable ? (
                <MobileToolButton
                  icon={(tone) => (
                    <Text tone={tone} variant="labelS">
                      AI
                    </Text>
                  )}
                  label="AI 학습 방지 필터(베타)"
                  onPress={() => props.onToolChange('nightshade')}
                  selected={mobileTool === 'nightshade'}
                />
              ) : null}
              <MobileToolButton
                icon={(tone) => <Icon icon={CopyrightIcon} size={20} tone={tone} />}
                label="이용조건"
                onPress={() => props.onToolChange('rights')}
                selected={mobileTool === 'rights'}
              />
            </View>
            {mobileTool ? (
              <MobileToolSheet
                {...props}
                selected={selected}
                selectedIndex={selectedIndex}
                tool={mobileTool}
              />
            ) : null}
          </ScrollView>
        </>
      ) : (
        <>
          <EditorTabs
            nightshadeEnabled={aiProhibitFilterAvailable}
            onToolChange={props.onToolChange}
            showImageEditPreview={props.showImageEditPreview ?? false}
            tool={tool}
          />
          <View style={styles.webBody}>
            <View style={styles.webWorkspace}>
              <MediaPreview
                mediaCount={props.media.length}
                selected={selected}
                selectedIndex={selectedIndex}
              />
              <MediaGallery
                media={props.media}
                onSelectMedia={props.onSelectMedia}
                selectedKey={selected?.key}
              />
              {props.onMoveMedia && selected && props.media.length > 1 ? (
                <MediaOrderControls
                  mediaCount={props.media.length}
                  onMoveMedia={props.onMoveMedia}
                  selected={selected}
                  selectedIndex={selectedIndex}
                />
              ) : null}
            </View>
            <WebToolPanel
              {...props}
              selected={selected}
              selectedIndex={selectedIndex}
              tool={tool}
            />
          </View>
          <View style={styles.footer} testID="composer-media-editor-footer">
            <Button onPress={props.onDone}>완료</Button>
          </View>
        </>
      )}
    </Surface>
  );
}

function EditorHeader({
  backRef,
  mobile,
  onBack,
  onClose,
  onDone,
}: {
  readonly backRef: RefObject<View | null>;
  readonly mobile: boolean;
  readonly onBack: () => void;
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  return (
    <>
      <View style={styles.header}>
        <IconButton
          accessibilityLabel="미디어 편집에서 뒤로"
          controlRef={backRef}
          onPress={onBack}
          size={32}
          touchTarget={44}
        >
          <Icon icon={ArrowLeftIcon} size={20} />
        </IconButton>
        <Text style={styles.title} variant="headingS">
          미디어 편집
        </Text>
        {mobile ? (
          <PressableSurface
            accessibilityLabel="완료"
            accessibilityRole="button"
            onPress={onDone}
            radius={8}
            style={styles.mobileDone}
          >
            <Text variant="labelM">완료</Text>
          </PressableSurface>
        ) : (
          <IconButton
            accessibilityLabel="미디어 편집 닫기"
            onPress={onClose}
            size={32}
            touchTarget={44}
          >
            <Icon icon={XIcon} size={20} />
          </IconButton>
        )}
      </View>
      <Separator />
    </>
  );
}

function EditorTabs({
  nightshadeEnabled,
  onToolChange,
  showImageEditPreview,
  tool,
}: {
  readonly nightshadeEnabled: boolean;
  readonly onToolChange: (tool: ComposerMediaEditorTool) => void;
  readonly showImageEditPreview: boolean;
  readonly tool: ComposerMediaEditorTool;
}) {
  const tabs = [
    ...(showImageEditPreview
      ? [
          <Tab
            key="image-edit"
            option={{
              accessibilityLabel: '이미지 편집 (준비 중)',
              disabled: true,
              label: '이미지 편집',
              value: 'image-edit',
            }}
          />,
        ]
      : []),
    <Tab key="alt" option={{ label: '대체 텍스트', value: 'alt' }} />,
    <Tab key="sensitive" option={{ label: '민감도', value: 'sensitive' }} />,
    ...(nightshadeEnabled
      ? [
          <Tab
            key="nightshade"
            option={{ label: 'AI 학습 방지 필터(베타)', value: 'nightshade' }}
          />,
        ]
      : []),
    <Tab key="rights" option={{ label: '이용조건', value: 'rights' }} />,
  ];

  return (
    <TabList
      accessibilityLabel="미디어 편집 도구"
      onValueChange={onToolChange}
      value={tool}
      variant="underline"
    >
      {tabs}
    </TabList>
  );
}

function MediaPreview({
  mediaCount,
  selected,
  selectedIndex,
}: {
  readonly mediaCount: number;
  readonly selected: ComposerMediaItem | undefined;
  readonly selectedIndex: number;
}) {
  return (
    <Surface style={styles.previewSection} tone="surface">
      {selected ? (
        <Surface radius={12} style={styles.selectedPreview}>
          <Image
            accessibilityIgnoresInvertColors
            accessibilityLabel={`선택한 첨부 이미지 ${selectedIndex + 1} 미리보기`}
            aria-label={`선택한 첨부 이미지 ${selectedIndex + 1} 미리보기`}
            accessibilityRole="image"
            contentFit="contain"
            source={{ uri: getComposerMediaPreviewUri(selected) }}
            style={styles.fill}
          />
        </Surface>
      ) : (
        <Surface radius={12} style={styles.selectedPreview} tone="elevated">
          <Text tone="secondary" variant="copyM">
            편집할 미디어가 없습니다.
          </Text>
        </Surface>
      )}
      <Surface radius="full" style={styles.imageIndex} tone="scrim">
        <Text tone="onMedia" variant="labelS">
          {mediaCount === 0 ? '0 / 0' : `${selectedIndex + 1} / ${mediaCount}`}
        </Text>
      </Surface>
    </Surface>
  );
}

function MediaGallery({
  media,
  mobile = false,
  onSelectMedia,
  selectedKey,
}: {
  readonly media: readonly ComposerMediaItem[];
  readonly mobile?: boolean;
  readonly onSelectMedia: (key: string) => void;
  readonly selectedKey: string | undefined;
}) {
  return (
    <>
      {mobile ? <Separator /> : null}
      <ScrollView
        accessibilityLabel="편집할 첨부 이미지 선택"
        contentContainerStyle={[styles.galleryContent, mobile && styles.mobileGalleryContent]}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.mediaGallery, mobile && styles.mobileMediaGallery]}
        testID="composer-media-editor-gallery"
      >
        {media.map((item, index) => {
          const selected = item.key === selectedKey;
          return (
            <PressableSurface
              accessibilityLabel={`첨부 이미지 ${index + 1} 선택`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              border={selected ? 'selected' : 'subtle'}
              key={item.key}
              onPress={() => onSelectMedia(item.key)}
              radius={8}
              style={[styles.thumbnailTarget, mobile && styles.mobileThumbnailTarget]}
            >
              <Surface radius={4} style={[styles.thumbnail, mobile && styles.mobileThumbnail]}>
                <Image
                  accessibilityLabel=""
                  accessibilityIgnoresInvertColors
                  source={{ uri: getComposerMediaPreviewUri(item) }}
                  style={styles.fill}
                />
              </Surface>
            </PressableSurface>
          );
        })}
      </ScrollView>
    </>
  );
}

function MediaOrderControls({
  mediaCount,
  onMoveMedia,
  selected,
  selectedIndex,
}: {
  readonly mediaCount: number;
  readonly onMoveMedia: (key: string, toIndex: number) => void;
  readonly selected: ComposerMediaItem;
  readonly selectedIndex: number;
}) {
  return (
    <View style={styles.mediaOrderControls}>
      <IconButton
        accessibilityLabel="앞으로 이동"
        disabled={selectedIndex === 0}
        onPress={() => onMoveMedia(selected.key, selectedIndex - 1)}
        size={32}
        touchTarget={44}
      >
        <Icon icon={ChevronLeftIcon} size={20} />
      </IconButton>
      <IconButton
        accessibilityLabel="뒤로 이동"
        disabled={selectedIndex === mediaCount - 1}
        onPress={() => onMoveMedia(selected.key, selectedIndex + 1)}
        size={32}
        touchTarget={44}
      >
        <Icon icon={ChevronRightIcon} size={20} />
      </IconButton>
    </View>
  );
}

// Use Rights는 최초 게시 처리에서 확정되므로, 게시된 이미지와 저장을 시도해 실패한 새 이미지는 바꾸지 못하게 잠근다.
function isRightsLocked(
  item: ComposerMediaItem | undefined,
  lockedMediaIds: ReadonlySet<string> | undefined,
): boolean {
  if (item?.kind === 'existing') {
    return true;
  }
  return item?.mediaId !== undefined && (lockedMediaIds?.has(item.mediaId) ?? false);
}

function WebToolPanel(
  props: ComposerMediaEditorProps & {
    readonly selected: ComposerMediaItem | undefined;
    readonly selectedIndex: number;
  },
) {
  const rightsLocked = isRightsLocked(props.selected, props.rightsLockedMediaIds);

  return (
    <View style={styles.webToolPanel} testID="composer-media-editor-tool-panel">
      <Separator orientation="vertical" />
      <ScrollView
        contentContainerStyle={styles.webToolPanelContent}
        keyboardShouldPersistTaps="handled"
        style={styles.webToolPanelScroll}
      >
        {props.tool === 'alt' && props.selected?.kind === 'existing' ? (
          <ExistingAltToolContent altText={props.selected.altText} />
        ) : props.tool === 'alt' ? (
          <AltToolContent
            altText={props.selected?.altText ?? ''}
            itemNumber={props.selectedIndex + 1}
            onAltTextChange={(value) => {
              if (props.selected) {
                props.onAltTextChange(props.selected.key, value);
              }
            }}
          />
        ) : props.tool === 'sensitive' ? (
          <SensitiveToolContent
            onSensitiveMediaChange={props.onSensitiveMediaChange}
            sensitiveMedia={props.sensitiveMedia}
          />
        ) : props.tool === 'rights' && rightsLocked ? (
          <ExistingRightsToolContent rights={props.selected?.rights} />
        ) : props.tool === 'rights' ? (
          <RightsToolContent
            itemNumber={props.selectedIndex + 1}
            onRightsChange={(rights) => {
              if (props.selected) {
                props.onRightsChange(props.selected.key, rights);
              }
            }}
            rights={props.selected?.rights}
          />
        ) : (
          <NightshadeToolContent
            applyAiProhibitFilter={props.selected?.applyAiProhibitFilter ?? false}
            itemNumber={props.selectedIndex + 1}
            onApplyAiProhibitFilterChange={(value) => {
              if (props.selected) {
                props.onApplyAiProhibitFilterChange(props.selected.key, value);
              }
            }}
          />
        )}
      </ScrollView>
    </View>
  );
}

function MobileToolSheet(
  props: ComposerMediaEditorProps & {
    readonly selected: ComposerMediaItem | undefined;
    readonly selectedIndex: number;
  },
) {
  const rightsLocked = isRightsLocked(props.selected, props.rightsLockedMediaIds);

  return (
    <Surface
      border="subtle"
      corners="top"
      padding={16}
      radius={16}
      style={[
        styles.mobileToolSheet,
        props.tool === 'alt' ? styles.mobileAltSheet : styles.mobileSensitiveSheet,
      ]}
      testID="mobile-composer-media-editor-tool-sheet"
      tone="elevated"
    >
      {props.tool === 'alt' && props.selected?.kind === 'existing' ? (
        <ExistingAltToolContent altText={props.selected.altText} />
      ) : props.tool === 'alt' ? (
        <AltToolContent
          altText={props.selected?.altText ?? ''}
          compact
          itemNumber={props.selectedIndex + 1}
          onAltTextChange={(value) => {
            if (props.selected) {
              props.onAltTextChange(props.selected.key, value);
            }
          }}
        />
      ) : props.tool === 'sensitive' ? (
        <SensitiveToolContent
          onSensitiveMediaChange={props.onSensitiveMediaChange}
          sensitiveMedia={props.sensitiveMedia}
        />
      ) : props.tool === 'rights' && rightsLocked ? (
        <ExistingRightsToolContent rights={props.selected?.rights} />
      ) : props.tool === 'rights' ? (
        <RightsToolContent
          compact
          itemNumber={props.selectedIndex + 1}
          onRightsChange={(rights) => {
            if (props.selected) {
              props.onRightsChange(props.selected.key, rights);
            }
          }}
          rights={props.selected?.rights}
        />
      ) : (
        <NightshadeToolContent
          applyAiProhibitFilter={props.selected?.applyAiProhibitFilter ?? false}
          compact
          itemNumber={props.selectedIndex + 1}
          onApplyAiProhibitFilterChange={(value) => {
            if (props.selected) {
              props.onApplyAiProhibitFilterChange(props.selected.key, value);
            }
          }}
        />
      )}
    </Surface>
  );
}

function AltToolContent({
  altText,
  compact = false,
  itemNumber,
  onAltTextChange,
}: {
  readonly altText: string;
  readonly compact?: boolean;
  readonly itemNumber: number;
  readonly onAltTextChange: (value: string) => void;
}) {
  return (
    <>
      {!compact ? (
        <Text tone="secondary" variant="copyS">
          이미지 {itemNumber}
        </Text>
      ) : null}
      <Text style={styles.toolTitle} variant="headingS">
        대체 텍스트
      </Text>
      {!compact ? (
        <Text tone="secondary" variant="copyM">
          이미지를 보지 못하는 사람도 게시물의 맥락을 이해할 수 있게 설명합니다.
        </Text>
      ) : null}
      <TextArea
        accessibilityLabel="이미지 설명"
        label={compact ? undefined : '이미지 설명'}
        onChangeText={(value) => onAltTextChange([...value].slice(0, altTextLimit).join(''))}
        placeholder="이미지에서 중요한 내용을 설명해 주세요."
        style={compact ? styles.mobileTextArea : undefined}
        value={altText}
      />
      {!compact ? (
        <>
          <Text tone="secondary" variant="copyS">
            안내문은 입력 영역 밖에 유지됩니다.
          </Text>
          <View style={styles.spacer} />
        </>
      ) : null}
      <Text style={styles.counter} tone="secondary" variant="copyS">
        {[...altText].length} / {altTextLimit}
      </Text>
    </>
  );
}

function SensitiveToolContent({
  onSensitiveMediaChange,
  sensitiveMedia,
}: {
  readonly onSensitiveMediaChange: (value: boolean) => void;
  readonly sensitiveMedia: boolean;
}) {
  return (
    <>
      <Text style={styles.toolTitle} variant="headingS">
        민감도
      </Text>
      <Text tone="secondary" variant="copyM">
        이 설정은 게시물에 첨부한 모든 이미지에 함께 적용됩니다.
      </Text>
      <Surface
        border="default"
        padding={12}
        radius={12}
        style={styles.sensitiveSetting}
        tone="elevated"
      >
        <View style={styles.sensitiveCopy}>
          <Text variant="labelM">민감한 이미지</Text>
          <Text tone="secondary" variant="copyS">
            켜면 모든 첨부 이미지를 기본적으로 가립니다.
          </Text>
        </View>
        <Switch
          accessibilityLabel="민감한 이미지"
          onValueChange={onSensitiveMediaChange}
          value={sensitiveMedia}
        />
      </Surface>
    </>
  );
}

function ExistingAltToolContent({ altText }: { readonly altText: string }) {
  const trimmed = altText.trim();

  return (
    <>
      <Text variant="headingS" style={{ textAlign: 'center' }}>
        대체 텍스트
      </Text>
      <Text accessibilityLabel="이미지 설명" variant="copyM">
        {trimmed || '대체 텍스트가 없습니다.'}
      </Text>
      <Text tone="secondary" variant="copyS">
        이미 올린 이미지의 대체 텍스트 수정은 곧 지원할 예정이에요.
      </Text>
    </>
  );
}

function ExistingRightsToolContent({
  rights,
}: {
  readonly rights: MediaPublicationRights | null | undefined;
}) {
  return (
    <>
      <Text variant="headingS" style={{ textAlign: 'center' }}>
        이용조건
      </Text>
      {rights ? (
        <View style={{ gap: space[4] }}>
          {mediaPublicationRightPurposes.map(({ label, scope }) => (
            <View
              key={scope}
              style={{
                alignItems: 'center',
                flexDirection: 'row',
                justifyContent: 'space-between',
              }}
            >
              <Text variant="copyM">{label}</Text>
              <Text variant="copyM">{MEDIA_USE_PERMISSION_LABELS[rights[scope]]}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text tone="secondary" variant="copyM">
          이용조건을 설정하지 않았어요.
        </Text>
      )}
      <Text tone="secondary" variant="copyS">
        이미 올린 이미지의 이용조건 수정은 곧 지원할 예정이에요.
      </Text>
    </>
  );
}

function NightshadeToolContent({
  applyAiProhibitFilter,
  compact = false,
  itemNumber,
  onApplyAiProhibitFilterChange,
}: {
  readonly applyAiProhibitFilter: boolean;
  readonly compact?: boolean;
  readonly itemNumber: number;
  readonly onApplyAiProhibitFilterChange: (value: boolean) => void;
}) {
  return (
    <>
      {!compact ? (
        <Text tone="secondary" variant="copyS">
          이미지 {itemNumber}
        </Text>
      ) : null}
      <Text style={styles.toolTitle} variant="headingS">
        AI 학습 방지 필터(베타)
      </Text>
      <Surface
        border="default"
        padding={12}
        radius={12}
        style={styles.sensitiveSetting}
        tone="elevated"
      >
        <View style={styles.sensitiveCopy}>
          <Text variant="labelM">AI 학습 방지 필터 적용</Text>
          <Text tone="secondary" variant="copyS">
            실험적인 기능이며 예고 없이 변경될 수 있습니다.
            {'\n'}
            이미지 처리는 10~30분이 소요되며 작업 대기열 상황에 따라 더 오래 지연될 수 있습니다.
          </Text>
        </View>
        <Switch
          accessibilityLabel={`첨부 이미지 ${itemNumber} AI 학습 방지 필터 적용`}
          onValueChange={onApplyAiProhibitFilterChange}
          value={applyAiProhibitFilter}
        />
      </Surface>
    </>
  );
}

function RightsToolContent({
  compact = false,
  itemNumber,
  onRightsChange,
  rights,
}: {
  readonly compact?: boolean;
  readonly itemNumber: number;
  readonly onRightsChange: (rights: MediaPublicationRights | undefined) => void;
  readonly rights: MediaPublicationRights | undefined;
}) {
  return (
    <>
      {!compact ? (
        <Text tone="secondary" variant="copyS">
          이미지 {itemNumber}
        </Text>
      ) : null}
      <Text style={styles.toolTitle} variant="headingS">
        이용조건
      </Text>
      <Surface
        border="default"
        padding={12}
        radius={12}
        style={styles.sensitiveSetting}
        tone="elevated"
      >
        <View style={styles.sensitiveCopy}>
          <Text variant="labelM">라이센스 설정</Text>
        </View>
        <Switch
          accessibilityLabel="라이센스 설정"
          onValueChange={(enabled) =>
            onRightsChange(enabled ? { ...defaultMediaPublicationRights } : undefined)
          }
          value={rights !== undefined}
        />
      </Surface>
      <View style={styles.rightsNotice}>
        <Icon icon={InfoIcon} size={16} tone="secondary" />
        <Text style={styles.rightsNoticeText} tone="secondary" variant="copyS">
          저작권을 보유한 이미지에만 설정하세요.
        </Text>
      </View>
      {rights ? (
        <>
          <View style={styles.rightsMatrix}>
            <View style={styles.rightsMatrixHeader}>
              <View style={styles.rightsRowLabelColumn} />
              <View style={styles.rightsMatrixOptions}>
                {mediaPublicationRightOptions.map((option) => (
                  <Text
                    key={option.value}
                    style={styles.rightsColumnHeader}
                    tone="secondary"
                    variant="copyS"
                  >
                    {option.label}
                  </Text>
                ))}
              </View>
            </View>
            {mediaPublicationRightPurposes.map(({ label, rowLabel, scope }) => (
              <View key={scope} style={styles.rightsMatrixRow}>
                <Text style={styles.rightsRowLabelColumn} variant="labelS">
                  {rowLabel}
                </Text>
                <RadioGroup
                  accessibilityLabel={label}
                  onChange={(value) => {
                    const nextRights = { ...rights, [scope]: value };
                    if (isValidMediaPublicationRights(nextRights)) {
                      onRightsChange(nextRights);
                    }
                  }}
                  style={styles.rightsMatrixOptions}
                  value={rights[scope]}
                >
                  {mediaPublicationRightOptions.map((option) => {
                    const nextRights = { ...rights, [scope]: option.value };
                    // The column headers provide visible labels; each radio keeps its canonical accessible label.
                    return (
                      <RadioOption
                        key={option.value}
                        children={false}
                        option={{
                          ...option,
                          disabled: !isValidMediaPublicationRights(nextRights),
                        }}
                        style={styles.rightsMatrixOption}
                      />
                    );
                  })}
                </RadioGroup>
              </View>
            ))}
          </View>
          <Link
            asChild
            href={mediaUseTermsUrl(rights, getPublicWebOrigin()) as Href}
            rel="noopener noreferrer"
            target="_blank"
          >
            <PressableSurface
              accessibilityLabel="이용조건 보기"
              accessibilityRole="link"
              feedback="none"
              radius={8}
              style={styles.rightsTermsLink}
            >
              <Text tone="link" variant="labelS">
                이용조건 보기
              </Text>
              <Icon icon={ExternalLinkIcon} size={16} tone="link" />
            </PressableSurface>
          </Link>
        </>
      ) : null}
    </>
  );
}

function MobileToolButton({
  icon,
  label,
  onPress,
  selected,
}: {
  readonly icon: (tone: TextTone) => ReactNode;
  readonly label: string;
  readonly onPress: () => void;
  readonly selected: boolean;
}) {
  return (
    <Button
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={styles.mobileToolButton}
      tone={selected ? 'primary' : 'secondary'}
    >
      {icon(selected ? 'onPrimary' : 'default')}
    </Button>
  );
}

const styles = StyleSheet.create({
  root: { alignSelf: 'center', overflow: 'hidden' },
  fillContainer: { flex: 1, height: '100%', minHeight: 0 },
  fill: { height: '100%', width: '100%' },
  mobileScroll: { flex: 1, minHeight: 0 },
  mobileScrollContent: { flexGrow: 1 },
  mobilePreview: { flex: 1, minHeight: 120 },
  // 아래 구분선 1을 더해 이전 높이 64를 유지한다.
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 63,
    paddingHorizontal: space[12],
  },
  title: { flex: 1, textAlign: 'center' },
  mobileDone: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  webBody: { flex: 1, flexDirection: 'row', minHeight: 0 },
  webWorkspace: { flex: 1, minWidth: 0 },
  previewSection: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 0,
    padding: space[24],
    position: 'relative',
  },
  selectedPreview: { height: '100%', maxHeight: 390, overflow: 'hidden', width: '100%' },
  imageIndex: {
    alignItems: 'center',
    height: 24,
    justifyContent: 'center',
    minWidth: 44,
    paddingHorizontal: space[8],
    position: 'absolute',
    right: 34,
    top: 34,
  },
  mediaGallery: {
    flexGrow: 0,
    height: 68,
    width: '100%',
  },
  galleryContent: {
    alignItems: 'center',
    flexGrow: 1,
    gap: space[8],
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  // 테두리 1과 안쪽 여백 1을 더해 이전 2 두께 링과 같은 바깥 크기를 맞춘다.
  thumbnailTarget: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    padding: 1,
    width: 48,
  },
  thumbnail: { height: 44, overflow: 'hidden', width: 44 },
  // 위 구분선 1을 더해 이전 높이 76을 유지한다.
  mobileMediaGallery: { height: 75 },
  mediaOrderControls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[8],
    justifyContent: 'center',
    paddingVertical: space[4],
  },
  mobileGalleryContent: { paddingVertical: 11 },
  mobileThumbnailTarget: { height: 54, width: 54 },
  mobileThumbnail: { height: 50, width: 50 },
  webToolPanel: { flexDirection: 'row', flexGrow: 0, width: 280 },
  webToolPanelScroll: { flex: 1 },
  webToolPanelContent: {
    flexGrow: 1,
    gap: space[12],
    padding: 20,
  },
  toolTitle: { textAlign: 'center' },
  spacer: { flex: 1 },
  counter: { textAlign: 'right' },
  sensitiveSetting: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 72,
  },
  sensitiveCopy: { flex: 1, gap: space[4] },
  rightsNotice: { alignItems: 'center', flexDirection: 'row', gap: space[4] },
  rightsNoticeText: { flex: 1 },
  rightsMatrix: { gap: space[4] },
  rightsMatrixHeader: { alignItems: 'center', flexDirection: 'row' },
  rightsColumnHeader: { flex: 1, textAlign: 'center' },
  rightsMatrixRow: { alignItems: 'center', flexDirection: 'row' },
  rightsRowLabelColumn: { width: space[48] },
  rightsMatrixOptions: { flex: 1, flexDirection: 'row' },
  rightsMatrixOption: {
    flex: 1,
    justifyContent: 'center',
    minHeight: space[48],
    minWidth: space[48],
    padding: 0,
  },
  rightsTermsLink: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: space[4],
    minHeight: 48,
  },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 64,
    justifyContent: 'flex-end',
    paddingRight: 18,
    paddingVertical: 10,
  },
  // 위 구분선 1을 더해 이전 높이 66을 유지한다.
  mobileActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[8],
    height: 65,
    justifyContent: 'center',
  },
  mobileToolButton: { height: 44, minHeight: 44, minWidth: 44, padding: 0, width: 44 },
  mobileAltSheet: { minHeight: 176 },
  mobileSensitiveSheet: { minHeight: 184 },
  // 전체 테두리 1이 위쪽 선만 보이게 좌우를 화면 밖으로 밀고, 아래 테두리만큼 여백을 줄여 높이를 유지한다.
  mobileToolSheet: {
    gap: space[8],
    marginHorizontal: -1,
    paddingBottom: space[16] - 1,
  },
  mobileTextArea: { minHeight: 80 },
});
