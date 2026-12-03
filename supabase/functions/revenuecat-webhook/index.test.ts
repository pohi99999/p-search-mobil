import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { tierForEvent, safeEqual } from './index.ts';

Deno.test('tierForEvent: purchases/renewals -> pro', () => {
  for (const t of ['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'SUBSCRIPTION_EXTENDED', 'TRIAL_STARTED', 'TRIAL_CONVERTED']) {
    assertEquals(tierForEvent(t), 'pro');
  }
});
Deno.test('tierForEvent: expiration/pause -> free', () => {
  assertEquals(tierForEvent('EXPIRATION'), 'free');
  assertEquals(tierForEvent('SUBSCRIPTION_PAUSED'), 'free');
});
Deno.test('tierForEvent: cancellation and others -> no change (null)', () => {
  for (const t of ['CANCELLATION', 'BILLING_ISSUE', 'TEST', 'TRANSFER', 'UNKNOWN', '', undefined, null]) {
    assertEquals(tierForEvent(t as never), null);
  }
});

Deno.test('safeEqual: exact match true, any diff false', () => {
  assertEquals(safeEqual('secret-123', 'secret-123'), true);
  assertEquals(safeEqual('secret-123', 'secret-124'), false);
  assertEquals(safeEqual('secret', 'secret-longer'), false);
  assertEquals(safeEqual('', ''), true);
});

// ---------------------------------------------------------------- TRANSFER (P-Search kör 12-03, Marveen 10136)
import { handler, transferIds } from './index.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

/** An in-memory stand-in for the service-role client: profiles and processed_webhook_events, with optional failures. */
function fakeDb(tiers: Record<string, string>, fail: { read?: boolean; updateTo?: string } = {}) {
  const processed = new Set<string>();
  const writes: string[] = [];
  const client = {
    from(table: string) {
      if (table === 'processed_webhook_events') {
        return {
          insert: ({ event_id }: { event_id: string }) => {
            if (processed.has(event_id)) return Promise.resolve({ error: { code: '23505', message: 'duplicate' } });
            processed.add(event_id);
            return Promise.resolve({ error: null });
          },
          delete: () => ({ eq: (_c: string, id: string) => { processed.delete(id); return Promise.resolve({ error: null }); } }),
        };
      }
      return {
        select: () => ({
          in: (_c: string, ids: string[]) => fail.read
            ? Promise.resolve({ data: null, error: { message: 'read failed' } })
            : Promise.resolve({ data: ids.filter((id) => id in tiers).map((id) => ({ id, subscription_tier: tiers[id] })), error: null }),
        }),
        update: ({ subscription_tier }: { subscription_tier: string }) => ({
          in: (_c: string, ids: string[]) => {
            if (fail.updateTo === subscription_tier) return Promise.resolve({ error: { message: 'write failed' } });
            for (const id of ids) if (id in tiers) tiers[id] = subscription_tier;
            writes.push(`${subscription_tier}:${ids.join(',')}`);
            return Promise.resolve({ error: null });
          },
          eq: (_c: string, id: string) => {
            if (id in tiers) tiers[id] = subscription_tier;
            writes.push(`${subscription_tier}:${id}`);
            return Promise.resolve({ error: null });
          },
        }),
      };
    },
  };
  return { tiers, processed, writes, deps: { createClient: (() => client) as never } };
}

async function send(db: ReturnType<typeof fakeDb>, event: Record<string, unknown>) {
  Deno.env.set('REVENUECAT_WEBHOOK_SECRET', 'whsec-test');
  const res = await handler(new Request('https://x/', {
    method: 'POST', headers: { Authorization: 'whsec-test' }, body: JSON.stringify({ event }),
  }), db.deps);
  return { status: res.status, body: await res.json() };
}

Deno.test('transferIds: only Supabase user ids, each once; anonymous ids, aliases and junk are dropped', () => {
  assertEquals(transferIds([A, '$RCAnonymousID:abc123', A.toUpperCase(), 'not-a-uuid', 42, null, B]), [A, B]);
  assertEquals(transferIds(undefined), []);
  assertEquals(transferIds('just a string'), []);
});

Deno.test('TRANSFER from a Pro account: the destination becomes pro, the source free', async () => {
  const db = fakeDb({ [A]: 'pro', [B]: 'free' });
  const r = await send(db, { id: 'ev1', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(r.status, 200);
  assertEquals(r.body.changed, true);
  assertEquals(db.tiers, { [A]: 'free', [B]: 'pro' });
  assertEquals(db.writes, [`pro:${B}`, `free:${A}`]);
});

Deno.test('TRANSFER from a free account (an expired purchase moved over): nobody becomes pro', async () => {
  const db = fakeDb({ [A]: 'free', [B]: 'free' });
  const r = await send(db, { id: 'ev2', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(r.status, 200);
  assertEquals(r.body, { ok: true, changed: false, reason: 'source_not_pro' });
  assertEquals(db.tiers, { [A]: 'free', [B]: 'free' });
  assertEquals(db.writes, []);
});

Deno.test('TRANSFER with only anonymous ids on one side: no write', async () => {
  const db = fakeDb({ [A]: 'pro', [B]: 'free' });
  const r1 = await send(db, { id: 'ev3', type: 'TRANSFER', transferred_from: ['$RCAnonymousID:x'], transferred_to: [B] });
  const r2 = await send(db, { id: 'ev4', type: 'TRANSFER', transferred_from: [A], transferred_to: ['$RCAnonymousID:y'] });
  assertEquals([r1.body.reason, r2.body.reason], ['no_user_ids', 'no_user_ids']);
  assertEquals(db.tiers, { [A]: 'pro', [B]: 'free' });
  assertEquals(db.writes, []);
});

Deno.test('TRANSFER: one Pro source among several is enough; a destination that is also a source stays a source', async () => {
  const db = fakeDb({ [A]: 'free', [B]: 'pro', [C]: 'free' });
  const r = await send(db, { id: 'ev5', type: 'TRANSFER', transferred_from: [A, B], transferred_to: [C, B] });
  assertEquals(r.status, 200);
  assertEquals(db.tiers, { [A]: 'free', [B]: 'free', [C]: 'pro' });
});

Deno.test('TRANSFER: a repeated delivery of the same event does nothing the second time', async () => {
  const db = fakeDb({ [A]: 'pro', [B]: 'free' });
  await send(db, { id: 'ev6', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  db.tiers[B] = 'free'; // even if something changed in between, the duplicate must not re-apply
  const again = await send(db, { id: 'ev6', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(again.body.duplicate, true);
  assertEquals(db.tiers[B], 'free');
});

Deno.test('TRANSFER: a failed read or write answers 500 and releases the event id, so the RevenueCat retry can apply it', async () => {
  const readFail = fakeDb({ [A]: 'pro', [B]: 'free' }, { read: true });
  const r1 = await send(readFail, { id: 'ev7', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(r1.status, 500);
  assertEquals(readFail.processed.has('ev7'), false);
  assertEquals(readFail.tiers, { [A]: 'pro', [B]: 'free' });

  const toFail = fakeDb({ [A]: 'pro', [B]: 'free' }, { updateTo: 'pro' });
  const r2 = await send(toFail, { id: 'ev8', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(r2.status, 500);
  assertEquals(toFail.processed.has('ev8'), false);
  assertEquals(toFail.tiers, { [A]: 'pro', [B]: 'free' }, 'nobody lost Pro');

  const fromFail = fakeDb({ [A]: 'pro', [B]: 'free' }, { updateTo: 'free' });
  const r3 = await send(fromFail, { id: 'ev9', type: 'TRANSFER', transferred_from: [A], transferred_to: [B] });
  assertEquals(r3.status, 500);
  assertEquals(fromFail.processed.has('ev9'), false);
  assertEquals(fromFail.tiers, { [A]: 'pro', [B]: 'pro' }, 'the destination already has Pro, the source keeps it until the retry');
});

Deno.test('the other events are unchanged: RENEWAL still writes pro for app_user_id, a bad secret is 401', async () => {
  const db = fakeDb({ [A]: 'free' });
  const r = await send(db, { id: 'ev10', type: 'RENEWAL', app_user_id: A });
  assertEquals([r.status, db.tiers[A]], [200, 'pro']);
  Deno.env.set('REVENUECAT_WEBHOOK_SECRET', 'whsec-test');
  const bad = await handler(new Request('https://x/', { method: 'POST', headers: { Authorization: 'nope' }, body: '{}' }), db.deps);
  assertEquals(bad.status, 401);
});
