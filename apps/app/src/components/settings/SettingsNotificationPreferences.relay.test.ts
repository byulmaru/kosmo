import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement, Suspense } from 'react';
import * as ReactRelay from 'react-relay';
import { act, create } from 'react-test-renderer';
import { Environment, Network, Observable, RecordSource, Store } from 'relay-runtime';
import type { ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { GraphQLResponse } from 'relay-runtime';
import type { SettingsNotificationPreferences as SettingsNotificationPreferencesExport } from './SettingsNotificationPreferences';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Request = {
  name: string;
  variables: Record<string, unknown>;
  sink: { next(response: GraphQLResponse): void; error(error: Error): void; complete(): void };
};

const require = createRequire(import.meta.url);
const profileId = 'profile:selected';
const kinds = [
  'FOLLOW',
  'FOLLOW_REQUEST',
  'MENTION',
  'POST_EDITED',
  'QUOTE',
  'REACTION',
  'REPLY',
  'REPOST',
];
let requests: Request[] = [];
let toasts: string[] = [];
let renderer: ReactTestRenderer | null = null;
let SettingsNotificationPreferences: typeof SettingsNotificationPreferencesExport;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const icons = Object.fromEntries(
  [
    'AtSign',
    'Megaphone',
    'MessageCircle',
    'Pencil',
    'Quote',
    'Repeat2',
    'Smile',
    'UserRoundPlus',
  ].map((name) => [name, name]),
);

mockModule('lucide-react-native', icons);
mockModule(require.resolve('lucide-react-native'), icons);
mockModule('react-relay', {
  ...ReactRelay,
  graphql: (parts: TemplateStringsArray) => {
    const name = parts.join('').match(/(?:query|fragment|mutation) (\w+)/)?.[1];
    assert.ok(name);
    return require(`./__generated__/${name}.graphql.ts`).default;
  },
});
mockModule('react-native', {
  StyleSheet: { create: <T>(styles: T) => styles },
  View: 'View',
});
mockModule('@/components/RouteBoundary', {
  RouteBoundary: ({ children, loading }: { children: ReactNode; loading: ReactNode }) =>
    createElement(Suspense, { fallback: loading }, children),
  useRouteBoundary: () => ({ fetchKey: 0 }),
});
mockModule('@/components/profile/ProfileListItemRow', { ProfileListItemRow: () => null });
mockModule('@/components/shell/ShellChromeContext', {
  useShellChrome: () => ({ openProfileSwitcher: () => undefined }),
});
mockModule('@/components/ui/Icon', { Icon: 'Icon' });
mockModule('@/components/ui/Text', { Text: 'Text' });
mockModule('@/components/ui/ListItem', {
  ListItem: ({ trailing, ...props }: { trailing?: ReactNode }) =>
    createElement('ListItem', props, trailing),
});
mockModule('@/components/ui/ModalSheet', {
  ModalSheet: ({ children, visible }: { children: ReactNode; visible: boolean }) =>
    visible ? createElement('ModalSheet', null, children) : null,
});
mockModule('@/components/ui/StateView', {
  StateView: (props: object) => createElement('StateView', props),
});
mockModule('@/components/ui/Switch', {
  Switch: (props: object) => createElement('Switch', props),
});
mockModule('@/components/ui/ToastProvider', {
  useToast: () => ({ showToast: (message: string) => toasts.push(message) }),
});

before(async () => {
  ({ SettingsNotificationPreferences } = await import('./SettingsNotificationPreferences'));
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = null;
  requests = [];
  toasts = [];
});

function preference(kind: string) {
  return { enabled: true, kind, pushEnabled: kind === 'POST_EDITED' ? null : true };
}

async function render(instanceKind = 'LOCAL') {
  const environment = new Environment({
    network: Network.create((operation, variables) =>
      Observable.create<GraphQLResponse>((sink) => {
        requests.push({ name: operation.name, sink, variables });
      }),
    ),
    store: new Store(new RecordSource()),
  });
  await act(async () => {
    renderer = create(
      createElement(ReactRelay.RelayEnvironmentProvider, {
        children: createElement(SettingsNotificationPreferences),
        environment,
      }),
    );
  });
  await respond(requests[0]!, {
    currentSession: {
      account: { id: 'account:viewer', notificationPreferences: [preference('OPERATIONAL')] },
      id: 'session:viewer',
      selectedProfile: {
        __typename: 'Profile',
        avatar: null,
        displayName: '선택한 Profile',
        id: profileId,
        instance: { id: 'instance:local', kind: instanceKind },
        notificationPreferences: kinds.map(preference),
        relativeHandle: '@selected',
      },
    },
  });
}

async function respond(request: Request, data: Record<string, unknown>) {
  await act(async () => {
    request.sink.next({ data });
    request.sink.complete();
  });
}

function all(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => (node.type as unknown) === type);
}

function row(label: string) {
  const result = all('ListItem').find(
    (node) => node.props.title === label && node.props.onPress !== undefined,
  );
  assert.ok(result, `Missing ${label} row`);
  return result;
}

function toggle(label: string) {
  return all('Switch').find((node) => node.props.accessibilityLabel === label);
}

const saved = (value: ReturnType<typeof preference>) => ({
  updateNotificationPreference: { notificationPreference: value },
});

describe('SettingsNotificationPreferences', () => {
  it('종류를 끄면 목록이 바로 끔이 되고 푸시는 잠기며, 다시 켜면 이전 푸시 값이 돌아온다', async () => {
    await render();
    assert.equal(row('반응').props.description, '켜짐, 푸시');
    await act(async () => row('반응').props.onPress());

    await act(async () => toggle('반응 알림')?.props.onValueChange(false));
    assert.deepEqual(requests.at(-1)?.variables, {
      input: { enabled: false, kind: 'REACTION', profileId },
    });
    assert.equal(row('반응').props.description, '끔');
    assert.equal(row('멘션').props.description, '켜짐, 푸시');

    await respond(requests.at(-1)!, saved({ enabled: false, kind: 'REACTION', pushEnabled: true }));
    assert.equal(row('반응').props.description, '끔');
    assert.equal(toggle('반응 푸시')?.props.disabled, true);
    assert.equal(toggle('반응 푸시')?.props.value, false);

    await act(async () => toggle('반응 알림')?.props.onValueChange(true));
    await respond(requests.at(-1)!, saved(preference('REACTION')));
    assert.equal(row('반응').props.description, '켜짐, 푸시');
  });

  it('저장하지 못하면 이전 값으로 돌리고 알린다', async () => {
    await render();
    await act(async () => row('멘션').props.onPress());
    await act(async () => toggle('멘션 푸시')?.props.onValueChange(false));
    assert.equal(row('멘션').props.description, '켜짐');

    await act(async () => requests.at(-1)?.sink.error(new Error('network failure')));

    assert.equal(row('멘션').props.description, '켜짐, 푸시');
    assert.deepEqual(toasts, ['알림 설정을 저장하지 못했어요. 다시 시도해 주세요.']);
  });

  it('운영 알림은 푸시만, 게시글 수정은 알림만 바꿀 수 있다', async () => {
    await render();
    await act(async () => row('운영 알림').props.onPress());
    assert.equal(toggle('운영 알림 알림'), undefined);
    assert.equal(all('Switch').length, 1);
    await act(async () => all('Switch')[0]?.props.onValueChange(false));
    assert.deepEqual(requests.at(-1)?.variables, {
      input: { kind: 'OPERATIONAL', profileId: undefined, pushEnabled: false },
    });
    await respond(
      requests.at(-1)!,
      saved({ enabled: true, kind: 'OPERATIONAL', pushEnabled: false }),
    );
    assert.equal(row('운영 알림').props.description, '켜짐');
    await act(async () => renderer?.unmount());

    requests = [];
    await render();
    await act(async () => row('게시글 수정').props.onPress());
    assert.equal(row('게시글 수정').props.description, '켜짐');
    assert.equal(all('Switch').length, 1);
    assert.ok(toggle('게시글 수정 알림'));
  });

  it('이 서버의 Profile이 아니면 Profile 선택을 안내한다', async () => {
    await render('ACTIVITYPUB');
    assert.equal(all('StateView')[0]?.props.title, '설정할 Profile이 없어요');
    assert.equal(all('ListItem').length, 0);
  });
});
