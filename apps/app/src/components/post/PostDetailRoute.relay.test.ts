import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  createOperationDescriptor,
  createReaderSelector,
  Environment,
  Network,
  RecordSource,
  Store,
} from 'relay-runtime';
import { post } from '@/stories/fixtures';
import ConversationQuery from '../../app/(tabs)/(post)/[profileHandle]/__generated__/PostDetailConversationQuery.graphql';
import DetailQuery from '../../app/(tabs)/(post)/[profileHandle]/__generated__/PostDetailQuery.graphql';
import ConversationFragment from './__generated__/PostDetailConversation_post.graphql';
import ViewerQuery from './__generated__/PostMediaViewerThreadQuery.graphql';
import type { PostDetailConversation_post$data } from './__generated__/PostDetailConversation_post.graphql';

it('본문만 캐시된 상세에 대화가 도착하고 뷰어에서 작성한 답글도 같은 목록에 반영된다', () => {
  const environment = new Environment({
    network: Network.create(() => {
      throw new Error('Unexpected network request');
    }),
    store: new Store(new RecordSource()),
  });
  const current = { ...post({ id: 'current' }), viewerReactions: [], url: null };
  const variables = { postId: current.id };
  const detail = createOperationDescriptor(DetailQuery, variables);
  const conversation = createOperationDescriptor(ConversationQuery, variables);
  environment.commitPayload(detail, { currentSession: null, node: current });
  assert.equal(environment.check(detail).status, 'available');
  assert.equal(environment.check(conversation).status, 'missing');

  const payload = (ids: string[]) => ({
    node: {
      ...current,
      replyAncestors: [],
      replyDescendants: {
        edges: ids.map((id) => ({
          cursor: id,
          node: { ...post({ id }), viewerReactions: [], url: null },
        })),
        pageInfo: { endCursor: ids.at(-1), hasNextPage: false },
      },
    },
  });
  environment.commitPayload(conversation, payload(['first']));
  const selector = createReaderSelector(
    ConversationFragment,
    current.id,
    { count: 20, cursor: null },
    conversation.request,
  );
  const replies = (data: unknown) =>
    (data as PostDetailConversation_post$data).replyDescendants.edges.map((edge) => edge.node.id);
  const snapshot = environment.lookup(selector);
  let ids = replies(snapshot.data);
  assert.deepEqual(ids, ['first']);
  const subscription = environment.subscribe(snapshot, (next) => {
    ids = replies(next.data);
  });
  const viewer = createOperationDescriptor(ViewerQuery, { mediaOwnerPostId: current.id });
  environment.commitPayload(viewer, { currentSession: null, ...payload(['first', 'new']) });
  subscription.dispose();
  assert.deepEqual(ids, ['first', 'new']);
  assert.equal(environment.check(detail).status, 'available');
});
