import { Slot, Stack, useCurrentRouteInfo, usePathname } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { getProfileConnectionKind } from '@/components/profile/route';
import { MobileWebRouteMenu } from '@/components/shell/MobileWebRouteMenu';

// The navigator stays mounted for every profile state; each leaf screen owns its query and frame.
export default function ProfileLayout() {
  // Keep a stacked profile bound to its own route when another screen becomes active.
  const routeInfo = useCurrentRouteInfo();
  const profilePathname = routeInfo?.pathname ?? '';
  const globalPathname = usePathname();
  // Native layout route info names the parent; resolve only its connection child globally.
  const pathname =
    globalPathname.startsWith(`${profilePathname}/`) && getProfileConnectionKind(globalPathname)
      ? globalPathname
      : profilePathname;
  const connectionKind = getProfileConnectionKind(pathname);
  const pathSegments = pathname.split('/').filter(Boolean);
  const isProfileHome =
    pathSegments.length === 1 &&
    (pathSegments[0]?.length ?? 0) > 1 &&
    pathSegments[0]?.startsWith('@');

  return (
    <>
      {!isProfileHome && !connectionKind ? <MobileWebRouteMenu /> : null}
      {Platform.OS === 'web' ? (
        <Slot />
      ) : (
        <View style={styles.nativeRoute}>
          <Stack screenOptions={{ headerShown: false }} />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  nativeRoute: { flex: 1, minWidth: 0 },
});
