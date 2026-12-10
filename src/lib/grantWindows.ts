// Submission windows of a call (round 12-10, C1). GINOP Plusz 2.1.3 said "145 nap" while its open window closes on
// 2027-02-02 and the next one opens on 04-02; the JTF KKV loan opens on 2027-02-01 and looked open. The windows come
// from public.grant_windows, a small table kept by hand from the calls' text; a call without one keeps its deadline.
import { supabase } from './supabase';

export interface GrantWindow {
  call_code: string;
  label: string;
  /** null = the call text does not name the day. */
  opens_at: string | null;
  /** The last moment to submit. */
  closes_at: string;
  amount_min: number | null;
  amount_max: number | null;
  /** "YYYY-MM-DD": when the call text was read. */
  checked_on: string;
}

export interface SubmissionState {
  /** 'open': can be submitted now; 'opens_later': only from `opensAt`. Without windows every call is 'open', as before. */
  state: 'open' | 'opens_later';
  /** Set only for 'opens_later'. */
  opensAt: string | null;
  /** The closing that counts now: of the open window, else of the next one, else the call's one deadline. */
  closesAt: string | null;
  /** The opening of the window after the open one, when there is one. */
  nextOpensAt: string | null;
  /** The window `closesAt` belongs to; null = the call's one deadline. Its amounts are newer than the grant's. */
  window: GrantWindow | null;
}

interface GrantLike {
  source_url?: string | null;
  deadline: string | null;
  deadline_changed_at?: string | null;
}

/** The call code in a palyazat.gov.hu link ("…redirect?program=…&op=…&code=DIMOP_PLUSZ-1.2.3%2FA-24"), or null. */
export function callCodeOf(sourceUrl: string | null | undefined): string | null {
  const raw = sourceUrl?.match(/^https:\/\/www\.palyazat\.gov\.hu\/palyazatok\/redirect\?(?:.*&)?code=([^&#]+)/)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

const time = (iso: string) => new Date(iso).getTime();

/**
 * When the call can be submitted, from its windows. They are not used, and the one deadline stays, when the call has
 * none, when all of them have passed, or when the source moved the deadline after the text was read: then the row kept
 * by hand is out of date, the deadline loaded every day is not.
 */
export function submissionState(grant: GrantLike, windows: readonly GrantWindow[], now: Date = new Date()): SubmissionState {
  const code = callCodeOf(grant.source_url);
  const changed = grant.deadline_changed_at ? time(grant.deadline_changed_at) : null;
  const left = windows
    .filter((w) => code !== null && w.call_code === code && time(w.closes_at) >= now.getTime() && (changed === null || time(w.checked_on) >= changed))
    .sort((a, b) => time(a.closes_at) - time(b.closes_at));
  const isOpen = (w: GrantWindow) => w.opens_at === null || time(w.opens_at) <= now.getTime();
  const open = left.find(isOpen) ?? null;
  const next = left.filter((w) => !isOpen(w)).sort((a, b) => time(a.opens_at!) - time(b.opens_at!))[0] ?? null;
  if (open) return { state: 'open', opensAt: null, closesAt: open.closes_at, nextOpensAt: next?.opens_at ?? null, window: open };
  if (next) return { state: 'opens_later', opensAt: next.opens_at, closesAt: next.closes_at, nextOpensAt: null, window: next };
  return { state: 'open', opensAt: null, closesAt: grant.deadline, nextOpensAt: null, window: null };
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
