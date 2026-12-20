import { Link, usePathname, useRouter } from 'expo-router';
import { cloneElement } from 'react';
import { Platform } from 'react-native';
import { useNavigationGuard } from './NavigationGuardContext';
import { usePrimaryNavigationScroll } from './PrimaryNavigationScrollContext';
import type { Href, LinkProps } from 'expo-router';
import type { ReactElement, Ref } from 'react';
import type { PressableProps, View } from 'react-native';

type ChildProps = {
  ref?: Ref<View>;
  onPress?: NonNullable<LinkProps['onPress']>;
  onClick?: NonNullable<LinkProps['onPress']>;
  style?: PressableProps['style'];
};

type Props = Omit<LinkProps, 'asChild' | 'children' | 'href' | 'onPress'> & {
  children: ReactElement<ChildProps>;
  href: Href;
  current?: boolean;
  navigationMode?: 'push' | 'switch';
  onCurrentNavigate?: () => void;
  onExternalNavigate?: () => void;
  onNavigate?: () => void;
  primary?: boolean;
  resetScroll?: boolean;
};

type NavigationMode = 'navigate' | 'push' | 'replace';

const nativeSingular = (name: string, params: object) => `${name}:${JSON.stringify(params)}`;

export function NavigationLink({
  children,
  current = false,
  href,
  navigationMode: requestedNavigationMode = 'push',
  onCurrentNavigate,
  onExternalNavigate,
  onNavigate,
  primary = false,
  resetScroll = primary,
  ...props
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const navigationMode = getNavigationMode(requestedNavigationMode, props);
  const pushOptions =
    Platform.OS !== 'web' && navigationMode === 'push'
      ? { dangerouslySingular: nativeSingular }
      : undefined;
  const { request } = useNavigationGuard();
  const { record } = usePrimaryNavigationScroll();
  const recordScrollNavigation = () => {
    if (!resetScroll) {
      return;
    }

    const targetPathname = getHrefPathname(href);
    if (targetPathname && targetPathname !== pathname) {
      record(targetPathname);
    }
  };
  const handlePress: NonNullable<LinkProps['onPress']> = (event) => {
    children.props.onPress?.(event);
    if (!shouldHandleNavigation(event)) {
      if (!event.defaultPrevented) {
        onExternalNavigate?.();
      }
      return;
    }
    const targetPathname = getHrefPathname(href);
    if (onCurrentNavigate && (current || targetPathname === pathname)) {
      event.preventDefault();
      onNavigate?.();
      onCurrentNavigate();
      return;
    }
    const navigate = () => {
      recordScrollNavigation();
      onNavigate?.();
      if (navigationMode === 'push') {
        router.push(href, pushOptions);
      } else if (navigationMode === 'replace') {
        router.replace(href);
      } else {
        router.navigate(href);
      }
    };
    if (request(navigate)) {
      event.preventDefault();
      return;
    }
    onNavigate?.();
    recordScrollNavigation();
  };

  return (
    <Link
      {...props}
      {...(navigationMode === 'push'
        ? { push: true }
        : navigationMode === 'replace'
          ? { replace: true }
          : {})}
      {...pushOptions}
      asChild
      href={href}
      onPress={handlePress}
    >
      <NavigationLinkChild ref={children.props.ref} element={children} />
    </Link>
  );
}

// Expo Router's Slot merges styles as objects, which discards Pressable callbacks.
// Keep the child's style behind the Slot boundary so pressed styles still execute.
function NavigationLinkChild({
  element,
  onClick,
  onPress,
  style,
  ...props
}: Omit<ChildProps, 'style'> & {
  element: ReactElement<ChildProps>;
  style?: Exclude<PressableProps['style'], (...args: never[]) => unknown>;
}) {
  const childStyle = element.props.style;
  return cloneElement(element, {
    ...props,
    // Expo Router injects onClick on Web. Route it through onPress so Text and
    // Pressable both run the child's handler and navigation guard before Link.
    onPress: onClick ?? onPress,
    style:
      typeof childStyle === 'function'
        ? (state) => [style, childStyle(state)]
        : [style, childStyle],
  });
}

function getNavigationMode(
  requestedNavigationMode: NonNullable<Props['navigationMode']>,
  props: Pick<Props, 'push' | 'replace'>,
): NavigationMode {
  if (Platform.OS === 'web') {
    if (props.replace) {
      return 'replace';
    }
    return props.push ? 'push' : 'navigate';
  }

  if (props.replace) {
    return 'replace';
  }
  if (props.push) {
    return 'push';
  }

  return requestedNavigationMode === 'switch' ? 'replace' : 'push';
}

function getHrefPathname(href: Href): string | null {
  if (typeof href === 'string') {
    return normalizePathname(href.split(/[?#]/, 1)[0] || '/');
  }

  return typeof href.pathname === 'string' ? normalizePathname(href.pathname) : null;
}

function normalizePathname(pathname: string) {
  return pathname.replace(/\/+$/, '') || '/';
}

function shouldHandleNavigation(event: Parameters<NonNullable<LinkProps['onPress']>>[0]) {
  if (Platform.OS !== 'web') {
    return !event.defaultPrevented;
  }

  const webEvent = event as typeof event & {
    altKey?: boolean;
    button?: number;
    ctrlKey?: boolean;
    currentTarget?: { target?: string | null };
    metaKey?: boolean;
    shiftKey?: boolean;
  };
  return (
    !webEvent.defaultPrevented &&
    !webEvent.metaKey &&
    !webEvent.altKey &&
    !webEvent.ctrlKey &&
    !webEvent.shiftKey &&
    (webEvent.button == null || webEvent.button === 0) &&
    [undefined, null, '', 'self'].includes(webEvent.currentTarget?.target)
  );
}
