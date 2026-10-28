import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ComponentType, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { InfiniteListProps } from './InfiniteList';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const windowFixture = {
  addEventListener: () => undefined,
  cancelAnimationFrame: () => undefined,
  innerHeight: 800,
  removeEventListener: () => undefined,
  requestAnimationFrame: () => 1,
  scrollY: 0,
};
const documentFixture = { documentElement: { scrollHeight: 1200 } };
const restoreGlobal = (name: 'window' | 'document', descriptor?: PropertyDescriptor) => {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    delete (globalThis as Record<string, unknown>)[name];
  }
};

type Item = Readonly<{ id: string; label: string }>;
type TestProps = Omit<InfiniteListProps<Item>, 'loadNext'>;

const platform = { OS: 'ios' };
const loadRequests: Array<{
  count: number;
  onComplete: (error: Error | null) => void;
}> = [];
let renderer: ReactTestRenderer | null = null;
let InfiniteList: ComponentType<InfiniteListProps<Item>>;
let PaginationScrollView: ComponentType<{
  children?: ReactNode;
}>;
let latestLoadError = false;
let latestRetry: (() => void) | null = null;

type MockFlatListProps<Item> = {
  data: ReadonlyArray<Item>;
  ListEmptyComponent?: ReactNode;
  ListFooterComponent?: ReactNode;
  ListHeaderComponent?: ReactNode;
  renderItem: (params: { index: number; item: Item }) => ReactNode;
  [key: string]: unknown;
};

function MockFlatList<Item>({
  data,
  ListEmptyComponent,
  ListFooterComponent,
  ListHeaderComponent,
  renderItem,
  ...props
}: MockFlatListProps<Item>) {
  return createElement(
    'FlatList',
    { data, ListEmptyComponent, ListFooterComponent, ListHeaderComponent, renderItem, ...props },
    ListHeaderComponent,
    data.length === 0 ? ListEmptyComponent : data.map((item, index) => renderItem({ item, index })),
    ListFooterComponent,
  );
}

function MockButton({
  accessibilityLabel,
  children,
  ...props
}: {
  accessibilityLabel?: string;
  children?: ReactNode;
  [key: string]: unknown;
}) {
  return createElement(
    'Button',
    {
      ...props,
      accessibilityLabel:
        accessibilityLabel ?? (typeof children === 'string' ? children : undefined),
      accessibilityRole: 'button',
    },
    children,
  );
}

mock.module('react-native', {
  exports: {
    FlatList: MockFlatList,
    Platform: platform,
    ScrollView: 'ScrollView',
    View: 'View',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/components/ui/Button', {
  exports: { Button: MockButton },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('expo-router', {
  exports: {
    useIsFocused: () => true,
  },
} as unknown as Parameters<typeof mock.module>[1]);

before(async () => {
  ({ PaginationScrollView } = await import('./PaginationScrollView'));
  ({ InfiniteList } = await import('./InfiniteList'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  loadRequests.length = 0;
  latestLoadError = false;
  latestRetry = null;
  platform.OS = 'ios';
  restoreGlobal('window', originalWindowDescriptor);
  restoreGlobal('document', originalDocumentDescriptor);
});

const loadNext = (count: number, options: { onComplete: (error: Error | null) => void }) => {
  loadRequests.push({ count, onComplete: options.onComplete });
};

function props(overrides: Partial<TestProps> = {}): InfiniteListProps<Item> {
  return {
    data: [{ id: 'a', label: 'A' }],
    hasNext: true,
    isLoadingNext: false,
    keyExtractor: (item) => item.id,
    pageSize: 20,
    renderItem: ({ item }) => createElement('Row', { id: item.id }, item.label),
    ...overrides,
    loadNext,
  };
}

function flatList() {
  assert.ok(renderer);
  const list = renderer.root.findAll((node) => (node.type as unknown) === 'FlatList')[0];
  assert.ok(list);
  return list;
}

async function update(nextProps: InfiniteListProps<Item>) {
  assert.ok(renderer);
  await act(async () => renderer?.update(createElement(InfiniteList, nextProps)));
}

function loadMoreButton() {
  assert.ok(renderer);
  return renderer.root.findByProps({ accessibilityLabel: '더 보기', accessibilityRole: 'button' });
}

describe('InfiniteList', () => {
  it('native list places the feed header before its rows', async () => {
    const header = createElement('FeedHeader');

    await act(async () => {
      renderer = create(createElement(InfiniteList, props({ header })));
    });

    const content = flatList().findAll(
      (node) => String(node.type) === 'FeedHeader' || String(node.type) === 'Row',
    );
    assert.deepEqual(
      content.map((node) => node.type),
      ['FeedHeader', 'Row'],
    );
  });

  it('web document flow places the feed header before empty and row content', async () => {
    platform.OS = 'web';
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: windowFixture,
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: documentFixture,
    });
    const header = createElement('FeedHeader');
    const empty = createElement('Empty');

    await act(async () => {
      renderer = create(createElement(InfiniteList, props({ data: [], empty, header })));
    });

    const feedContent = renderer?.root.findAll((node) => (node.type as unknown) === 'View')[0];
    const headerChild = feedContent?.children[0];
    const emptyChild = feedContent?.children[1];
    assert.equal(
      typeof headerChild === 'object' && headerChild !== null ? headerChild.type : headerChild,
      'FeedHeader',
    );
    assert.equal(
      typeof emptyChild === 'object' && emptyChild !== null ? emptyChild.type : emptyChild,
      'Empty',
    );
  });

  it('native list shows empty and loading content while pagination continues', async () => {
    const empty = createElement('Empty');
    const footer = createElement('LoadingFooter');

    await act(async () => {
      renderer = create(
        createElement(InfiniteList, {
          ...props({ data: [], empty, footer: null }),
        }),
      );
    });

    let list = flatList();
    assert.equal(list.findAll((node) => String(node.type) === 'Empty').length, 1);
    assert.equal(list.findAll((node) => String(node.type) === 'LoadingFooter').length, 0);

    await act(async () => list.props.onEndReached());
    assert.equal(loadRequests.length, 1);
    assert.equal(loadRequests[0]?.count, 20);

    await update(props({ data: [], empty, footer, isLoadingNext: true }));
    list = flatList();
    assert.equal(list.findAll((node) => String(node.type) === 'LoadingFooter').length, 1);

    await act(async () => loadRequests[0]?.onComplete(null));
    await update(
      props({
        data: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        empty,
        footer: null,
      }),
    );
    list = flatList();
    assert.equal(list.findAll((node) => String(node.type) === 'Empty').length, 0);
    assert.equal(list.findAll((node) => String(node.type) === 'LoadingFooter').length, 0);
    assert.ok(list.findAll((node) => node.children.includes('B')).length > 0);

    await act(async () => list.props.onEndReached());
    assert.equal(loadRequests.length, 2, 'page 완료 뒤 다음 endReached를 처리한다');
  });

  it('native load-more action continues empty and no-growth pages through the guarded loader', async () => {
    const existingFooter = createElement('ExistingFooter');

    await act(async () => {
      renderer = create(
        createElement(
          InfiniteList,
          props({
            data: [],
            empty: createElement('Empty'),
            footer: existingFooter,
            showLoadMoreButton: true,
          }),
        ),
      );
    });

    const initialAction = loadMoreButton();
    assert.ok(renderer?.root.find((node) => (node.type as unknown) === 'ExistingFooter'));
    await act(async () => initialAction.props.onPress());
    await act(async () => initialAction.props.onPress());
    assert.equal(loadRequests.length, 1, 'a pending empty page cannot be requested twice');
    assert.equal(loadRequests[0]?.count, 20);

    await act(async () => loadRequests[0]?.onComplete(null));
    await update(props({ data: [], empty: createElement('Empty'), showLoadMoreButton: true }));
    const nextAction = loadMoreButton();
    const onPressNext = nextAction.props.onPress as () => void;
    await act(async () => onPressNext());
    assert.equal(loadRequests.length, 2, 'the same visible page can continue from the next cursor');

    await update(
      props({
        data: [],
        empty: createElement('Empty'),
        footer: createElement('LoadingFooter'),
        hasNext: true,
        isLoadingNext: true,
        showLoadMoreButton: true,
      }),
    );
    assert.ok(renderer?.root.find((node) => (node.type as unknown) === 'LoadingFooter'));
    await act(async () => onPressNext());
    assert.equal(loadRequests.length, 2, 'a pending Relay page cannot be requested again');

    await act(async () => loadRequests[1]?.onComplete(null));
    await update(
      props({ data: [], empty: createElement('Empty'), hasNext: false, showLoadMoreButton: true }),
    );
    await act(async () => onPressNext());
    assert.equal(loadRequests.length, 2, 'the guarded loader cannot request after the final page');
  });

  it('native endReached는 실패 뒤 자동 재요청하지 않고 onLoadErrorChange retry만 허용한다', async () => {
    const onLoadErrorChange = (loadError: boolean, onRetry: () => void) => {
      latestLoadError = loadError;
      latestRetry = onRetry;
    };

    await act(async () => {
      renderer = create(createElement(InfiniteList, props({ onLoadErrorChange })));
    });
    await act(async () => flatList().props.onEndReached());
    await act(async () => loadRequests[0]?.onComplete(new Error('failed')));

    await update(props({ onLoadErrorChange }));
    const list = flatList();
    assert.equal(latestLoadError, true);
    await act(async () => list.props.onEndReached());
    assert.equal(loadRequests.length, 1);
    assert.ok(latestRetry);
    await act(async () => latestRetry?.());
    assert.equal(loadRequests.length, 2);
  });

  it('native pull-to-refresh invokes the caller action', async () => {
    const onRefresh = mock.fn();

    await act(async () => {
      renderer = create(createElement(InfiniteList, props({ onRefresh, refreshing: true })));
    });

    const list = flatList();
    await act(async () => list.props.onRefresh());
    assert.equal(onRefresh.mock.callCount(), 1);
  });

  it('PaginationScrollView 안에서는 View body가 outer metrics pagination을 등록한다', async () => {
    await act(async () => {
      renderer = create(
        createElement(PaginationScrollView, null, createElement(InfiniteList, props())),
      );
    });

    assert.equal(renderer?.root.findAll((node) => (node.type as unknown) === 'FlatList').length, 0);
    const scrollView = renderer?.root.findAll((node) => (node.type as unknown) === 'ScrollView')[0];
    assert.ok(scrollView);

    await act(async () => {
      scrollView.props.onContentSizeChange(320, 1000);
      scrollView.props.onLayout({ nativeEvent: { layout: { height: 100 } } });
      scrollView.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 920 },
          contentSize: { height: 1000 },
          layoutMeasurement: { height: 100 },
        },
      });
    });

    assert.equal(loadRequests.length, 1);
  });
});
