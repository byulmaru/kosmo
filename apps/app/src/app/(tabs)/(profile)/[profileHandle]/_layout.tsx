import { Slot, Stack, useCurrentRouteInfo, usePathname } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { getProfileConnectionKind } from '@/components/profile/route';
import { MobileWebRouteMenu } from '@/components/shell/MobileWebRouteMenu';

export default function ProfileLayout() {
  const routeInfo = useCurrentRouteInfo();
  const profilePathname = routeInfo?.pathname ?? '';
  const globalPathname = usePathname();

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
