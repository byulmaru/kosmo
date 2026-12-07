import { useNavigation } from 'expo-router';
import { useLayoutEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Surface } from '@/components/ui/Surface';
import { PageHeaderView } from './PageHeaderView';
import { NavigationDrawerTrigger } from './shell/NavigationDrawerTrigger';
import type { PageHeaderProps } from './PageHeaderView';

export function PageHeader(props: PageHeaderProps) {
  const navigation = useNavigation();
  const headerProps =
    'children' in props || props.leading
      ? props
      : { ...props, leading: <NavigationDrawerTrigger /> };

  useLayoutEffect(() => {
    navigation.setOptions({
      header: () => <NativePageHeader {...headerProps} />,
      headerShown: true,
    });
  }, [headerProps, navigation]);

  useLayoutEffect(
    () => () => navigation.setOptions({ header: undefined, headerShown: false }),
    [navigation],
  );

  return null;
}

function NativePageHeader(props: PageHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <Surface style={{ paddingTop: insets.top }} tone="canvas">
      <PageHeaderView {...props} />
    </Surface>
  );
}
