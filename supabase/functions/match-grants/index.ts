import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.112.3';
import { computeNextScanAt, runMatchingForProfile, type MatchRunSummary } from '../_shared/matching.ts';
import { FREE_DAILY_SEARCH_CAP, effectiveScanFrequency, effectiveTier } from '../_shared/entitlement.ts';
import { refundDailySearch } from '../_shared/daily-search-refund.ts';
import { wordSearchOn } from '../_shared/grant-search.ts';
import { AiUnavailableError, aiUnavailableResponse } from '../_shared/llm.ts';

/**
 * User-initiated grant matching ("Új AI Keresés").
 *
 * Authorisation is two-step and deliberately uses two different clients:
 *   - an anon client carrying the caller's JWT, used ONLY to resolve who the
 *     caller is and to prove they own the requested business profile;
 *   - a service-role client used for the actual matching work, because the
 *     pipeline writes `grant_matches` rows and reads across tables whose
 *     policies are scoped to the end user.
 *
 * Doing the ownership check against the *user* client (not the service-role
 * one) means RLS is still the backstop if this check is ever refactored away.
 */

// Card [K] (review 2026-10-25): the handler takes its clients and the matching run as deps, so it is tested
// without a network (the same pattern as backfill-grant-chunks, delete-account, vies-check).
export interface Deps {
  createClient: (url: string, key: string, options?: Record<string, unknown>) => SupabaseClient;
  env: (name: string) => string | undefined;
  runMatching: (client: SupabaseClient, businessProfileId: string, geminiApiKey: string, byWords: boolean) => Promise<MatchRunSummary>;
  refund: (client: SupabaseClient, userId: string) => Promise<unknown>;
}

/**
 * Pure. P-Search round 6 (Kenshin, measured 2026-11-25 with the internal test account): the signup trigger stores
 * next_scan_at = the signup moment, so a new account's first manual search was followed by a second, automatic one
 * at the next hourly scheduled run (twice the Gemini cost, the same results). When the user's slot is already due,
 * a successful manual run re-arms it from now with the cadence the scheduler itself would use. A slot still ahead
 * (or 'manual', stored as null) is left alone, so a manual run never moves an upcoming scan.
 */
export function rearmedNextScanAt(
  schedule: {
    search_frequency?: string | null;
    subscription_tier?: string | null;
    trial_ends_at?: string | null;
    next_scan_at?: string | null;
  } | null,
  now: Date,
): string | null {
  if (!schedule?.next_scan_at) return null;
  const due = new Date(schedule.next_scan_at);
  if (Number.isNaN(due.getTime()) || due.getTime() > now.getTime()) return null;
  return computeNextScanAt(effectiveScanFrequency(effectiveTier(schedule, now), schedule.search_frequency), now);
}

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '*';

const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

export async function handler(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return json({ error: 'Nincs hitelesítési fejléc' }, 401);
    }

    const userClient = deps.createClient(
      deps.env('SUPABASE_URL') ?? '',
      deps.env('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return json({ error: 'Érvénytelen hitelesítés' }, 401);
    }

    let body: { business_profile_id?: string } = {};
    try {
      body = await req.json();
    } catch {
      return json({ error: 'Érvénytelen kérés törzs' }, 400);
    }

    const businessProfileId = body.business_profile_id;
    if (!businessProfileId) {
      return json({ error: 'Hiányzó business_profile_id' }, 400);
    }

    // Ownership check via the caller's own client.
    const { data: owned, error: ownershipError } = await userClient
      .from('business_profiles')
      .select('id')
      .eq('id', businessProfileId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (ownershipError || !owned) {
      return json({ error: 'Hozzáférés megtagadva' }, 403);
    }

    const byWords = wordSearchOn(deps.env);
    const geminiApiKey = deps.env('GEMINI_API_KEY') ?? '';
    if (!geminiApiKey && !byWords) {
      console.error('GEMINI_API_KEY nincs beállítva.');
      return json({ error: 'A szolgáltatás átmenetileg nem elérhető.' }, 503);
    }

    const adminClient = deps.createClient(
      deps.env('SUPABASE_URL') ?? '',
      deps.env('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } },
    );

    // Free daily cost cap (owner decision 2026-09-12): search is free, but a
    // non-Pro user gets at most FREE_DAILY_SEARCH_CAP matches/day; Pro is
    // unlimited. consume_daily_search() does the check-reset-increment ATOMICALLY
    // (row lock) so concurrent calls cannot double-count or slip past the cap.
    const { data: capRows, error: capError } = await adminClient.rpc('consume_daily_search', {
      p_user: user.id,
      p_cap: FREE_DAILY_SEARCH_CAP,
    });
    if (capError) {
      console.error('consume_daily_search hiba:', capError.message);
      return json({ error: 'A szolgáltatás átmenetileg nem elérhető.' }, 503);
    }
    const cap = Array.isArray(capRows) ? capRows[0] : capRows;
    if (cap && cap.allowed === false) {
      return json(
        { error: `Elérted a napi ${FREE_DAILY_SEARCH_CAP} ingyenes keresést. Holnap újra próbálhatod, vagy válts Pro-ra a korlátlan kereséshez.`, code: 'daily_limit' },
        403,
      );
    }

    // From here on the daily search is consumed: any failure below must give it
    // back, otherwise an AI/DB outage silently eats the user's free searches
    // (measured 2026-09-23: invalid GEMINI_API_KEY -> 500 with the counter kept).
    let summary;
    try {
      summary = await deps.runMatching(adminClient, businessProfileId, geminiApiKey, byWords);
    } catch (runErr) {
      const refunded = await deps.refund(adminClient, user.id);
      console.error('Pályázatkeresés hiba a levonás után, visszaadva:', refunded, runErr);
      if (runErr instanceof AiUnavailableError) {
        // The user gets the reason and when to try again.
        return aiUnavailableResponse(runErr, corsHeaders, { search_refunded: refunded !== null });
      }
      return json({ error: 'Nem sikerült lefuttatni a pályázatkeresést.', search_refunded: refunded !== null }, 500);
    }

    // Record that a scan happened so the Settings screen can show it. A manual run does not shift a slot that is
    // still ahead; a slot that is already due is re-armed, as the scheduled scan would (see rearmedNextScanAt).
    const now = new Date();
    const { data: schedule, error: scheduleError } = await adminClient
      .from('profiles')
      .select('search_frequency, subscription_tier, trial_ends_at, next_scan_at')
      .eq('id', user.id)
      .maybeSingle();
    if (scheduleError) {
      console.warn('Nem sikerült beolvasni az ütemezést:', scheduleError.message);
    }
    // On a read error data is null, so nothing is re-armed and only last_scan_at is stamped.
    const rearmed = rearmedNextScanAt(schedule, now);
    const { error: stampError } = await adminClient
      .from('profiles')
      .update(rearmed ? { last_scan_at: now.toISOString(), next_scan_at: rearmed } : { last_scan_at: now.toISOString() })
      .eq('id', user.id);

    if (stampError) {
      console.warn('Nem sikerült frissíteni a last_scan_at mezőt:', stampError.message);
    }

    return json(
      {
        success: true,
        matches_found: summary.inserted,
        candidates_considered: summary.candidates,
        excluded: summary.excluded,
      },
      200,
    );
  } catch (err) {
    // Detail stays server-side; the client gets a generic Hungarian message.
    console.error('Hiba a pályázatkeresés során:', err);
    return json({ error: 'Nem sikerült lefuttatni a pályázatkeresést.' }, 500);
  }
}

if (import.meta.main) {
  serve((req) => handler(req, {
    createClient: (url, key, options) => createClient(url, key, options),
    env: (name) => Deno.env.get(name),
    runMatching: runMatchingForProfile,
    refund: refundDailySearch,
  }));
}
