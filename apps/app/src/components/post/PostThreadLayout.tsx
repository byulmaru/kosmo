import { StyleSheet, View } from 'react-native';
import { Separator } from '@/components/ui/Separator';
import { spacing } from '@/theme/tokens';
import { postListMetrics } from './postListMetrics';
import { PostThreadConnector } from './PostThreadConnector';
import type React from 'react';
import type { RefObject } from 'react';
import type { LayoutChangeEvent, View as NativeView } from 'react-native';
import type { PostListPresentation } from './postListMetrics';

export type PostThreadRole = 'ancestor' | 'current' | 'descendant';

export type PostThreadItem<TPost> = Readonly<{
  connectedToPrevious: boolean;
  id: string;
  post: TPost;
}>;

export type PostThreadRenderArgs<TPost> = Readonly<{
  item: PostThreadItem<TPost>;
  role: PostThreadRole;
}>;

export type PostThreadLayoutProps<TPost> = Readonly<{
  ancestors: ReadonlyArray<PostThreadItem<TPost>>;
  current: PostThreadItem<TPost>;
  currentRef?: RefObject<NativeView | null>;
  currentSectionMinHeight?: number;
  descendants: ReadonlyArray<PostThreadItem<TPost>>;
  onCurrentLayout?: (event: LayoutChangeEvent) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  presentation: PostListPresentation;
  renderPost: (args: PostThreadRenderArgs<TPost>) => React.ReactNode;
}>;

export function PostThreadLayout<TPost>({
  ancestors,
  current,
  currentRef,
  currentSectionMinHeight,
  descendants,
  onCurrentLayout,
  onLayout,
  presentation,
  renderPost,
}: PostThreadLayoutProps<TPost>): React.ReactElement {
  return (
    <PostThreadFrame
      currentId={current.id}
      currentRef={currentRef}
      currentSectionMinHeight={currentSectionMinHeight}
      onCurrentLayout={onCurrentLayout}
      onLayout={onLayout}
      presentation={presentation}
      ancestors={
        <PostThreadRows
          items={ancestors}
          role="ancestor"
          presentation={presentation}
          currentId={current.connectedToPrevious ? current.id : undefined}
          renderPost={renderPost}
        />
      }
      descendants={
        <PostThreadRows
          items={descendants}
          role="descendant"
          presentation={presentation}
          renderPost={renderPost}
        />
      }
    >
      {renderPost({ item: current, role: 'current' })}
    </PostThreadFrame>
  );
}

export function PostThreadFrame({
  ancestors,
  children,
  currentId,
  currentRef,
  currentSectionMinHeight,
  descendants,
  onCurrentLayout,
  onSectionLayout,
  onLayout,
  presentation,
}: Pick<
  PostThreadLayoutProps<unknown>,
  'currentRef' | 'currentSectionMinHeight' | 'onCurrentLayout' | 'onLayout' | 'presentation'
> & {
  onSectionLayout?: (event: LayoutChangeEvent) => void;
  ancestors: React.ReactNode;
  children: React.ReactNode;
  currentId: string;
  descendants: React.ReactNode;
}) {
  return (
    <View accessibilityLabel="Reply thread" onLayout={onLayout} testID="post-thread">
      {ancestors}
      <View onLayout={onSectionLayout} style={{ minHeight: currentSectionMinHeight }}>
        <View
          aria-current
          onLayout={onCurrentLayout}
          ref={currentRef}
          role="article"
          style={styles.row}
          testID={`post-thread-current-${currentId}`}
        >
          <View
            style={[styles.currentContent, { paddingLeft: postListMetrics[presentation].inset }]}
          >
            {children}
          </View>
        </View>
        {descendants}
      </View>
    </View>
  );
}

export function PostThreadRows<TPost>({
  currentId,
  items,
  presentation,
  renderPost,
  role,
}: Pick<PostThreadLayoutProps<TPost>, 'presentation' | 'renderPost'> & {
  currentId?: string;
  items: ReadonlyArray<PostThreadItem<TPost>>;
  role: 'ancestor' | 'descendant';
}) {
  const left = postListMetrics[presentation].connectorLeft;
  return items.map((item, index) => {
    const previous = items[index - 1];
    const next = items[index + 1];
    const nextId = next ? (next.connectedToPrevious ? next.id : undefined) : currentId;
    return (
      <View key={item.id} style={styles.row} testID={`post-thread-item-${item.id}`}>
        {role === 'ancestor' && item.connectedToPrevious && previous ? (
          <PostThreadConnector
            style={[styles.listConnectorBefore, { left }]}
            testID={`post-thread-connector-${previous.id}-${item.id}-before`}
          />
        ) : null}
        {role === 'ancestor' && nextId ? (
          <PostThreadConnector
            style={[styles.listConnectorAfter, { left }]}
            testID={`post-thread-connector-${item.id}-${nextId}-after`}
          />
        ) : null}
        {renderPost({ item, role })}
        {next || role === 'ancestor' ? (
          <View style={styles.divider} testID={`post-thread-divider-${item.id}`}>
            <Separator />
          </View>
        ) : null}
        {!next && currentId ? (
          <PostThreadConnector
            style={[styles.currentConnectorBefore, { left }]}
            testID={`post-thread-connector-${item.id}-${currentId}-before`}
          />
        ) : null}
      </View>
    );
  });
}

const styles = StyleSheet.create({
  row: { position: 'relative' },
  currentContent: {
    paddingBottom: spacing.xs,
    paddingRight: spacing.md,
    paddingTop: spacing.lg,
  },
  divider: {
    marginLeft: spacing.xxl * 2,
    marginRight: spacing.sm,
  },
  listConnectorBefore: { height: spacing.sm - spacing.xs, top: 0 },
  listConnectorAfter: {
    bottom: 0,
    top: spacing.sm + spacing.xxxl + spacing.xs,
  },
  currentConnectorBefore: {
    height: spacing.lg - spacing.xs,
    bottom: spacing.xs - spacing.lg,
  },
});
