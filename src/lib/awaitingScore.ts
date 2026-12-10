// A grant the last search excluded is stored with 0 points and the reason in place of the AI's text (matching.ts). Once
// the user corrects the value behind it, nothing excludes it, and it has no score either until the next search: it stays
// on the list and says so, instead of vanishing as a 0% match. Pure module.
import { callTextOf, type CallText } from './eligibility';

interface Stored {
  match_score: number;
  match_reasoning?: string | null;
}

export const AWAITS_SCORE = 'Az egyezést a következő keresés számolja ki.';

/** The search stored it as excluded: neither its score nor its text came from the AI. */
export function storedAsExcluded(m: Stored): boolean {
  return m.match_score === 0 && !!m.match_reasoning?.startsWith('Kizáró ok:');
}

/**
 * Marks the matches that wait for their first score. Only where the rules could be checked again: without them the stored
 * reason may still hold, and the match stays hidden as weak.
 */
export function withAwaiting<T extends Stored & { exclusion_reason?: string | null; grants?: { source_url?: string | null } | null }>(
  rows: readonly T[],
  calls: readonly CallText[],
): (T & { awaits_score?: boolean })[] {
  return rows.map((m) => (!m.exclusion_reason && storedAsExcluded(m) && m.grants && callTextOf(m.grants, calls) ? { ...m, awaits_score: true } : m));
}
