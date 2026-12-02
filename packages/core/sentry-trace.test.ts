import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scrubTransaction } from './sentry-trace';

type TransactionEvent = Parameters<typeof scrubTransaction>[0];

describe('scrubTransaction', () => {
  it('removes Fedify signatures and recipients from root and child spans', () => {
    const event: TransactionEvent = {
      type: 'transaction',
      transaction: 'activitypub.outbox',
      contexts: {
        trace: {
          span_id: 'a1b2c3d4e5f60708',
          trace_id: '0123456789abcdef0123456789abcdef',
          data: {
            'activitypub.activity.bcc': ['https://remote.example/users/bcc'],
            'activitypub.activity.bto': ['https://remote.example/users/bto'],
            'activitypub.activity.cc': ['https://kosmo.example/ap/actor/1/followers'],
            'activitypub.activity.id': 'https://kosmo.example/ap/activity/1',
            'activitypub.activity.to': ['https://remote.example/users/to'],
          },
        },
      },
      spans: [
        {
          data: {
            'http_signatures.key_id': 'https://kosmo.example/ap/actor/1#main-key',
            'http_signatures.signature': 'http-signature-value',
          },
          span_id: 'b1b2c3d4e5f60708',
          start_timestamp: 1,
          trace_id: '0123456789abcdef0123456789abcdef',
        },
        {
          data: {
            'ld_signatures.signature': 'ld-signature-value',
            'object_integrity_proofs.signature': 'proof-signature-value',
            'url.full': 'https://remote.example/inbox',
          },
          span_id: 'c1b2c3d4e5f60708',
          start_timestamp: 1,
          trace_id: '0123456789abcdef0123456789abcdef',
        },
      ],
    };
    const original = structuredClone(event);

    const scrubbed = scrubTransaction(event);

    assert.deepEqual(scrubbed.contexts?.trace?.data, {
      'activitypub.activity.id': 'https://kosmo.example/ap/activity/1',
    });
    assert.deepEqual(
      scrubbed.spans?.map(({ data }) => data),
      [
        { 'http_signatures.key_id': 'https://kosmo.example/ap/actor/1#main-key' },
        { 'url.full': 'https://remote.example/inbox' },
      ],
    );
    assert.equal(scrubbed.transaction, 'activitypub.outbox');
    assert.deepEqual(event, original);
  });

  it('removes credential headers and parsed cookies but keeps the rest of the request', () => {
    const event: TransactionEvent = {
      type: 'transaction',
      transaction: 'POST /graphql',
      request: {
        url: 'https://kosmo.example/graphql?request-id=url-query-value',
        method: 'POST',
        headers: {
          aUtHoRiZaTiOn: 'Bearer authorization-value',
          'PrOxY-aUtHoRiZaTiOn': 'Basic proxy-authorization-value',
          cOoKiE: 'kosmo_session=cookie-header-value',
          Accept: 'application/json',
        },
        cookies: { kosmo_session: 'parsed-cookie-value' },
        data: { query: 'query Viewer { me { id } }' },
      },
    };
    const original = structuredClone(event);

    const scrubbed = scrubTransaction(event);

    assert.deepEqual(scrubbed.request, {
      url: 'https://kosmo.example/graphql?request-id=url-query-value',
      method: 'POST',
      headers: { Accept: 'application/json' },
      data: { query: 'query Viewer { me { id } }' },
    });
    assert.deepEqual(event, original);
  });

  it('keeps transactions without a request, trace context, or spans', () => {
    const event: TransactionEvent = { type: 'transaction', transaction: 'refreshHomeTimeline' };

    assert.deepEqual(scrubTransaction(event), event);
  });
});
