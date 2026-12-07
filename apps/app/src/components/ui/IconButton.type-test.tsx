import { IconButton } from './IconButton';

export function StaticStyleSetsLayoutSize() {
  return (
    <IconButton accessibilityLabel="미디어 추가" size={40} style={{ height: 40, width: 40 }}>
      +
    </IconButton>
  );
}

export function EveryToneAndFocusRingIsAccepted() {
  return (
    <>
      <IconButton accessibilityLabel="닫기">×</IconButton>
      <IconButton accessibilityLabel="닫기" tone="scrim">
        ×
      </IconButton>
      <IconButton accessibilityLabel="닫기" tone="inverse" focusRing="none">
        ×
      </IconButton>
      <IconButton accessibilityLabel="닫기" tone="overlay" focusRing="browser">
        ×
      </IconButton>
      <IconButton accessibilityLabel="닫기" focusRing="outset" size={48} touchTarget="platform">
        ×
      </IconButton>
    </>
  );
}

export function BackgroundAndBorderTakeSurfaceValues() {
  return (
    <>
      <IconButton accessibilityLabel="닫기" background="surface" border="subtle">
        ×
      </IconButton>
      <IconButton accessibilityLabel="닫기" background="primary" border="primary">
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Background is limited to Surface tones.
        background="outlined"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Border is limited to Surface borders.
        border="thick"
      >
        ×
      </IconButton>
    </>
  );
}

export function SizeAndTargetAcceptOnlyTheDefinedValues() {
  return (
    <>
      <IconButton accessibilityLabel="닫기" size={32} touchTarget={48}>
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Visual size is limited to the defined set.
        size={30}
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Target size is limited to the defined set.
        touchTarget={56}
      >
        ×
      </IconButton>
    </>
  );
}

export function ShapeIsNotAProp() {
  return (
    <IconButton
      accessibilityLabel="닫기"
      // @ts-expect-error IconButton is always a circle; use Button for rounded squares.
      shape={12}
    >
      ×
    </IconButton>
  );
}

export function ToneAndFocusRingRejectUnknownValues() {
  return (
    <>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Only default, scrim, inverse, and overlay tones exist.
        tone="primary"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error The outlined tone was replaced by background and border.
        tone="outlined"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error The inset ring was replaced by outset.
        focusRing="inset"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error The strongInset ring was removed.
        focusRing="strongInset"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error Focus ring is limited to the defined positions.
        focusRing="outside"
      >
        ×
      </IconButton>
    </>
  );
}

export function FunctionStyleIsRejected() {
  return (
    <IconButton
      accessibilityLabel="닫기"
      // @ts-expect-error Style is a static object; state styling is not accepted.
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      ×
    </IconButton>
  );
}

export function VisualKeysAreRejectedInStyle() {
  return (
    <IconButton
      accessibilityLabel="닫기"
      // @ts-expect-error Visual keys such as backgroundColor belong to tone, background, and border.
      style={{ backgroundColor: 'red' }}
    >
      ×
    </IconButton>
  );
}

export function RetiredVisualPropsAreRejected() {
  return (
    <>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error visualStyle was removed; tone, background, and border own the visual.
        visualStyle={{ borderWidth: 1 }}
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error feedbackRadius was removed; IconButton is always a circle.
        feedbackRadius={12}
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error feedbackTone was removed; tone owns the feedback color.
        feedbackTone="inverse"
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error selected was removed; selection is not an icon button state.
        selected
      >
        ×
      </IconButton>
    </>
  );
}

export function OldSizeKeysAreRejected() {
  return (
    <>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error targetSize was replaced by touchTarget.
        targetSize={40}
      >
        ×
      </IconButton>
      <IconButton
        accessibilityLabel="닫기"
        // @ts-expect-error visualSize was replaced by size.
        visualSize={32}
      >
        ×
      </IconButton>
    </>
  );
}

export function AccessibilityLabelIsRequired() {
  return (
    // @ts-expect-error An accessible name is required.
    <IconButton>×</IconButton>
  );
}
