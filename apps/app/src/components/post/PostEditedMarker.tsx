import { Text } from '@/components/ui/Text';

export function PostEditedMarker() {
  return (
    // TimestampText가 아직 RN Text라 중첩 상속이 없다. 크기와 색을 타임스탬프(copyM, secondary)에
    // 맞춰 명시해 두면 TimestampText가 ui Text로 바뀌어도 같은 값이라 그대로 맞는다.
    <Text
      aria-hidden
      importantForAccessibility="no"
      testID="post-edited-marker"
      tone="secondary"
      variant="copyM"
    >
      {' *'}
    </Text>
  );
}

export function withPostEditedLabel(label: string): string {
  return `${label}, 수정됨`;
}
