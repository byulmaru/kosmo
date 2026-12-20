import type { NodeOptions } from '@sentry/node';

type TransactionEvent = Parameters<NonNullable<NodeOptions['beforeSendTransaction']>>[0];
type SpanData = { data?: Record<string, unknown> };
type DataCollection = NonNullable<NodeOptions['dataCollection']>;

const credentialHeaders = new Set(['authorization', 'proxy-authorization', 'cookie']);

// Fedify vendor spans record request signatures and activity recipients; traces do not need them.
const privateSpanAttributes = new Set([
  'activitypub.activity.bcc',
  'activitypub.activity.bto',
  'activitypub.activity.cc',
  'activitypub.activity.to',
  'http_signatures.signature',
  'ld_signatures.signature',
  'object_integrity_proofs.signature',
]);

const withoutPrivateAttributes = <Span extends SpanData>(span: Span): Span =>
  span.data
    ? {
        ...span,
        data: Object.fromEntries(
          Object.entries(span.data).filter(([key]) => !privateSpanAttributes.has(key)),
        ),
      }
    : span;

export const scrubTransaction = (event: TransactionEvent): TransactionEvent => {
  const scrubbed = { ...event };

  if (event.request) {
    const request = { ...event.request };
    if (request.headers) {
      request.headers = Object.fromEntries(
        Object.entries(request.headers).filter(
          ([name]) => !credentialHeaders.has(name.toLowerCase()),
        ),
      );
    }
    delete request.cookies;
    scrubbed.request = request;
  }
  if (event.contexts?.trace) {
    scrubbed.contexts = {
      ...event.contexts,
      trace: withoutPrivateAttributes(event.contexts.trace),
    };
  }
  if (event.spans) {
    scrubbed.spans = event.spans.map(withoutPrivateAttributes);
  }

  return scrubbed;
};

export const restrictedDataCollection: DataCollection = {
  cookies: false,
  databaseQueryData: false,
  genAI: { inputs: false, outputs: false },
  graphQL: { document: false, variables: false },
  httpBodies: ['incomingRequest'],
  httpHeaders: {
    request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
    response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
  },
  mcp: { inputs: false, outputs: false },
  queues: false,
  urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user'] },
  userInfo: false,
};

export const SERVICE_TAG = 'kosmo.service';
export const GRAPHQL_ROOT_FIELD_TAG = 'kosmo.graphql.root_field';
