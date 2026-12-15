/**
 * Batch app-id lookup and the Savanna response checks it depends on.
 *
 * Savanna rejects a whole `itemsV2` request past 576 ids (YATA 1806) and a
 * whole request holding one id it refuses (INVALID_PARAM), both checked
 * 2026-12-15. Offline: the limits are upstream's, the splitting is ours.
 */
import { expect, test } from 'bun:test';
import { NsuidMapper } from '../src/client.ts';
import { NsuidMapError } from '../src/errors.ts';
import { APP_ID_BATCH_SIZE, fetchIdentities } from '../src/upstreams/savanna.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => String(70010000900000 + i));

/** Records each itemsV2 request; `respond` returns the `data` object. */
function recording(respond: (nsUids: number[], index: number) => unknown) {
  const sent: number[][] = [];
  const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { variables: { nsUids: number[] } };
    sent.push(body.variables.nsUids);
    return Response.json(respond(body.variables.nsUids, sent.length - 1));
  }) as unknown as typeof fetch;
  return { fetchImpl, sent };
}

const titles = (nsUids: number[]) => ({
  data: {
    item: {
      itemsV2: nsUids.map((nsUid) => ({
        nsUid,
        applications: [{ id: `0100${String(nsUid).slice(-12)}` }],
      })),
    },
  },
});

test('the batch size stays below the measured upstream limit', () => {
  expect(APP_ID_BATCH_SIZE).toBeLessThan(577);
});

test('resolveNsuidsToAppIds splits a long list and keeps every answer', async () => {
  const { fetchImpl, sent } = recording(titles);
  const input = ids(APP_ID_BATCH_SIZE * 2 + 1);
  const out = await new NsuidMapper({ fetch: fetchImpl }).resolveNsuidsToAppIds(input, 'JP');

  expect(sent.map((batch) => batch.length)).toEqual([APP_ID_BATCH_SIZE, APP_ID_BATCH_SIZE, 1]);
  expect([...out.keys()]).toEqual(input);
  expect([...out.values()].every((appId) => appId !== null)).toBe(true);
});

test('ids Savanna refuses are null without being sent', async () => {
  const { fetchImpl, sent } = recording(titles);
  const out = await new NsuidMapper({ fetch: fetchImpl }).resolveNsuidsToAppIds(
    ['70010000095202', '70040000000001', '12345678901234'],
    'JP',
  );
  expect(sent).toEqual([[70010000095202]]);
  expect(out.get('70040000000001')).toBeNull();
  expect(out.get('12345678901234')).toBeNull();
  expect(out.get('70010000095202')).not.toBeNull();

  const none = recording(titles);
  const empty = await new NsuidMapper({ fetch: none.fetchImpl }).resolveNsuidsToAppIds(
    ['70040000000001'],
    'JP',
  );
  expect(none.sent).toHaveLength(0);
  expect(empty.get('70040000000001')).toBeNull();
});

test('mapNsuid refuses such an id as input before any request', async () => {
  const { fetchImpl, sent } = recording(titles);
  const error = await new NsuidMapper({ fetch: fetchImpl })
    .mapNsuid('70040000000001', { from: 'JP', to: ['US'] })
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(TypeError);
  expect(sent).toHaveLength(0);
});

test('a response without the itemsV2 field is an error, not "not found"', async () => {
  const missing = recording((_ids, index) => (index === 1 ? { data: { item: {} } } : titles(_ids)));
  const error = await new NsuidMapper({ fetch: missing.fetchImpl })
    .resolveNsuidsToAppIds(ids(APP_ID_BATCH_SIZE * 2), 'JP')
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(NsuidMapError);
  expect((error as NsuidMapError).kind).toBe('response');

  const identity = await fetchIdentities(['70010000095202'], 'JP', 'ja', {
    fetch: recording(() => ({ data: { item: {} } })).fetchImpl,
  }).catch((e: unknown) => e);
  expect((identity as NsuidMapError).kind).toBe('response');
});

test('an explicit null list is still an empty answer', async () => {
  const { fetchImpl } = recording(() => ({ data: { item: { itemsV2: null } } }));
  const out = await new NsuidMapper({ fetch: fetchImpl }).resolveNsuidsToAppIds(
    ['70010000095202'],
    'JP',
  );
  expect(out.get('70010000095202')).toBeNull();
});

test('a GraphQL error keeps its module, code and path', async () => {
  const { fetchImpl } = recording(() => ({
    errors: [
      {
        message: 'error',
        path: ['item', 'itemsV2'],
        extensions: { module: 'YATA', title: 'QUERY_COST_LIMIT_EXCEEDED', errorCode: '1806' },
      },
    ],
  }));
  const error = (await new NsuidMapper({ fetch: fetchImpl })
    .resolveNsuidsToAppIds(['70010000095202'], 'JP')
    .catch((e: unknown) => e)) as NsuidMapError;
  expect(error.kind).toBe('graphql');
  expect(error.graphql).toEqual({
    title: 'QUERY_COST_LIMIT_EXCEEDED',
    module: 'YATA',
    errorCode: '1806',
    path: ['item', 'itemsV2'],
  });
  expect(error.message).toBe(
    'Savanna GraphQL error: QUERY_COST_LIMIT_EXCEEDED (YATA 1806 at item.itemsV2)',
  );
});
