// Submission windows of a call (round 12-10, C1). GINOP Plusz 2.1.3 said "145 nap" while its open window closes on
// 2027-02-02 and the next one opens on 04-02; the JTF KKV loan opens on 2027-02-01 and looked open. The windows come
// from public.grant_windows, a small table kept by hand from the calls' text; a call without one keeps its deadline.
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

/** Every window; [] when the read fails (an older database has no such table): the calls keep their one deadline. */
export async function fetchGrantWindows(): Promise<GrantWindow[]> {
  try {
    const { data, error } = await supabase
      .from('grant_windows')
      .select('call_code, label, opens_at, closes_at, amount_min, amount_max, checked_on');
    return error || !data ? [] : (data as GrantWindow[]);
  } catch {
    return [];
  }
}
