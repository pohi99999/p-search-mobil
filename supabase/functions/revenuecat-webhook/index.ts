import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/**
 * RevenueCat webhook -> mirrors Pro entitlement into profiles.subscription_tier.
 *
 * Auth: RevenueCat sends the Authorization header value configured in the
 * dashboard; we compare it to REVENUECAT_WEBHOOK_SECRET (set from the vault).
 * Mapping: app_user_id MUST be the Supabase user id, which requires the client
 * to call Purchases.logIn(user.id) (see BillingContext). Event -> tier:
 *   pro  on: INITIAL_PURCHASE, RENEWAL, PRODUCT_CHANGE, UNCANCELLATION,
 *            NON_RENEWING_PURCHASE, SUBSCRIPTION_EXTENDED, TRIAL/started
 *   free on: EXPIRATION, (and a REFUND that ends access)
 * CANCELLATION only turns auto-renew off; access lasts until EXPIRATION, so we
 * do NOT downgrade on CANCELLATION. Unknown types are ignored (200, no write).
 *
 * TRANSFER (P-Search kör 12-03, Marveen 10136): a restore on another account moves the purchase between App User
 * IDs. RevenueCat sends it to the destination only, with transferred_from / transferred_to (string arrays), and
 * without the entitlement's state. So the tier follows the server's own mirror: if one of the source accounts is
 * 'pro' here, the destination accounts become 'pro' and the source accounts 'free'; otherwise nothing changes (an
 * expired purchase moved over does not make anyone Pro). Only Supabase user ids (UUIDs) are written: anonymous
 * RevenueCat ids ($RCAnonymousID:...) have no profile. Before this, TRANSFER was ignored: the app showed Pro after
 * a restore, the server still said free, and the plan and the document answered 403.
 */
export type CreateClientFn = typeof createClient;

/** Constant-time string comparison (avoids leaking the secret via timing). */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length) return false;
  let r = 0;
  for (let i = 0; i < ea.length; i++) r |= ea[i] ^ eb[i];
  return r === 0;
}

const PRO_EVENTS = new Set([
  'INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION',
  'NON_RENEWING_PURCHASE', 'SUBSCRIPTION_EXTENDED', 'TRIAL_STARTED', 'TRIAL_CONVERTED',
]);
const FREE_EVENTS = new Set(['EXPIRATION', 'SUBSCRIPTION_PAUSED']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pure: the Supabase user ids in a transferred_from / transferred_to field (UUIDs only, each once, lower case). */
export function transferIds(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const v of list) {
    if (typeof v !== 'string' || !UUID_RE.test(v)) continue;
    const id = v.toLowerCase();
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** Pure: event type -> new tier, or null when the event should not change tier. */
export function tierForEvent(eventType: string | undefined | null): 'pro' | 'free' | null {
  if (!eventType) return null;
  if (PRO_EVENTS.has(eventType)) return 'pro';
  if (FREE_EVENTS.has(eventType)) return 'free';
  return null; // CANCELLATION, TEST, TRANSFER, BILLING_ISSUE, unknown -> no change
}

export async function handler(
  req: Request,
  deps: { createClient: CreateClientFn } = { createClient },
): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
  }
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const auth = req.headers.get('Authorization');
  if (!secret || !auth || !safeEqual(auth, secret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  let payload: {
    event?: { id?: string; type?: string; app_user_id?: string; transferred_from?: unknown; transferred_to?: unknown };
  } = {};
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }

  const event = payload.event;
  if (event?.type === 'TRANSFER') return await handleTransfer(event, deps);
  const tier = tierForEvent(event?.type);
  const appUserId = event?.app_user_id;
  if (!tier || !appUserId) {
    // Nothing to change (or anonymous id). Ack so RevenueCat does not retry.
    return new Response(JSON.stringify({ ok: true, changed: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  const admin = deps.createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  // Idempotency: claim this event.id first. A duplicate delivery hits the PK and
  // is skipped, so a repeated event never re-applies (or rolls back) a tier.
  const eventId = event?.id;
  if (eventId) {
    const { error: claimError } = await admin.from('processed_webhook_events').insert({ event_id: eventId });
    if (claimError) {
      // Unique violation (23505) = already processed. Any other error -> 500 (retry).
      if ((claimError as { code?: string }).code === '23505') {
        return new Response(JSON.stringify({ ok: true, changed: false, duplicate: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ error: claimError.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  }

  const { error } = await admin.from('profiles').update({ subscription_tier: tier }).eq('id', appUserId);
  if (error) {
    // Roll back the idempotency claim so a retry can reprocess this event.
    if (eventId) await admin.from('processed_webhook_events').delete().eq('event_id', eventId);
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response(JSON.stringify({ ok: true, changed: true, tier }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** TRANSFER: move the server's Pro from the source accounts to the destination accounts (see the header). */
async function handleTransfer(
  event: { id?: string; transferred_from?: unknown; transferred_to?: unknown },
  deps: { createClient: CreateClientFn },
): Promise<Response> {
  const from = transferIds(event.transferred_from);
  const to = transferIds(event.transferred_to).filter((id) => !from.includes(id));
  if (!from.length || !to.length) return json(200, { ok: true, changed: false, reason: 'no_user_ids' });

  const admin = deps.createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  );

  const eventId = event.id;
  if (eventId) {
    const { error: claimError } = await admin.from('processed_webhook_events').insert({ event_id: eventId });
    if (claimError) {
      if ((claimError as { code?: string }).code === '23505') return json(200, { ok: true, changed: false, duplicate: true });
      return json(500, { error: claimError.message });
    }
  }
  const unclaim = async () => {
    if (eventId) await admin.from('processed_webhook_events').delete().eq('event_id', eventId);
  };

  const { data: sources, error: readError } = await admin.from('profiles').select('id, subscription_tier').in('id', from);
  if (readError) {
    await unclaim();
    return json(500, { error: readError.message });
  }
  const carriesPro = ((sources ?? []) as { subscription_tier?: string }[]).some((p) => p.subscription_tier === 'pro');
  if (!carriesPro) return json(200, { ok: true, changed: false, reason: 'source_not_pro' });

  // The destination first: if the second write fails, nobody has lost Pro (the retry repeats both).
  const { error: toError } = await admin.from('profiles').update({ subscription_tier: 'pro' }).in('id', to);
  if (toError) {
    await unclaim();
    return json(500, { error: toError.message });
  }
  const { error: fromError } = await admin.from('profiles').update({ subscription_tier: 'free' }).in('id', from);
  if (fromError) {
    await unclaim();
    return json(500, { error: fromError.message });
  }
  return json(200, { ok: true, changed: true, to, from });
}

if (import.meta.main) {
  serve((req) => handler(req));
}
