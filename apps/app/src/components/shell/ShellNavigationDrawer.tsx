import { useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { DrawerLayout } from '@/components/ui/DrawerLayout';
import { ModalSheetHost } from '@/components/ui/ModalSheetHost';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Surface } from '@/components/ui/Surface';
import { useSafeAreaPadding } from '@/components/ui/useSafeAreaPadding';
import { SidebarNavigation } from './SidebarNavigation';
import type { ReactNode } from 'react';
import type { SidebarNavigation_query$key } from './__generated__/SidebarNavigation_query.graphql';

const MOBILE_DRAWER_MAX_WIDTH_RATIO = 0.85;
const MOBILE_DRAWER_WIDTH = 320;

type SharedProps = {
  drawerOpen: boolean;
  onFeedbackOpen: () => void;
  onClose: () => void;
  onSwitcherOpenChange: (open: boolean) => void;
  query: SidebarNavigation_query$key | null;
  switcherOpen: boolean;
};

type WebProps = SharedProps & {
  guestPublicContent?: boolean;
  onHomeReselect?: () => void;
};

type NativeProps = SharedProps & {
  children: ReactNode;
  onOpen: () => void;
  swipeEnabled: boolean;
};

export function WebNavigationDrawer({
  drawerOpen,
  guestPublicContent = false,
  onFeedbackOpen,
  onClose,
  onHomeReselect,
  onSwitcherOpenChange,
  query,
  switcherOpen,
}: WebProps) {
  const drawerSafeAreaStyle = useSafeAreaPadding();
  // The drawer owns this ref so nested picker dismissal can restore trigger focus.
  const profileTriggerRef = useRef<View>(null);
  const handleRequestClose = () => {
    if (switcherOpen) {
      onSwitcherOpenChange(false);
      profileTriggerRef.current?.focus();
      return;
    }
    onClose();
  };

  return (
    <ModalSheetHost
      accessibilityLabel="메뉴"
      animationType="none"
      interactionDisabled={false}
      navigationBarTranslucent
      onRequestClose={handleRequestClose}
      role="dialog"
      statusBarTranslucent
      transparent
      visible={drawerOpen}
    >
      <Surface style={[styles.drawerBackdrop, drawerSafeAreaStyle]} tone="scrim">
        <Surface
          corners="right"
          elevation="overlay"
          nativeID="mobile-sidebar"
          radius={16}
          style={styles.drawer}
          tone="elevated"
        >
          <SidebarNavigation
            guestPublicContent={guestPublicContent}
            onFeedbackOpen={onFeedbackOpen}
            onHomeReselect={onHomeReselect}
            onNavigate={onClose}
            onSwitcherOpenChange={onSwitcherOpenChange}
            profileTriggerRef={profileTriggerRef}
            query={query}
            surface="drawer"
            switcherOpen={switcherOpen}
          />
        </Surface>
        <PressableSurface
          accessibilityLabel="사이드바 닫기"
          accessibilityRole="button"
          feedback="none"
          onPress={onClose}
          style={styles.drawerClose}
        />
      </Surface>
    </ModalSheetHost>
  );
}

export function NativeNavigationDrawer({
  children,
  drawerOpen,
  onFeedbackOpen,
  onClose,
  onOpen,
  onSwitcherOpenChange,
  query,
  switcherOpen,
  swipeEnabled,
}: NativeProps) {
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(MOBILE_DRAWER_WIDTH, width * MOBILE_DRAWER_MAX_WIDTH_RATIO);
  const drawerSafeAreaStyle = useSafeAreaPadding();

  return (
    <DrawerLayout
      drawerPosition="left"
      drawerType="front"
      onClose={onClose}
      drawerWidth={drawerWidth}
      onOpen={onOpen}
      open={drawerOpen}
      overlayAccessibilityLabel="사이드바 닫기"
      swipeEnabled={swipeEnabled}
      renderDrawerContent={() => (
        <View
          accessibilityViewIsModal
          nativeID="mobile-sidebar"
          style={[styles.drawerContent, drawerSafeAreaStyle]}
        >
          <SidebarNavigation
            onFeedbackOpen={onFeedbackOpen}
            onNavigate={onClose}
            onSwitcherOpenChange={onSwitcherOpenChange}
            query={query}
            surface="drawer"
            switcherOpen={switcherOpen}
          />
        </View>
      )}
    >
      {children}
    </DrawerLayout>
  );
}

const styles = StyleSheet.create({
  drawerBackdrop: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 0,
  },
  drawer: {
    height: '100%',
    maxWidth: `${MOBILE_DRAWER_MAX_WIDTH_RATIO * 100}%`,
    minHeight: 0,
    overflow: 'hidden',
    width: MOBILE_DRAWER_WIDTH,
  },
  drawerContent: { flex: 1, minHeight: 0 },
  drawerClose: { flex: 1 },
});
