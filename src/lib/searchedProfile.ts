// P-Search round 12-31 (Stratéga 2, Marveen 15429): were the matches on the list scored from the company's present data?
// The row's updated_at alone does not tell: every answer of the quick check moves it too, and the app applies those to the
// list at once, without a search (matchExclusion.ts). So a fingerprint of what the scoring reads is kept with the search.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BusinessProfile } from '../types/database';
import { profileRevenue } from './profileCompleteness';
import { supabase } from './supabase';

/** What buildProfileText puts before the model (supabase/functions/_shared/matching.ts); a test pins the two together. */
export const SCORED_COLUMNS = 'company_name, industry_code, employee_count, yearly_revenue, net_revenue, ebitda, equity, goals';
type ScoredProfile = Pick<BusinessProfile, 'company_name' | 'industry_code' | 'employee_count' | 'yearly_revenue' | 'net_revenue' | 'ebitda' | 'equity' | 'goals'>;

/** The search the list is from (profiles.last_scan_at) and the fingerprint of the company data it read. */
export interface Searched {
  scanAt: string;
  key: string;
}

/** A short fingerprint (FNV-1a), so no company data is left on the device. An empty text and "not given" are the same. */
export function scoredKey(p: ScoredProfile): string {
  const text = JSON.stringify(
    [p.company_name, p.industry_code, p.employee_count, profileRevenue(p), p.ebitda, p.equity, p.goals].map((v) => String(v ?? '').trim()),
  );
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16);
}

const time = (iso: string) => new Date(iso).getTime();

/** Nothing in the row was written since that search. */
export const untouchedSince = (profile: Pick<BusinessProfile, 'updated_at'>, scanAt: string): boolean => time(profile.updated_at) <= time(scanAt);

/**
 * Do the matches come from older company data? With the search's own fingerprint: did anything it read change. Without it
 * (a search of another device, changed before this one saw it) the two times decide. `searched` undefined = not read yet.
 */
export function resultsOutdated(profile: (ScoredProfile & Pick<BusinessProfile, 'updated_at'>) | null, lastScanAt: string | null | undefined, searched: Searched | null | undefined): boolean {
  if (!profile || !lastScanAt || searched === undefined) return false;
  if (searched?.scanAt === lastScanAt) return searched.key !== scoredKey(profile);
  return time(profile.updated_at) > time(lastScanAt);
}

export const searchedKeyOf = (businessId: string) => `@p-search/searched-with/${businessId}`;

export async function readSearched(businessId: string): Promise<Searched | null> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(searchedKeyOf(businessId))) ?? 'null');
    const s = parsed as Partial<Searched> | null;
    return typeof s?.scanAt === 'string' && typeof s.key === 'string' ? { scanAt: s.scanAt, key: s.key } : null;
  } catch {
    return null;
  }
}

export async function storeSearched(businessId: string, searched: Searched): Promise<void> {
  try {
    await AsyncStorage.setItem(searchedKeyOf(businessId), JSON.stringify(searched));
  } catch {
    // Not fatal: the next start of the app decides by the two times.
  }
}

/** The fingerprint of the stored row, read as a search starts: the screen's own copy may be older than what the search reads. */
export async function fetchScoredKey(businessId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('business_profiles').select(SCORED_COLUMNS).eq('id', businessId).maybeSingle();
    return error || !data ? null : scoredKey(data as unknown as ScoredProfile);
  } catch {
    return null;
  }
}
