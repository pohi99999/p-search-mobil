// What the screens show of a call's submission windows (round 12-10, C1; the data is grantWindows.ts, Kenshin).
// Pure: withWindows.ts puts them on the grant.
import type { Grant } from '../types/database';
import { formatDeadline, type DeadlineInfo } from './deadline';
import { shortDay } from './homeSummary';

/** formatDeadline for a grant: one that cannot be submitted yet says when it opens instead of the days left. */
export function grantDeadline(grant: Grant | null | undefined, now: Date = new Date()): DeadlineInfo {
  const info = formatDeadline(grant?.deadline, now);
  const opens = grant?.opens_at ? new Date(grant.opens_at) : null;
  // A copy stored before the opening day (a followed grant, read offline) is open by now.
  if (!opens || Number.isNaN(opens.getTime()) || opens.getTime() <= now.getTime() || info.tone === 'expired') return info;
  const day = opens.toLocaleDateString('hu-HU');
  return { ...info, tone: 'normal', label: `Nyílik: ${day}`, opens: { date: day, short: shortDay(grant!.opens_at!)! } };
}

/** "Újra nyílik: 2027. 04. 02.", or null when the open window is the last one known. */
export function reopensLine(grant: Grant | null | undefined, now: Date = new Date()): string | null {
  const at = grant?.reopens_at ? new Date(grant.reopens_at) : null;
  return at && at.getTime() > now.getTime() ? `Újra nyílik: ${at.toLocaleDateString('hu-HU')}` : null;
}

/**
 * "Módosult határidő: 2026. 12. 15. helyett 2027. 01. 31.", for a followed grant whose deadline moved after the user
 * followed it; null otherwise. Someone who followed it later never saw the old day. A call with windows shows theirs,
 * and the source's one deadline is not on the screen, so its change is not either.
 */
export function deadlineChangeLine(grant: Grant | null | undefined, followedAt: string): string | null {
  if (!grant?.previous_deadline || !grant.deadline || !grant.deadline_changed_at || grant.by_window) return null;
  if (!(new Date(grant.deadline_changed_at).getTime() > new Date(followedAt).getTime())) return null;
  // A line may break between the dates, not inside one.
  const day = (iso: string) => new Date(iso).toLocaleDateString('hu-HU').replace(/ /g, '\u00a0');
  return `Módosult határidő: ${day(grant.previous_deadline)} helyett ${day(grant.deadline)}`;
}
