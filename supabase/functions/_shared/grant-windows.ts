// The submission windows for the Edge Functions (Marveen 11336). The search, the action plan, the reminder and the
// weekly e-mail read grants.deadline, the last day of the LAST window: for GINOP Plusz 2.1.3 that is 2027-05-04, while
// the open window closes on 2027-02-02. The rule itself is the app's (submission-window.ts).
import { callCodeOf } from './eligibility.ts';
import { type GrantWindow, windowState } from './submission-window.ts';

export type { GrantWindow };

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

interface GrantLike {
  source_url?: string | null;
  deadline?: string | null;
  amount_min?: number | null;
  amount_max?: number | null;
}

/**
 * The windows that still hold: one read before the source moved the call's deadline is out of date and left out. Any
 * failure (a database older than 20261210170000 too) gives none, and the caller works with the one deadline as before.
 */
export async function loadGrantWindows(supabase: SupabaseClient): Promise<GrantWindow[]> {
  const none = (why?: string): GrantWindow[] => {
    console.warn('A beadási szakaszok nem olvashatók, marad a kiírás egy határideje:', why);
    return [];
  };
  try {
    const { data, error } = await supabase
      .from('grant_windows')
      .select('call_code, label, opens_at, closes_at, amount_min, amount_max, checked_on');
    if (error || !data) return none(error?.code);
    const windows = data as GrantWindow[];
    if (windows.length === 0) return [];

    const earliest = windows.map((w) => w.checked_on).sort()[0];
    const moved = await supabase.from('grants').select('source_url, deadline_changed_at').gt('deadline_changed_at', earliest);
    if (moved.error || !moved.data) return none(moved.error?.code);
    const movedAt = new Map<string | null, number>();
    for (const g of moved.data as { source_url: string | null; deadline_changed_at: string }[]) {
      const code = callCodeOf(g.source_url);
      movedAt.set(code, Math.max(movedAt.get(code) ?? 0, new Date(g.deadline_changed_at).getTime()));
    }
    return windows.filter((w) => !(movedAt.get(w.call_code)! > new Date(w.checked_on).getTime()));
  } catch (err) {
    return none(err instanceof Error ? err.name : 'hiba');
  }
}

/**
 * The grant with the closing that counts now as its deadline, the opening while it cannot be submitted yet, and the
 * window's own amounts (both or neither). Without a window it is the same grant, with opens_at null.
 */
export function withGrantWindow<G extends GrantLike>(grant: G, windows: readonly GrantWindow[], now: Date = new Date()): G & { opens_at: string | null } {
  const { opensAt, closesAt, window } = windowState(callCodeOf(grant.source_url), { deadline: grant.deadline ?? null }, windows, now);
  if (!window) return { ...grant, opens_at: null };
  const amounts = window.amount_min !== null || window.amount_max !== null ? { amount_min: window.amount_min, amount_max: window.amount_max } : {};
  return { ...grant, ...amounts, deadline: closesAt, opens_at: opensAt };
}
