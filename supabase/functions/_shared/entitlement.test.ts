import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { isPro, FREE_DAILY_SEARCH_CAP, FREE_DAILY_CHAT_CAP, effectiveScanFrequency, effectiveTier, getSubscriptionTier } from './entitlement.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.test('isPro: only exactly "pro" is Pro', () => {
  assertEquals(isPro('pro'), true);
  assertEquals(isPro('free'), false);
  assertEquals(isPro(null), false);
  assertEquals(isPro(undefined), false);
  assertEquals(isPro('PRO'), false);
  assertEquals(isPro(''), false);
});

// Owner decision 2026-11-21 (Péter GO 17591): free = 3 searches and 5 Copilot messages a day.
Deno.test('free daily caps are 3 searches and 5 chat messages', () => {
  assertEquals(FREE_DAILY_SEARCH_CAP, 3);
  assertEquals(FREE_DAILY_CHAT_CAP, 5);
});

Deno.test('effectiveScanFrequency: the daily scan is Pro, a free daily account is scanned weekly', () => {
  assertEquals(effectiveScanFrequency('pro', 'daily'), 'daily');
  assertEquals(effectiveScanFrequency('free', 'daily'), 'weekly');
  assertEquals(effectiveScanFrequency(null, 'daily'), 'weekly');
  assertEquals(effectiveScanFrequency('pro', 'weekly'), 'weekly');
  assertEquals(effectiveScanFrequency('free', 'weekly'), 'weekly');
  assertEquals(effectiveScanFrequency('free', 'manual'), 'manual');
  assertEquals(effectiveScanFrequency('pro', 'manual'), 'manual');
  assertEquals(effectiveScanFrequency('free', null), 'weekly');
  assertEquals(effectiveScanFrequency('pro', 'hourly'), 'weekly');
});

// Round 12-03, route B (Péter 19601): a running 14-day trial counts as Pro; the same rule as public.has_pro() in SQL.
const T0 = new Date('2026-12-03T12:00:00.000Z');
const inHours = (h: number) => new Date(T0.getTime() + h * 3600_000).toISOString();

Deno.test('effectiveTier: pro stays pro; a running trial is pro; an ended, missing or bad trial end keeps the stored tier', () => {
  assertEquals(effectiveTier({ subscription_tier: 'pro' }, T0), 'pro');
  assertEquals(effectiveTier({ subscription_tier: 'pro', trial_ends_at: inHours(-5) }, T0), 'pro');
  assertEquals(effectiveTier({ subscription_tier: 'free', trial_ends_at: inHours(1) }, T0), 'pro');
  assertEquals(effectiveTier({ subscription_tier: 'free', trial_ends_at: inHours(-1) }, T0), 'free');
  assertEquals(effectiveTier({ subscription_tier: 'free', trial_ends_at: T0.toISOString() }, T0), 'free');
  assertEquals(effectiveTier({ subscription_tier: 'free', trial_ends_at: null }, T0), 'free');
  assertEquals(effectiveTier({ subscription_tier: 'free', trial_ends_at: 'nem datum' }, T0), 'free');
  assertEquals(effectiveTier({ trial_ends_at: inHours(1) }, T0), 'pro');
  assertEquals(effectiveTier(null, T0), 'free');
  assertEquals(effectiveTier(undefined, T0), 'free');
});

Deno.test('effectiveScanFrequency with effectiveTier: a running trial gets the daily scan', () => {
  assertEquals(effectiveScanFrequency(effectiveTier({ subscription_tier: 'free', trial_ends_at: inHours(24) }, T0), 'daily'), 'daily');
  assertEquals(effectiveScanFrequency(effectiveTier({ subscription_tier: 'free', trial_ends_at: inHours(-24) }, T0), 'daily'), 'weekly');
});

function fakeClient(row: Record<string, unknown> | null, error: unknown = null) {
  const seen: string[] = [];
  const client = {
    from: (table: string) => ({
      select: (cols: string) => {
        seen.push(`${table}:${cols}`);
        return { eq: () => ({ single: () => Promise.resolve({ data: row, error }) }) };
      },
    }),
  } as unknown as SupabaseClient;
  return { client, seen };
}

Deno.test('getSubscriptionTier (generate-action-plan, generate-document): reads the trial end and counts a running trial as pro', async () => {
  const running = fakeClient({ subscription_tier: 'free', trial_ends_at: new Date(Date.now() + 3600_000).toISOString() });
  assertEquals(await getSubscriptionTier(running.client, 'u1'), 'pro');
  assertEquals(running.seen, ['profiles:subscription_tier, trial_ends_at']);
  const ended = fakeClient({ subscription_tier: 'free', trial_ends_at: new Date(Date.now() - 3600_000).toISOString() });
  assertEquals(await getSubscriptionTier(ended.client, 'u1'), 'free');
  assertEquals(await getSubscriptionTier(fakeClient({ subscription_tier: 'pro', trial_ends_at: null }).client, 'u1'), 'pro');
  assertEquals(await getSubscriptionTier(fakeClient(null, { message: 'x' }).client, 'u1'), 'free');
});
