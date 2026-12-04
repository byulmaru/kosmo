import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { PropsWithChildren, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type {
  ContentReportProvider as ContentReportProviderComponent,
  ContentReportTarget,
  useContentReport,
} from './ContentReportContext';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let renderer: ReactTestRenderer | null = null;
let actorKey = 'actor:0';
let overlayProps: { target: ContentReportTarget | null; visible: boolean } | undefined;
let openContentReport: ((target: ContentReportTarget) => void) | undefined;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

function PassThrough({ children }: PropsWithChildren): ReactNode {
  return children;
}

mockModule('lucide-react-native', {
  Flag: () => null,
});
mockModule('@/relay/RelayActorProvider', {
  // Mirrors the real boundary: a keyed element remounts its children when the actor key changes.
  RelayActorBoundary: ({ children }: PropsWithChildren) =>
    createElement(PassThrough, { key: actorKey }, children),
  useRelayActorLifecycleKey: () => actorKey,
});
mockModule('./ContentReportOverlay', {
  ContentReportOverlay: (props: { target: ContentReportTarget | null; visible: boolean }) => {
    overlayProps = props;
    return null;
  },
});

let ContentReportProvider: typeof ContentReportProviderComponent;
let useContentReportHook: typeof useContentReport;

before(async () => {
  ({ ContentReportProvider, useContentReport: useContentReportHook } =
    await import('./ContentReportContext'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  actorKey = 'actor:0';
  overlayProps = undefined;
  openContentReport = undefined;
  mock.restoreAll();
});

function OpenProbe() {
  openContentReport = useContentReportHook().openContentReport;
  return null;
}

function tree() {
  return createElement(ContentReportProvider, null, createElement(OpenProbe));
}

const target: ContentReportTarget = { id: 'post-1', kind: 'POST', label: '게시물' };

describe('ContentReportProvider actor scope', () => {
  it('opens a report for the current actor', async () => {
    await act(async () => {
      renderer = create(tree());
    });
    assert.equal(overlayProps?.visible, false);

    await act(async () => openContentReport?.(target));

    assert.equal(overlayProps?.visible, true);
    assert.equal(overlayProps?.target?.id, 'post-1');
  });

  it('discards a report opened under the previous actor when the actor changes', async () => {
    await act(async () => {
      renderer = create(tree());
    });
    await act(async () => openContentReport?.(target));
    assert.equal(overlayProps?.visible, true);

    actorKey = 'actor:1';
    await act(async () => {
      renderer?.update(tree());
    });

    assert.equal(overlayProps?.visible, false);
    assert.equal(overlayProps?.target, null);
  });

  it('opens a report normally for the new actor after the switch', async () => {
    await act(async () => {
      renderer = create(tree());
    });
    await act(async () => openContentReport?.(target));

    actorKey = 'actor:1';
    await act(async () => {
      renderer?.update(tree());
    });
    await act(async () => openContentReport?.({ ...target, id: 'post-2' }));

    assert.equal(overlayProps?.visible, true);
    assert.equal(overlayProps?.target?.id, 'post-2');
  });
});
