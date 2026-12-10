// "B) Idővonal" (Péter 20098, 12-05): the home list as a deadline timeline, and the short amount of its cards.
import { formatDeadline, type DeadlineInfo } from './deadline';
import { PLACEHOLDER_MIN_FT, PROGRAMME_BUDGET_FT } from './grantAmount';
import type { MatchWithGrant } from '../hooks/useHomeData';

export type TimelineGroup = 'urgent' | 'months' | 'later' | 'none' | 'expired' | 'excluded';

/** The groups' days: urgent within 30 days, then up to 90 days ("1-3 hónap"), then later. */
export const URGENT_DAYS = 30;
export const MONTHS_DAYS = 90;

export const TIMELINE_LABELS: Record<TimelineGroup, string> = {
  urgent: 'Sürgős · 30 napon belül',
  months: '1–3 hónap',
  later: 'Később',
  none: 'Határidő nélkül',
  expired: 'Lejárt',
  excluded: 'Kizáró ok miatt a végén',
};

export function timelineGroupOf(info: DeadlineInfo): TimelineGroup {
  if (info.tone === 'expired') return 'expired';
  if (info.daysLeft === undefined) return 'none';
  if (info.daysLeft <= URGENT_DAYS) return 'urgent';
  if (info.daysLeft <= MONTHS_DAYS) return 'months';
  return 'later';
}

export function timelineGroup(m: MatchWithGrant, now: Date = new Date()): TimelineGroup {
  // Last on the list whatever their deadline is (matchExclusion), so they are one group, not a second "Sürgős".
  if (m.exclusion_reason) return 'excluded';
  return timelineGroupOf(formatDeadline(m.grants?.deadline, now));
}

/** The group header to show before `item` in a deadline-sorted list, or null when it continues the group of `prev`. */
export function groupHeaderFor(item: MatchWithGrant, prev: MatchWithGrant | undefined, now: Date = new Date()): TimelineGroup | null {
  const g = timelineGroup(item, now);
  return !prev || timelineGroup(prev, now) !== g ? g : null;
}

type Unit = { div: number; short: string; spoken: string };
const UNITS: Unit[] = [
  { div: 1e9, short: 'Mrd', spoken: 'milliárd' },
  { div: 1e6, short: 'M', spoken: 'millió' },
  { div: 1e3, short: 'ezer', spoken: 'ezer' },
];

function unitOf(n: number): Unit | null {
  return UNITS.find((u) => n >= u.div) ?? null;
}

/** "2,5" / "25" / "138,9": at most one decimal, a decimal comma, no trailing ",0". */
function num(n: number): string {
  const r = Math.round(n * 10) / 10;
  return String(r).replace('.', ',');
}

function part(n: number, u: Unit | null): string {
  return u ? num(n / u.div) : String(Math.round(n));
}

export interface ShortAmount {
  /** On the card: "5–25 M Ft", "max. 150 M Ft", "keret 138,9 Mrd Ft". */
  text: string;
  /** For the screen reader: "5–25 millió forint" (an "M" is not read as millió). */
  spoken: string;
}

/**
 * The card's short amount, with the honesty rules of formatGrantAmount (card 378073ce): a 1 Ft minimum is a
 * placeholder, a maximum above PROGRAMME_BUDGET_FT is the programme's budget, not what one company can get. The exact
 * numbers stay on the detail view. Null when there is nothing honest to say.
 */
export function shortAmount(amountMin: number | null | undefined, amountMax: number | null | undefined): ShortAmount | null {
  const min = typeof amountMin === 'number' && amountMin > PLACEHOLDER_MIN_FT ? amountMin : null;
  const max = typeof amountMax === 'number' && amountMax > 0 ? amountMax : null;
  const one = (n: number) => {
    const u = unitOf(n);
    return { text: `${part(n, u)}${u ? ` ${u.short}` : ''} Ft`, spoken: `${part(n, u)}${u ? ` ${u.spoken}` : ''} forint` };
  };
  if (max != null && max > PROGRAMME_BUDGET_FT) {
    const b = one(max);
    return { text: `keret ${b.text}`, spoken: `keretösszeg ${b.spoken}` };
  }
  if (min != null && max != null && min !== max) {
    const um = unitOf(min), ux = unitOf(max);
    if (um === ux) {
      const u = ux;
      return {
        text: `${part(min, u)}–${part(max, u)}${u ? ` ${u.short}` : ''} Ft`,
        spoken: `${part(min, u)}–${part(max, u)}${u ? ` ${u.spoken}` : ''} forint`,
      };
    }
    const a = one(min), b = one(max);
    return { text: `${a.text} – ${b.text}`, spoken: `${a.spoken} – ${b.spoken}` };
  }
  if (max != null) {
    const b = one(max);
    return min === max ? b : { text: `max. ${b.text}`, spoken: `legfeljebb ${b.spoken}` };
  }
  if (min != null) {
    const a = one(min);
    return { text: `min. ${a.text}`, spoken: `legalább ${a.spoken}` };
  }
  return null;
}
