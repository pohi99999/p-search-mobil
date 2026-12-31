import { useCallback, useEffect, useState } from 'react';
import type { CallText } from '../lib/eligibility';
import { fetchCallTexts, fetchMatchGrants } from '../lib/eligibilityData';
import { grantEligibility, type GrantEligibility } from '../lib/matchExclusion';
import type { BusinessProfile } from '../types/database';

/**
 * The quick check for saved action plans (round 12-10, C3; Marveen 11394): a plan made before the check, or before the
 * profile changed, does not know that its call rules the company out. Worked out from the profile as it is now, on the
 * screen only: the saved plan is not touched.
 *
 * Returns the check of one plan by its match; null while loading, when a read fails, and for a call we have not read.
 */
export function usePlanEligibility(
  plans: readonly { match_id: string | null }[],
  profile: BusinessProfile | null | undefined,
): (matchId: string | null) => GrantEligibility | null {
  const [read, setRead] = useState<{ calls: CallText[]; grants: Record<string, { source_url: string | null }> } | null>(null);
  // The plans are a new array after every finished step; the same matches are not read again.
  const key = [...new Set(plans.map((p) => p.match_id).filter((id) => !!id))].sort().join(',');

  useEffect(() => {
    if (!key) return;
    let current = true;
    void Promise.all([fetchCallTexts(), fetchMatchGrants(key.split(','))]).then(([calls, grants]) => {
      if (current) setRead({ calls: calls ?? [], grants });
    });
    return () => {
      current = false;
    };
  }, [key]);

  return useCallback(
    (matchId) => {
      const grant = matchId ? read?.grants[matchId] : undefined;
      return read && grant && profile ? grantEligibility(grant, read.calls, profile) : null;
    },
    [read, profile],
  );
}
