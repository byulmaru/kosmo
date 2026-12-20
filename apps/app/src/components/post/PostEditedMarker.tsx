import { Text } from '@/components/ui/Text';

export function PostEditedMarker() {
  return (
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
