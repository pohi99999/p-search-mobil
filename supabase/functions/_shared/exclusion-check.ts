import { type EligibilityProfile, exclusionReason } from './eligibility.ts';
import { budapestDay, grantAnswer, loadCallTexts } from './eligibility-answer.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type ExclusionCheck = (grant: { source_url?: string | null }) => string | null;
/** The quick check of the app answers the conditions of this call. */
export type ReadCheck = (grant: { source_url?: string | null }) => boolean;

const NOTHING: { exclusion: ExclusionCheck; read: ReadCheck } = { exclusion: () => null, read: () => false };

/**
 * The reason that surely rules this company out of a grant, in words (round 12-10, C3), or null; and whether the quick
 * check answers the conditions of that grant at all. Read apart from the rest of the search, and any failure (a database
 * older than 20261210180000 too) means that nothing is excluded and nothing was read: the search then runs as before.
 */
export async function loadEligibilityCheck(supabase: SupabaseClient, businessProfileId: string, now: Date = new Date()): Promise<typeof NOTHING> {
  try {
    const [profile, calls] = await Promise.all([
      supabase
        .from('business_profiles')
        .select('avg_headcount, employee_count, closed_years, closed_years_on, project_county, company_size, legal_form, yearly_revenue, net_revenue, operating_result, equity')
        .eq('id', businessProfileId)
        .single(),
      loadCallTexts(supabase),
    ]);
    if (profile.error || !profile.data || !calls) {
      console.warn('A kizáró okok nem olvashatók, a keresés nélkülük megy tovább:', profile.error?.code);
      return NOTHING;
    }
    const today = budapestDay(now);
    return {
      exclusion: (grant) => exclusionReason(grant, calls, profile.data as EligibilityProfile, today),
      read: (grant) => grantAnswer(grant, calls, profile.data as EligibilityProfile, now).verdict !== null,
    };
  } catch (err) {
    console.warn('A kizáró okok nem olvashatók, a keresés nélkülük megy tovább:', err instanceof Error ? err.name : 'hiba');
    return NOTHING;
  }
}
