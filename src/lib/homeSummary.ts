// The home screen's summary and status texts ("B) Idővonal", Péter 20098, 12-05). Every number comes from data the
// app already reads: the open grants (grantFreshness), the fresh matches, their deadlines, the trial's end.
import { formatDeadline } from './deadline';
import type { MatchWithGrant } from '../hooks/useHomeData';

const MONTHS = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];

/** "dec. 3." (the Hungarian short date, without the year; fixed, not the engine's locale data). */
export function shortDay(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : `${MONTHS[d.getMonth()]} ${d.getDate()}.`;
}

/** Days to the nearest deadline among the matches that have one still open; null when none has. */
export function nearestDeadlineDays(matches: MatchWithGrant[], now: Date = new Date()): number | null {
  let best: number | null = null;
  for (const m of matches) {
    const d = formatDeadline(m.grants?.deadline, now).daysLeft;
    if (d !== undefined && (best === null || d < best)) best = d;
  }
  return best;
}

/** "A legközelebbi határidő 9 nap múlva jár le." / "... ma jár le." */
export function nearestLine(days: number): string {
  return days === 0 ? 'A legközelebbi határidő ma jár le.' : `A legközelebbi határidő ${days} nap múlva jár le.`;
}

// The same in the few words that fit on one line of a small phone at a large font.
export function nearestShort(days: number): string {
  return `Legközelebbi határidő: ${days === 0 ? 'ma' : `${days} nap`}`;
}
