// Submission windows of a call (round 12-10, C1). GINOP Plusz 2.1.3 said "145 nap" while its open window closes on
// 2027-02-02 and the next one opens on 04-02; the JTF KKV loan opens on 2027-02-01 and looked open. The windows come
// from public.grant_windows, a small table kept by hand from the calls' text; a call without one keeps its deadline.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { callCodeOf } from './eligibility';
import { windowState, type GrantWindow, type SubmissionState } from './submissionWindow';
import { supabase } from './supabase';

export { callCodeOf };
export type { GrantWindow, SubmissionState };

interface GrantLike {
  source_url?: string | null;
  deadline: string | null;
  deadline_changed_at?: string | null;
}

/** When the call can be submitted, from its windows (submissionWindow.ts). */
export function submissionState(grant: GrantLike, windows: readonly GrantWindow[], now: Date = new Date()): SubmissionState {
  return windowState(callCodeOf(grant.source_url), grant, windows, now);
}

/** The windows of the last good read on this device: public data of the calls, nothing of the user. */
export const WINDOWS_KEY = '@p_search_grant_windows_v1';

async function keptWindows(): Promise<GrantWindow[]> {
  try {
    const raw = await AsyncStorage.getItem(WINDOWS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((w): w is GrantWindow => typeof w?.call_code === 'string' && typeof w.closes_at === 'string' && typeof w.checked_on === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Every window. When the read fails, those of the last good read: a call's own deadline is its LAST window's closing, so
 * without them a call that closes in February said May. A kept window that has passed, or is older than a deadline the
 * source moved, is not used (windowState). [] only when nothing was ever read here: then the calls keep their one deadline.
 */
export async function fetchGrantWindows(): Promise<GrantWindow[]> {
  try {
    const { data, error } = await supabase
      .from('grant_windows')
      .select('call_code, label, opens_at, closes_at, amount_min, amount_max, checked_on');
    if (error || !data) return await keptWindows();
    const windows = data as GrantWindow[];
    void AsyncStorage.setItem(WINDOWS_KEY, JSON.stringify(windows)).catch(() => undefined);
    return windows;
  } catch {
    return keptWindows();
  }
}
