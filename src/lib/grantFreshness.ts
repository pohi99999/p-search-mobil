// P-Search round 11-21 (#4): the list says how fresh the grant data is. Until 11-21 the daily load had stood for four
// weeks (last new grant 10-25) and nothing on the screen showed it. No migration: grant_ingest_runs is not readable
// by clients, so the time is the grants' own latest change (updated_at follows every insert, deadline change and
// closing, trigger on public.grants), and the count uses the matching's open rule (_shared/matching.ts).
// The count is of the calls a company can apply to (card b560b412, owner decision 12-24): the rest stand at the end of the
// full list, under a heading of their own. The rule is companyCall.ts, so it is counted here, not in the query.
import type { CandidateFields } from './candidateFilter';
import { isCompanyCall } from './companyCall';
import { supabase } from './supabase';
import type { GrantFreshness } from './homeStatusText';

export type { GrantFreshness } from './homeStatusText';

/** Start of today on the device: a grant stays open through its deadline's own day (matchStatus.isOpenGrant). */
function startOfToday(now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

/** The one rule of an open call, for the number and for the list behind it (useAllGrants), so the two always agree. */
export function onlyOpen<Q extends { or(filters: string): Q; is(column: string, value: null): Q }>(query: Q, now: Date = new Date()): Q {
  return query.or(`deadline.is.null,deadline.gte.${startOfToday(now)}`).is('source_closed_at', null);
}

/** Reads the freshness; null when either read fails (then the line is not shown, it never shows a guess). */
export async function fetchGrantFreshness(now: Date = new Date()): Promise<GrantFreshness | null> {
  try {
    const [checkedAt, latest, open] = await Promise.all([
      fetchGrantsCheckedAt(),
      supabase.from('grants').select('updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
      onlyOpen(supabase.from('grants').select('title, eligibility_criteria, amount_min, amount_max'), now),
    ]);
    if (latest.error || open.error) return null;
    const updatedAt = (latest.data as { updated_at?: string | null } | null)?.updated_at;
    if (!updatedAt || Number.isNaN(new Date(updatedAt).getTime()) || !Array.isArray(open.data)) return null;
    // The last check is the fresher news: a day without a change is not a day without a check.
    return { updatedAt: checkedAt ?? updatedAt, openCount: (open.data as CandidateFields[]).filter(isCompanyCall).length };
  } catch {
    return null;
  }
}

/**
 * When the list was last compared with the source successfully (public.grants_checked_at, round 12-10, C1), or null
 * when unknown. Unlike `updatedAt` above it moves on a day without any change too: "adat frissítve".
 */
export async function fetchGrantsCheckedAt(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('grants_checked_at');
    return !error && typeof data === 'string' && !Number.isNaN(new Date(data).getTime()) ? data : null;
  } catch {
    return null;
  }
}
