import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeftIcon, PencilIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { graphql, useLazyLoadQuery } from 'react-relay';
import { PageHeader } from '@/components/PageHeader';
import { PostList } from '@/components/post/PostList';
import { RouteBoundary, useRouteBoundary } from '@/components/RouteBoundary';
import { MobileWebRouteMenu } from '@/components/shell/MobileWebRouteMenu';
import { useShellChrome } from '@/components/shell/ShellChromeContext';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { StateView } from '@/components/ui/StateView';
import { Text } from '@/components/ui/Text';
import { useTranslation } from '@/i18n';
import { withActorRoute } from '@/relay/ActorRouteBoundary';
import { spacing } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { HashtagPostsPageQuery } from './__generated__/HashtagPostsPageQuery.graphql';

const HashtagPostsPageQuery = graphql`
  query HashtagPostsPageQuery($id: ID!) {
    currentSession {
      id
      selectedProfile {
        id
        ...ReplyComposerSurface_profile
      }
    }
    node(id: $id) {
      __typename
      ... on Hashtag {
        id
        name
        ...PostList_hashtag @arguments(count: 20) @alias(as: "postList")
      }
    }
  }
`;

function HashtagPostsScreen() {
  const active = useIsFocused();

  return (
    <>
      <MobileWebRouteMenu />
      <HashtagPostsScreenContent active={active} />
    </>
  );
}

function HashtagPostsScreenContent({ active }: { active: boolean }) {
  const { hashtagId: rawHashtagId } = useLocalSearchParams<{
    hashtagId?: string | string[];
  }>();
  const hashtagId = typeof rawHashtagId === 'string' && rawHashtagId ? rawHashtagId : null;
  const router = useRouter();
  const backButton = (
    <IconButton
      accessibilityLabel="뒤로 가기"
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
      style={styles.back}
      size={44}
    >
      <Icon icon={ArrowLeftIcon} size={20} />
    </IconButton>
  );

  return hashtagId ? (
    <HashtagPostsRoute
      active={active}
      backButton={backButton}
      hashtagId={hashtagId}
      key={hashtagId}
    />
  ) : (
    <HashtagPostsState active={active} backButton={backButton} state="notFound" />
  );
}

function HashtagPostsRoute({
  active,
  backButton,
  hashtagId,
}: {
  active: boolean;
  backButton: ReactNode;
  hashtagId: string;
}) {
  return (
    <RouteBoundary
      error={(retry) => (
        <HashtagPostsState active={active} backButton={backButton} onRetry={retry} state="error" />
      )}
      loading={<HashtagPostsState active={active} backButton={backButton} state="loading" />}
      title="게시글 목록을 불러오지 못했어요"
    >
      <HashtagPostsContent active={active} backButton={backButton} hashtagId={hashtagId} />
    </RouteBoundary>
  );
}

function HashtagPostsContent({
  active,
  backButton,
  hashtagId,
}: {
  active: boolean;
  backButton: ReactNode;
  hashtagId: string;
}) {
  const { fetchKey } = useRouteBoundary();
  const { t } = useTranslation('common');
  const shellChrome = useShellChrome();
  const data = useLazyLoadQuery<HashtagPostsPageQuery>(
    HashtagPostsPageQuery,
    { id: hashtagId },
    { fetchKey, fetchPolicy: 'store-and-network' },
  );
  const hashtag = data.node?.__typename === 'Hashtag' && data.node.postList ? data.node : null;
  const selectedProfile = data.currentSession?.selectedProfile ?? null;
  if (!hashtag) {
    return <HashtagPostsState active={active} backButton={backButton} state="notFound" />;
  }

  const openComposer = shellChrome?.openComposer;
  const identityKey = `hashtag:${hashtag.id}:${selectedProfile?.id ?? 'guest'}`;
  return (
    <>
      <PageHeader
        leading={backButton}
        title={`#${hashtag.name}`}
        titleLines={1}
        trailing={
          selectedProfile && openComposer ? (
            <Button
              accessibilityLabel={t('hashtag.compose.a11yLabel', { tag: `#${hashtag.name}` })}
              onPress={() => openComposer({ hashtag: hashtag.name })}
              size="compact"
              tone="secondary"
            >
              <View style={styles.composeContent}>
                <Icon icon={PencilIcon} size={16} />
                <Text variant="labelM">{t('hashtag.compose.label')}</Text>
              </View>
            </Button>
          ) : undefined
        }
      />
      <PostList
        active={active}
        hashtag={hashtag.postList}
        identityKey={identityKey}
        replyProfile={selectedProfile}
      />
    </>
  );
}

function HashtagPostsState({
  active,
  backButton,
  onRetry,
  state,
}: {
  active: boolean;
  backButton: ReactNode;
  onRetry?: () => void;
  state: 'error' | 'loading' | 'notFound';
}) {
  return (
    <>
      <PageHeader leading={backButton} title="게시글" />
      {state === 'loading' ? (
        <PostList active={active} loading />
      ) : state === 'error' ? (
        <PostList active={active} error onRetry={onRetry} />
      ) : (
        <StateView title="해시태그를 찾을 수 없어요" />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  back: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    marginLeft: -spacing.sm,
    width: 44,
  },
  composeContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
  },
});

export default withActorRoute(HashtagPostsScreen);
