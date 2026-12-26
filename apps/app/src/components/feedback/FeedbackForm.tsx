import {
  feedbackAttachmentLimit,
  feedbackAttachmentsMaxBytes,
  feedbackBodySchema,
} from '@kosmo/core/validation';
import * as ImagePicker from 'expo-image-picker';
import { ImagePlusIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { trackAnalytics } from '@/analytics/client';
import { releaseImagePreview } from '@/components/media/imageUpload';
import { ComposerTool } from '@/components/post/PostComposer';
import { PostComposerMediaItemsTarget } from '@/components/post/PostComposerMediaItemsTarget';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { TextArea } from '@/components/ui/TextField';
import { captureFeedback } from '@/observability/sentry';
import { useRelayEnvironmentGeneration } from '@/relay/RelayEnvironmentBoundary';
import { layoutRecipes, spacing } from '@/theme/tokens';
import { prepareFeedbackAttachments } from './feedbackAttachments';
import type { FeedbackKind } from '@kosmo/core/enums';
import type { PostComposerSelectedMediaItem } from '@/components/post/PostComposerMediaItemsTarget';

const feedbackOptions = [
  { label: '좋아요', value: 'POSITIVE' },
  { label: '아쉬워요', value: 'NEGATIVE' },
  { label: '이 기능이 필요해요', value: 'FEATURE_REQUEST' },
  { label: '버그를 발견했어요', value: 'BUG_REPORT' },
] as const;

type FeedbackStatus = 'idle' | 'success' | 'error';

export type FeedbackFormState = {
  dirty: boolean;
  submitting: boolean;
};

type Props = {
  onStateChange?: (state: FeedbackFormState) => void;
};

type FeedbackMediaItem = PostComposerSelectedMediaItem;

export function FeedbackForm({ onStateChange }: Props) {
  const environmentGenerationRef = useRelayEnvironmentGeneration();
  const web = Platform.OS === 'web';
  const [kind, setKind] = useState<FeedbackKind>('POSITIVE');
  const [body, setBody] = useState('');
  const [bodyTouched, setBodyTouched] = useState(false);
  const [status, setStatus] = useState<FeedbackStatus>('idle');
  const [attachments, setAttachments] = useState<FeedbackMediaItem[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const attachmentsRef = useRef<readonly FeedbackMediaItem[]>(attachments);
  const submittingRef = useRef(false);
  const selectingRef = useRef(false);
  const nextAttachmentKey = useRef(0);
  attachmentsRef.current = attachments;
  const dirty = kind !== 'POSITIVE' || body.length > 0 || attachments.length > 0;
  const latestStateRef = useRef<FeedbackFormState>({ dirty, submitting });
  latestStateRef.current = { dirty, submitting };
  const parsedBody = feedbackBodySchema.safeParse(body);
  const bodyError = parsedBody.success ? null : parsedBody.error.issues[0]?.message;
  const showBodyError = bodyTouched || status === 'error';
  const canSubmit = !submitting && !selecting && !bodyError;
  const actionLabel = status === 'error' ? '다시 시도' : '보내기';
  const reportState = (state: FeedbackFormState) => {
    latestStateRef.current = state;
    onStateChange?.(state);
  };
  const selectKind = (value: FeedbackKind) => {
    reportState({
      dirty: value !== 'POSITIVE' || body.length > 0 || attachments.length > 0,
      submitting,
    });
    setKind(value);
    setStatus('idle');
  };

  useEffect(() => {
    onStateChange?.(latestStateRef.current);
  }, [dirty, onStateChange, submitting]);

  const completeSubmission = () => {
    submittingRef.current = false;
    setSubmitting(false);
    reportState({ dirty: false, submitting: false });
    setKind('POSITIVE');
    setBody('');
    for (const item of attachmentsRef.current) {
      if (Platform.OS === 'web') {
        releaseImagePreview(item.asset.uri);
      }
    }
    setAttachments([]);
    setAttachmentError(null);
    setBodyTouched(false);
    setStatus('success');
  };

  const failSubmission = () => {
    submittingRef.current = false;
    setSubmitting(false);
    reportState({ dirty, submitting: false });
    setStatus('error');
  };

  const selectMedia = async () => {
    const available = feedbackAttachmentLimit - attachmentsRef.current.length;
    if (available <= 0 || submitting || selectingRef.current) {
      return;
    }
    selectingRef.current = true;
    setSelecting(true);
    setAttachmentError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: true,
        mediaTypes: ['images'],
        orderedSelection: true,
        selectionLimit: available,
      });
      if (result.canceled) {
        return;
      }
      const discardedUris: string[] = [];
      const withinSize = result.assets.filter((asset) => {
        const size = asset.file?.size ?? asset.fileSize;
        const isWithinSize = size === undefined || size <= feedbackAttachmentsMaxBytes;
        if (!isWithinSize) {
          discardedUris.push(asset.uri);
        }
        return isWithinSize;
      });
      if (withinSize.length !== result.assets.length) {
        setAttachmentError('이미지 용량이 너무 커서 첨부할 수 없어요.');
      }
      const next = withinSize.slice(0, available).map((asset) => ({
        asset,
        altText: '',
        key: `feedback-media-${++nextAttachmentKey.current}`,
        state: 'selected' as const,
      }));
      if (web) {
        for (const uri of [
          ...discardedUris,
          ...withinSize.slice(available).map((asset) => asset.uri),
        ]) {
          releaseImagePreview(uri);
        }
      }
      setAttachments((current) => [...current, ...next].slice(0, feedbackAttachmentLimit));
      setStatus('idle');
    } catch {
      setAttachmentError('이미지를 선택하지 못했습니다.');
    } finally {
      selectingRef.current = false;
      setSelecting(false);
    }
  };

  const removeAttachment = (key: string) => {
    const removed = attachmentsRef.current.find((item) => item.key === key);
    if (removed && Platform.OS === 'web') {
      releaseImagePreview(removed.asset.uri);
    }
    setAttachments((current) => current.filter((item) => item.key !== key));
    setAttachmentError(null);
  };

  useEffect(() => {
    return () => {
      for (const item of attachmentsRef.current) {
        if (Platform.OS === 'web') {
          releaseImagePreview(item.asset.uri);
        }
      }
    };
  }, []);

  const submit = () => {
    if (!canSubmit || !parsedBody.success || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    reportState({ dirty, submitting: true });
    setStatus('idle');
    setAttachmentError(null);
    const requestGeneration = environmentGenerationRef?.current;
    void prepareFeedbackAttachments(attachments).then(
      async (prepared) => {
        try {
          const kindLabel = feedbackOptions.find((option) => option.value === kind)?.label ?? kind;
          await captureFeedback(`[${kindLabel}]\n\n${parsedBody.data}`, kind, prepared);
        } catch {
          failSubmission();
          return;
        }
        if (environmentGenerationRef?.current === requestGeneration) {
          trackAnalytics('feedback_submitted', {});
        }
        completeSubmission();
      },
      (error: unknown) => {
        failSubmission();
        setAttachmentError(
          error instanceof Error ? error.message : '이미지 파일을 읽을 수 없어요.',
        );
      },
    );
  };

  return (
    <Surface
      border={web ? undefined : 'default'}
      padding={web ? undefined : 24}
      radius={web ? undefined : 12}
      style={[styles.root, web ? null : styles.nativeRoot]}
      tone={web ? undefined : 'surface'}
    >
      <View style={styles.header}>
        <Text tone="secondary">KOSMO를 더 좋게 만들 수 있도록 의견을 들려주세요.</Text>
      </View>

      <RadioGroup
        accessibilityLabel="피드백 종류"
        disabled={submitting}
        onChange={selectKind}
        style={web ? styles.webOptions : styles.nativeOptions}
        value={kind}
      >
        {feedbackOptions.map((option) => {
          return <RadioOption key={option.value} option={option} />;
        })}
      </RadioGroup>

      <TextArea
        accessibilityLabel="피드백 내용"
        aria-invalid={Boolean(bodyError && showBodyError)}
        editable={!submitting}
        error={showBodyError ? (bodyError ?? undefined) : undefined}
        label="피드백 내용"
        onChangeText={(value) => {
          reportState({
            dirty: kind !== 'POSITIVE' || value.length > 0 || attachments.length > 0,
            submitting,
          });
          setBody(value);
          setBodyTouched(true);
          setStatus('idle');
        }}
        placeholder="어떤 점이 좋았거나 불편했는지 알려주세요."
        value={body}
      />

      <View style={styles.attachmentHeader}>
        <Text tone="secondary" variant="copyM">
          이미지로 상황을 더 알려주세요 (선택)
        </Text>
        <ComposerTool
          accessibilityLabel="이미지 추가"
          disabled={submitting || selecting || attachments.length >= feedbackAttachmentLimit}
          onPress={() => void selectMedia()}
        >
          <Icon icon={ImagePlusIcon} size={20} />
        </ComposerTool>
      </View>
      <PostComposerMediaItemsTarget
        compact
        disabled={submitting || selecting}
        media={attachments}
        onRemove={removeAttachment}
        sensitiveMedia={false}
      />
      {attachmentError ? (
        <Text accessibilityRole="alert" tone="danger" variant="copyM">
          {attachmentError}
        </Text>
      ) : null}

      {status === 'success' ? (
        <Text accessibilityLiveRegion="polite" variant="copyM">
          피드백을 전달했습니다. 감사합니다!
        </Text>
      ) : null}
      {status === 'error' ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          tone="danger"
          variant="copyM"
        >
          피드백을 전달하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해주세요.
        </Text>
      ) : null}

      <View style={web ? styles.webActions : styles.nativeActions}>
        <Button
          accessibilityLabel={status === 'error' ? '피드백 다시 시도' : '피드백 보내기'}
          accessibilityState={{ busy: submitting, disabled: !canSubmit }}
          aria-busy={submitting}
          disabled={!canSubmit}
          loading={submitting}
          onPress={submit}
          style={[styles.submitButton, web ? styles.webSubmitButton : null]}
        >
          {actionLabel}
        </Button>
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  root: {
    ...layoutRecipes.formStack,
    width: '100%',
  },
  nativeRoot: { maxWidth: 680 },
  header: { gap: spacing.xs },
  attachmentHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  webOptions: { gap: 0 },
  nativeOptions: { gap: spacing.sm },
  submitButton: { minHeight: 48 },
  webSubmitButton: { width: '100%' },
  webActions: { width: '100%' },
  nativeActions: { alignItems: 'flex-start' },
});
