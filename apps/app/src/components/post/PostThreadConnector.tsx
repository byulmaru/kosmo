import { StyleSheet, View } from 'react-native';
import { Separator } from '@/components/ui/Separator';
import type { StyleProp } from 'react-native';
import type { LayoutStyle } from '@/theme/layoutStyle';

type PostThreadConnectorProps = {
  style?: StyleProp<LayoutStyle>;
  testID: string;
};

// Separator는 testID를 받지 않으므로 호출부와 테스트가 찾는 위치와 testID는 감싸는 View가 맡는다.
export function PostThreadConnector({ style, testID }: PostThreadConnectorProps) {
  return (
    <View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.connector, style]}
      testID={testID}
    >
      <Separator orientation="vertical" tone="default" style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  connector: { pointerEvents: 'none', position: 'absolute', width: 2, zIndex: 1 },
  line: { flex: 1, width: 2 },
});
