import { useCallback, useEffect, useState } from 'react';
import type { BusinessProfile } from '../types/database';
import { readSearched, resultsOutdated, scoredKey, storeSearched, untouchedSince, type Searched } from '../lib/searchedProfile';

/**
 * Whether the listed matches were scored from older company data (searchedProfile.ts). `remember` is told what a search
 * started on this screen read; a search that ran elsewhere (the weekly one, another device) is noted when it is first seen.
 */
export function useSearchedProfile(profile: BusinessProfile | null, lastScanAt: string | null | undefined, searching: boolean) {
  const [known, setKnown] = useState<{ id: string; searched: Searched | null } | null>(null);
  const id = profile?.id;
  // Another company's note says nothing: until this one's is read, nothing is claimed.
  const searched = known && known.id === id ? known.searched : undefined;

  useEffect(() => {
    if (!id) return;
    let current = true;
    void readSearched(id).then((s) => {
      if (current) setKnown((k) => (k?.id === id ? k : { id, searched: s }));
    });
    return () => {
      current = false;
    };
  }, [id]);

  const remember = useCallback(
    (businessId: string, next: Searched) => storeSearched(businessId, next).then(() => setKnown({ id: businessId, searched: next })),
    [],
  );

  // Not while a search runs: the one that started it knows what it read, and tells it when it ends.
  useEffect(() => {
    if (searching || searched === undefined || !profile || !lastScanAt || searched?.scanAt === lastScanAt) return;
    if (untouchedSince(profile, lastScanAt)) void remember(profile.id, { scanAt: lastScanAt, key: scoredKey(profile) });
  }, [searching, searched, profile, lastScanAt, remember]);

  return { outdated: !searching && resultsOutdated(profile, lastScanAt, searched), remember };
}
