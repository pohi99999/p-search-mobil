// The submission windows' one rule (round 12-10, C1 and Marveen 11336), for the app and the Edge Functions alike:
// src/lib/submissionWindow.ts and supabase/functions/_shared/submission-window.ts are the same file, pinned by a test.
// No imports here.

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

interface Dated {
  deadline: string | null;
  deadline_changed_at?: string | null;
}

const time = (iso: string) => new Date(iso).getTime();

/**
 * When the call can be submitted, from its windows. They are not used, and the one deadline stays, when the call has
 * none, when all of them have passed, or when the source moved the deadline after the text was read: then the row kept
 * by hand is out of date, the deadline loaded every day is not.
 */
export function windowState(code: string | null, grant: Dated, windows: readonly GrantWindow[], now: Date): SubmissionState {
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
