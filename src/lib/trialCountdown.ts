// The 14-day Pro trial's countdown (P-Search, Péter 20014 / Marveen 10523, feature 1). Pure: the screens give the
// billing state and the clock. The end moment always comes from the server (profiles.trial_ends_at, via
// BillingContext); nothing here guesses it.
import type { TrialState } from '../context/BillingContext';

const DAY_MS = 24 * 60 * 60 * 1000;
/** From this many days left the card offers Pro ("a végén a Pro-ra hívó gombbal"). */
export const TRIAL_SOON_DAYS = 3;
/** How long after the end the "trial is over" card stays on the home screen. */
export const TRIAL_ENDED_SHOW_DAYS = 7;

export type TrialCountdown =
  | { state: 'running'; daysLeft: number; soon: boolean; title: string; detail: string }
  | { state: 'ended'; title: string; detail: string };

const p2 = (n: number) => String(n).padStart(2, '0');
/** "2026. 12. 17. 15:30": on the device's clock, with the time, as the paywall writes it. */
const at = (d: Date) => `${d.getFullYear()}. ${p2(d.getMonth() + 1)}. ${p2(d.getDate())}. ${p2(d.getHours())}:${p2(d.getMinutes())}`;

/**
 * What the countdown says, or null when it says nothing:
 * - a purchase (subscribed) needs no countdown;
 * - no trial was ever started (endsAt null);
 * - the trial ended more than TRIAL_ENDED_SHOW_DAYS ago.
 * The count is the started 24-hour periods left (ceil): right after the start it reads "még 14 nap", with 2 days
 * and 1 hour left "még 3 nap". The last 24 hours read "ma véget ér", with the time.
 */
export function trialCountdown(
  trial: Pick<TrialState, 'endsAt'> | null | undefined,
  subscribed: boolean | undefined,
  now: number = Date.now()
): TrialCountdown | null {
  // A billing state without a trial (still loading, or an older mock) says nothing.
  if (subscribed || !trial?.endsAt) return null;
  const end = trial.endsAt.getTime();
  if (Number.isNaN(end)) return null;
  const left = end - now;
  if (left > 0) {
    const daysLeft = Math.ceil(left / DAY_MS);
    const soon = daysLeft <= TRIAL_SOON_DAYS;
    const endsAt = at(trial.endsAt);
    if (left <= DAY_MS) {
      // Ellenőr 10542: the last 24 hours can end tomorrow (e.g. 02:15), so "Ma" only when the end is on today's date.
      const sameDay = new Date(end).toDateString() === new Date(now).toDateString();
      const title = sameDay ? 'Ma véget ér a Pro-próbád' : 'Holnap véget ér a Pro-próbád';
      return { state: 'running', daysLeft, soon: true, title, detail: `${endsAt}-kor ér véget.` };
    }
    return { state: 'running', daysLeft, soon, title: `Még ${daysLeft} nap a Pro-próbádból`, detail: `${endsAt}-ig tart.` };
  }
  if (now - end <= TRIAL_ENDED_SHOW_DAYS * DAY_MS) {
    return { state: 'ended', title: 'Véget ért a Pro-próbád', detail: 'Az ingyenes csomag maradt. A Pro-hoz fizess elő.' };
  }
  return null;
}

/** The Settings Pro row's subtitle while the trial runs (null: keep the usual text). */
export function trialSettingsLine(
  trial: Pick<TrialState, 'endsAt'> | null | undefined,
  subscribed: boolean | undefined,
  now: number = Date.now()
): string | null {
  const c = trialCountdown(trial, subscribed, now);
  if (!c || c.state !== 'running') return null;
  return `${c.title} (${c.detail.replace(/\.$/, '')}). Csomagok és visszaállítás.`;
}
