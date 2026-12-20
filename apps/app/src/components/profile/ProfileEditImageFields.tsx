import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  formatImageUploadFailureMessage,
  formatImageUploadRetryLabel,
} from '@/components/media/imageUploadErrors';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Image } from '@/components/ui/RemoteImage';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { breakpoints, space } from '@/theme/tokens';
import cameraAffordanceAsset from '../../../assets/profile/profile-edit-camera.png';
import cameraAffordanceDisabledAsset from '../../../assets/profile/profile-edit-camera-disabled.png';
import type { Ref } from 'react';
import type { ImageSourcePropType } from 'react-native';
import type { SurfaceTone } from '@/components/ui/Surface';
import type { LayoutStyle } from '@/theme/layoutStyle';
import type { ProfileEditImageDraft } from './profileEditState';

// 번들러에 따라 정적 이미지가 URL 문자열이나 source 객체로 들어온다.
const toImageSource = (asset: unknown): ImageSourcePropType =>
  typeof asset === 'string' ? { uri: asset } : (asset as ImageSourcePropType);
const cameraAffordanceSource = toImageSource(cameraAffordanceAsset);
const cameraAffordanceDisabledSource = toImageSource(cameraAffordanceDisabledAsset);

type ProfileEditImageFieldsProps = {
  avatar: ProfileEditImageDraft;
  disabled?: boolean;
  header: ProfileEditImageDraft;
  onAvatarEdit?: () => void;
  onAvatarRemove?: () => void;
  onAvatarRetry?: () => void;
  onHeaderEdit?: () => void;
  onHeaderRemove?: () => void;
  onHeaderRetry?: () => void;
};

type ImageFieldStatus = {
  kind: 'info' | 'error';
  message: string;
};

function getImageFieldStatus(
  subject: '아바타 이미지' | '헤더 이미지',
  draft: ProfileEditImageDraft,
): ImageFieldStatus | null {
  if (draft.kind === 'removed') {
    return { kind: 'info', message: `${subject}가 제거됩니다.` };
  }

  if (draft.kind !== 'replacement') {
    return null;
  }

  if (draft.uploadState === 'uploading') {
    return { kind: 'info', message: `${subject} 업로드를 기다리고 있어요.` };
  }

  if (draft.uploadState === 'error') {
    return {
      kind: 'error',
      message: formatImageUploadFailureMessage(
        subject,
        draft.failure ?? { reason: 'transient', stage: 'transfer' },
      ),
    };
  }

  return { kind: 'info', message: `새 ${subject}가 선택됐어요.` };
}

function ImageStatus({
  subject,
  onRetry,
  status,
}: {
  subject: '아바타 이미지' | '헤더 이미지';
  onRetry?: () => void;
  status: ImageFieldStatus | null;
}) {
  if (!status) {
    return null;
  }

  return (
    <View style={styles.statusRow}>
      <Text
        accessibilityLiveRegion={status.kind === 'error' ? undefined : 'polite'}
        accessibilityRole={status.kind === 'error' ? 'alert' : undefined}
        style={styles.status}
        tone={status.kind === 'error' ? 'danger' : 'secondary'}
        variant="copyS"
      >
        {status.message}
      </Text>
      {status.kind === 'error' && onRetry ? (
        <PressableSurface
          accessibilityLabel={formatImageUploadRetryLabel(subject)}
          accessibilityRole="button"
          onPress={onRetry}
          radius={8}
          style={styles.retry}
        >
          <Text variant="labelS">다시 시도</Text>
        </PressableSurface>
      ) : null}
    </View>
  );
}

// 눌림 피드백은 PressableSurface가 사진 위에 겹쳐 그려야 보인다. 그래서 사진은 눌리는 영역 뒤에
// 깔고, 눌리는 영역(absoluteFill)이 카메라 표식과 안쪽 테두리를 안에 담는다.
// 포커스 링은 바깥으로 그려지므로 눌리는 영역은 overflow hidden 조상 밖에 두고, 사진만 잘라 낸다.
function ImageEditControl({
  accessibilityLabel,
  disabled,
  draft,
  frameStyle,
  frameTone,
  innerBorder = false,
  onEdit,
  onRemove,
  testID,
}: {
  accessibilityLabel: string;
  disabled: boolean;
  draft: ProfileEditImageDraft;
  frameStyle: LayoutStyle;
  frameTone: SurfaceTone;
  innerBorder?: boolean;
  onEdit?: () => void;
  onRemove?: () => void;
  testID: string;
}) {
  const circular = innerBorder;
  const renderTrigger = ({
    expanded,
    onPress,
    ref,
  }: {
    expanded: boolean;
    onPress: () => void;
    ref: Ref<View>;
  }) => (
    <View style={[frameStyle, styles.frame]}>
      <Surface
        radius={circular ? 'full' : undefined}
        style={[styles.fill, styles.clip]}
        tone={frameTone}
      >
        {draft.previewUri ? (
          <Image
            accessibilityLabel=""
            accessibilityIgnoresInvertColors
            contentFit="cover"
            source={{ uri: draft.previewUri }}
            style={styles.fill}
            testID={`${testID}-content`}
          />
        ) : (
          <Surface style={styles.fill} testID={`${testID}-content`} tone="selected" />
        )}
      </Surface>
      <PressableSurface
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded }}
        disabled={disabled}
        disabledAppearance="none"
        onPress={onPress}
        radius={circular ? 'full' : 0}
        ref={ref}
        style={styles.fill}
        testID={testID}
      >
        {innerBorder ? (
          <Surface
            border="default"
            pointerEvents="none"
            radius="full"
            style={styles.fill}
            testID={`${testID}-inner-border`}
          />
        ) : null}
        <Image
          accessibilityLabel=""
          accessibilityElementsHidden
          accessibilityIgnoresInvertColors
          importantForAccessibility="no-hide-descendants"
          source={disabled ? cameraAffordanceDisabledSource : cameraAffordanceSource}
          style={styles.cameraAffordance}
          testID="profile-edit-camera-affordance"
        />
      </PressableSurface>
      {circular ? null : <Separator style={styles.headerDivider} tone="default" />}
    </View>
  );

  if (!draft.previewUri || !onRemove) {
    return renderTrigger({ expanded: false, onPress: onEdit ?? (() => undefined), ref: null });
  }

  return (
    <ActionMenu
      accessibilityLabel={`${accessibilityLabel} 메뉴`}
      disabled={disabled}
      items={[
        { key: 'change', label: '이미지 변경', onSelect: onEdit ?? (() => undefined) },
        { key: 'remove', label: '이미지 삭제', onSelect: onRemove },
        { key: 'cancel', label: '취소', onSelect: () => undefined },
      ]}
      renderTrigger={renderTrigger}
    />
  );
}

export function ProfileEditImageFields({
  avatar,
  disabled = false,
  header,
  onAvatarEdit,
  onAvatarRemove,
  onAvatarRetry,
  onHeaderEdit,
  onHeaderRemove,
  onHeaderRetry,
}: ProfileEditImageFieldsProps) {
  const { width } = useWindowDimensions();
  const mobile = Platform.OS !== 'web' || width < breakpoints.compact;
  const avatarFrameSize = mobile ? 96 : 128;
  const headerStatus = getImageFieldStatus('헤더 이미지', header);
  const avatarStatus = getImageFieldStatus('아바타 이미지', avatar);

  return (
    <View style={styles.root}>
      <ImageEditControl
        accessibilityLabel="헤더 이미지 변경"
        disabled={disabled || !onHeaderEdit}
        draft={header}
        onEdit={onHeaderEdit}
        onRemove={onHeaderRemove}
        frameStyle={styles.headerPreview}
        frameTone="selected"
        testID="profile-edit-header-preview"
      />

      <View
        style={[styles.avatarRow, { minHeight: mobile ? 64 : 80 }]}
        testID="profile-edit-avatar-row"
      >
        <Surface
          padding={4}
          radius="full"
          style={{
            height: avatarFrameSize,
            marginTop: -avatarFrameSize / 2,
            width: avatarFrameSize,
          }}
          testID="profile-edit-avatar-preview-frame"
          tone="canvas"
        >
          <ImageEditControl
            accessibilityLabel="아바타 이미지 편집"
            disabled={disabled || !onAvatarEdit}
            draft={avatar}
            frameStyle={{ height: avatarFrameSize - 8, width: avatarFrameSize - 8 }}
            frameTone="surface"
            innerBorder
            onEdit={onAvatarEdit}
            onRemove={onAvatarRemove}
            testID="profile-edit-avatar-preview"
          />
        </Surface>
      </View>

      <View style={[styles.statuses, (headerStatus || avatarStatus) && styles.statusesWithStatus]}>
        <ImageStatus subject="헤더 이미지" onRetry={onHeaderRetry} status={headerStatus} />
        <ImageStatus subject="아바타 이미지" onRetry={onAvatarRetry} status={avatarStatus} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%' },
  fill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
  frame: { position: 'relative' },
  clip: { overflow: 'hidden' },
  headerPreview: { aspectRatio: 3, width: '100%' },
  headerDivider: { bottom: 0, left: 0, position: 'absolute', right: 0 },
  cameraAffordance: {
    height: 40,
    left: '50%',
    marginLeft: -20,
    marginTop: -20,
    pointerEvents: 'none',
    position: 'absolute',
    top: '50%',
    width: 40,
  },
  avatarRow: {
    paddingHorizontal: space[16],
  },
  statuses: {
    gap: space[4],
    paddingHorizontal: space[16],
  },
  statusesWithStatus: {
    paddingBottom: space[16],
  },
  status: { flex: 1 },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
  retry: { justifyContent: 'center', minHeight: 36, paddingHorizontal: space[8] },
});
