import { type CallText, type EligibilityProfile, exclusionReason } from './eligibility.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type ExclusionCheck = (grant: { source_url?: string | null }) => string | null;

/**
 * The reason that surely rules this company out of a grant, in words (round 12-10, C3), or null. Read apart from the
 * rest of the search, and any failure (a database older than 20261210180000 too) means that nothing is excluded: the
 * search then runs as before.
 */
export async function loadExclusionCheck(supabase: SupabaseClient, businessProfileId: string, now: Date = new Date()): Promise<ExclusionCheck> {
  try {
    const [profile, calls] = await Promise.all([
      supabase
        .from('business_profiles')
        .select('avg_headcount, employee_count, closed_years, closed_years_on, project_county, company_size, legal_form, yearly_revenue, net_revenue, operating_result, equity')
        .eq('id', businessProfileId)
        .single(),
      supabase
        .from('grant_call_texts')
        .select(
          'call_code, document_url, document_date, rules:grant_call_rules(condition, active, applies, min_value, accepted, refused, requirement, derived_note, undecided_note, quote, quote_page)',
        ),
    ]);
    const error = profile.error ?? calls.error;
    if (error || !profile.data || !calls.data) {
      console.warn('A kizáró okok nem olvashatók, a keresés nélkülük megy tovább:', error?.code);
      return () => null;
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest' }).format(now);
    return (grant) => exclusionReason(grant, calls.data as CallText[], profile.data as EligibilityProfile, today);
  } catch (err) {
    console.warn('A kizáró okok nem olvashatók, a keresés nélkülük megy tovább:', err instanceof Error ? err.name : 'hiba');
    return () => null;
  }
}
