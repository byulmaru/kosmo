import { useId, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { postVisibilityPresentation } from '@/components/post/postVisibilityPresentation';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import { SelectTrigger } from '@/components/ui/SelectTrigger';
import { Text } from '@/components/ui/Text';
import type { ProfilePostingSettingsValue } from './ProfilePostingSettings';

const options = ['PUBLIC', 'UNLISTED', 'FOLLOWERS'] as const;

function visibilityLabel(value: (typeof options)[number]) {
  return value === 'PUBLIC' ? '전체 공개' : postVisibilityPresentation[value].label;
}

export function ProfileVisibilitySelect({
  disabled = false,
  value,
  onChange,
}: {
  disabled?: boolean;
  value: ProfilePostingSettingsValue['defaultPostVisibility'];
  onChange: (value: ProfilePostingSettingsValue['defaultPostVisibility']) => void;
}) {
  const [open, setOpen] = useState(false);
  const sheetId = useId();
  const triggerRef = useRef<View>(null);
  const summaryRef = useRef<View>(null);
  const valueLabel = visibilityLabel(value);
  return (
    <>
      <View style={styles.trigger}>
        <SelectTrigger
          accessibilityLabel="게시물 기본 공개 범위"
          controlRef={triggerRef}
          popup="dialog"
          {...(open ? { open: true, controls: sheetId } : { open: false, disabled })}
          onPress={() => setOpen(true)}
          value={valueLabel}
        />
      </View>
      <ModalSheet
        title="게시물 기본 공개 범위"
        visible={open}
        nativeID={sheetId}
        dismissDisabled={!open}
        onClose={() => setOpen(false)}
        onShow={() => {
          if (Platform.OS !== 'web' && summaryRef.current) {
            AccessibilityInfo.sendAccessibilityEvent(summaryRef.current, 'focus');
          }
        }}
        onDismiss={() => {
          if (Platform.OS !== 'web' && triggerRef.current) {
            AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, 'focus');
          }
        }}
      >
        <View accessible accessibilityRole="header" ref={summaryRef}>
          <Text tone="secondary" variant="copyM">
            현재: {valueLabel}
          </Text>
        </View>
        <RadioGroup
          accessibilityLabel="게시물 기본 공개 범위"
          disabled={disabled || !open}
          value={value}
          onChange={(nextValue) => {
            if (open) {
              onChange(nextValue);
              setOpen(false);
            }
          }}
        >
          {options.map((option) => (
            <RadioOption
              key={option}
              option={{
                value: option,
                label: visibilityLabel(option),
              }}
            />
          ))}
        </RadioGroup>
      </ModalSheet>
    </>
  );
}

const styles = StyleSheet.create({ trigger: { width: 160 } });
