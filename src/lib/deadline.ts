// Card [A] (review 2026-10-25): the grant's submission deadline was in the data (grants.deadline,
// timestamptz) but never on screen, and 10 of the 63 live grants had already expired.

/** Fewer days left than this marks the deadline as close. */
export const DEADLINE_SOON_DAYS = 14;

export type DeadlineTone = 'expired' | 'soon' | 'normal' | 'unknown';

export interface DeadlineInfo {
  tone: DeadlineTone;
  /** The line on the card, e.g. "Beadás: 2026. 11. 30. (még 36 nap)". */
  label: string;
  /** The deadline's day ("2026. 11. 30."), when there is one. */
  date?: string;
  /** Calendar days left (0 = today), when the deadline has not passed. */
  daysLeft?: number;
  // Set while the call cannot be submitted yet (grantSchedule.grantDeadline): "2027. 02. 01." and "febr. 1.".
  opens?: { date: string; short: string };
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Calendar days from today to the deadline's day, in the device's time zone (0 = today). */
function calendarDaysUntil(deadline: Date, now: Date): number {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOfDay(deadline) - startOfDay(now)) / MS_PER_DAY);
}

export function formatDeadline(deadline: string | null | undefined, now: Date = new Date()): DeadlineInfo {
  const date = deadline ? new Date(deadline) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return { tone: 'unknown', label: 'Beadási határidő: nincs megadva' };
  }
  const day = date.toLocaleDateString('hu-HU');
  // Open through the deadline's own day, expired from the next day on: the same rule as isOpenGrant
  // in matchStatus.ts ([C]). Deadlines are mostly stored as midnight, so a moment check said
  // "Lejárt" all day on the last day while [C] still kept the grant on the list.
  const days = calendarDaysUntil(date, now);
  if (days < 0) {
    return { tone: 'expired', label: `Lejárt: ${day}`, date: day };
  }
  const left = days === 0 ? 'ma jár le' : `még ${days} nap`;
  return { tone: days < DEADLINE_SOON_DAYS ? 'soon' : 'normal', label: `Beadás: ${day} (${left})`, date: day, daysLeft: days };
}

/** The deadline value on the detail view, under the "Beadási határidő" label (texts: Stratéga, card [B]). */
export function deadlineDetailText(info: DeadlineInfo): string {
  switch (info.tone) {
    case 'unknown':
      return 'A kiírás nem ad meg határidőt.';
    case 'expired':
      return info.label;
    case 'soon':
      return info.daysLeft === 0 ? `Ma jár le: ${info.date}` : `Még ${info.daysLeft} nap: ${info.date}`;
    default:
      return info.date ?? '';
  }
}

/**
 * "B) Idővonal": the big part of a deadline on a night-blue head (details, action plan) and the line under it:
 * the days left, "ma / jár le" on the last day, "Lejárt" with the date after it; null without a deadline.
 */
export function heroDays(info: DeadlineInfo): { big: string; small: string } | null {
  if (info.tone === 'expired') return { big: 'Lejárt', small: info.date ?? '' };
  if (info.opens) return { big: info.opens.short, small: 'nyílik a beadás' };
  if (info.daysLeft === undefined) return null;
  if (info.daysLeft === 0) return { big: 'ma', small: 'jár le' };
  return { big: String(info.daysLeft), small: 'nap a beadásig' };
}
