// The reason that rules the company out, for a screen that knows only the match (an action plan), round 12-10 (C3).
import { storedAsExcluded } from './awaitingScore';
import { callTexts, loadCallTexts } from './callTexts';
import { callTextSource } from './eligibilityData';
import { grantEligibility, type GrantEligibility } from './matchExclusion';
import { supabase } from './supabase';
import type { BusinessProfile } from '../types/database';

/** The sentence with the day of its source, where it stands alone. */
export const reasonWithSource = (e: GrantEligibility): string => `${e.text}. ${callTextSource(e.call)}.`;

interface MatchRow {
  match_score: number;
  match_reasoning: string | null;
  grants: { source_url: string | null } | null;
}

/**
 * Why the company is surely ruled out of this match's call, or null. Checked against the profile as it is now; without
 * the rules the last search's answer stands. A failed read is null too: it must not stop what the user is doing.
 */
export async function exclusionReasonOfMatch(matchId: string, profile: BusinessProfile): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('grant_matches').select('match_score, match_reasoning, grants(source_url)').eq('id', matchId).maybeSingle();
    if (error || !data) return null;
    const match = data as unknown as MatchRow;
    if (callTexts().length === 0) await loadCallTexts();
    const e = match.grants ? grantEligibility(match.grants, callTexts(), profile) : null;
    if (e) return e.verdict === 'excluded' ? reasonWithSource(e) : null;
    return storedAsExcluded(match) ? match.match_reasoning : null;
  } catch {
    return null;
  }
}
