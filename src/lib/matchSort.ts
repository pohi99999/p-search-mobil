// P-Search UX round 2026-12-03 (Lumen #3): sorting and filtering the match list on the device. Pure module, so the
// list controls and their tests do not load the Supabase client.
import type { MatchWithGrant } from '../hooks/useHomeData';
import { formatDeadline } from './deadline';
import { grantKindLabel, type GrantKind } from './grantKind';
import { PLACEHOLDER_MIN_FT, PROGRAMME_BUDGET_FT } from './grantAmount';
import { excludedLast } from './matchExclusion';

/** "recommended" keeps the order the list came in (the match score order of useHomeData). */
export type MatchSort = 'recommended' | 'deadline' | 'amount';

export const SORT_LABELS: Record<MatchSort, string> = {
  recommended: 'Ajánlott',
  deadline: 'Határidő',
  amount: 'Összeg',
};

/**
 * The per-project amount a grant can give, for sorting: the maximum when it is a real per-project ceiling, else a real
 * minimum, else null. A "maximum" above PROGRAMME_BUDGET_FT is the programme's whole budget (card 378073ce), and a 1 Ft
 * minimum is a placeholder: neither says what one company can get, so neither ranks a grant high.
 */
export function perProjectAmount(m: MatchWithGrant): number | null {
  const max = m.grants?.amount_max;
  const min = m.grants?.amount_min;
  if (typeof max === 'number' && max > 0 && max <= PROGRAMME_BUDGET_FT) return max;
  if (typeof min === 'number' && min > PLACEHOLDER_MIN_FT) return min;
  return null;
}

/** Days left to the deadline (0 = today); null for no deadline, Infinity-like order for expired ones (they go last). */
function deadlineKey(m: MatchWithGrant, now: Date): number {
  const info = formatDeadline(m.grants?.deadline, now);
  if (info.tone === 'expired') return Number.MAX_SAFE_INTEGER;
  if (info.daysLeft === undefined) return Number.MAX_SAFE_INTEGER - 1;
  return info.daysLeft;
}

/** A new array in the chosen order; equal keys keep their original (recommended) order. Surely excluded ones are last in each. */
export function sortMatches(list: MatchWithGrant[], sort: MatchSort, now: Date = new Date()): MatchWithGrant[] {
  if (sort === 'recommended') return excludedLast(list);
  const indexed = list.map((m, i) => ({ m, i }));
  if (sort === 'deadline') {
    indexed.sort((a, b) => deadlineKey(a.m, now) - deadlineKey(b.m, now) || a.i - b.i);
  } else {
    // Bigger first; a grant without a per-project amount goes after every grant that has one.
    indexed.sort((a, b) => {
      const x = perProjectAmount(a.m), y = perProjectAmount(b.m);
      if (x === null && y === null) return a.i - b.i;
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x || a.i - b.i;
    });
  }
  return excludedLast(indexed.map((x) => x.m));
}

export interface KindOption {
  kind: GrantKind;
  label: string;
  count: number;
}

/** The grant kinds on the list, in the order they first appear, with their counts; unlabelled grants are not a kind. */
export function kindOptions(list: MatchWithGrant[]): KindOption[] {
  const map = new Map<GrantKind, KindOption>();
  for (const m of list) {
    const k = grantKindLabel(m.grants?.grant_type);
    if (!k) continue;
    const o = map.get(k.kind);
    if (o) o.count += 1;
    else map.set(k.kind, { kind: k.kind, label: k.label, count: 1 });
  }
  return [...map.values()];
}

/** Only the grants of one kind; null keeps every grant. */
export function filterByKind(list: MatchWithGrant[], kind: GrantKind | null): MatchWithGrant[] {
  if (kind === null) return list;
  return list.filter((m) => grantKindLabel(m.grants?.grant_type)?.kind === kind);
}
