// Reminder e-mails (P-Search round 12-09, proposal 2: Péter 20014 via Marveen 10522): a followed grant's deadline
// 14 and 3 days before, and the end of a running Pro trial 2 days before. Built on the weekly digest: the same
// opt-in (profiles.weekly_digest), sender, allowlist and one-click unsubscribe.
// Pure module: which reminders are due, their keys and their text. The handler (reminders-handler.ts) does the I/O.
import { candidateVerdict } from './candidate-filter.ts';
import { DIGEST_TIMEZONE, isOpenGrant, nextDate, type DigestGrant } from './digest.ts';
import { FREE_DAILY_CHAT_CAP, FREE_DAILY_SEARCH_CAP } from './entitlement.ts';
import { formatDeadlineHu } from './grant-text.ts';

/** A followed grant's deadline: the first reminder this many days before, the second one at most this many. */
export const DEADLINE_FIRST_DAYS = 14;
export const DEADLINE_LAST_DAYS = 3;
/** A running trial: the reminder at most this many days before it ends. */
export const TRIAL_END_DAYS = 2;
/** Followed grants a free account may have (client side, Péter 17591). */
export const FREE_FOLLOW_LIMIT = 3;

export type ReminderKind = 'deadline_14' | 'deadline_3' | 'trial_end';

export interface ReminderItem {
  kind: ReminderKind;
  /** What the reminder is about: "<grant id>:<deadline day>", "<grant id>:opens:<opening day>" or "<trial end day>". A moved deadline is a new ref. */
  ref: string;
  /** Calendar days left in Budapest (0 = today). */
  daysLeft: number;
  grant?: DigestGrant;
  /** The trial's end (timestamptz), for trial_end. */
  trialEndsAt?: string;
}

export interface ReminderProfile {
  subscription_tier: string | null;
  trial_ends_at: string | null;
}

/** "YYYY-MM-DD" of an instant in Budapest. */
export function budapestDay(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DIGEST_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Calendar days from one "YYYY-MM-DD" to another. */
export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86400000);
}

export const reminderKey = (item: Pick<ReminderItem, 'kind' | 'ref'>): string => `${item.kind}:${item.ref}`;

/**
 * The deadline reminders due today for the followed grants. The 14-day one goes once the deadline is within 14 days
 * (so a grant followed 10 days before still gets one), the 3-day one once it is within 3; whichever applies today, not
 * both on the same day. Only open grants the digest would also show (financial, not closed at the source); each
 * (kind, grant, day) at most once, by `sent` (reminderKey values already sent). Nearest first.
 * A call that cannot be submitted yet (between two windows, or before the first) is reminded of its opening instead,
 * in the same two steps; the stored kind stays, because the table accepts only these, and the ref tells them apart.
 */
export function deadlineReminders(followed: DigestGrant[], sent: Set<string>, now: Date): ReminderItem[] {
  const today = budapestDay(now);
  const seen = new Set<string>();
  const items: ReminderItem[] = [];
  for (const g of followed) {
    const date = g && nextDate(g);
    if (!date || seen.has(g.id) || !isOpenGrant(g, now) || !candidateVerdict(g).keep) continue;
    seen.add(g.id);
    const at = new Date(date);
    if (Number.isNaN(at.getTime())) continue;
    const day = budapestDay(at);
    const daysLeft = daysBetween(today, day);
    if (daysLeft < 0 || daysLeft > DEADLINE_FIRST_DAYS) continue;
    const kind: ReminderKind = daysLeft <= DEADLINE_LAST_DAYS ? 'deadline_3' : 'deadline_14';
    const item: ReminderItem = { kind, ref: `${g.id}:${g.opens_at ? 'opens:' : ''}${day}`, daysLeft, grant: g };
    if (!sent.has(reminderKey(item))) items.push(item);
  }
  return items.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** The trial-end reminder due today: a running trial (not a paying Pro) ending within TRIAL_END_DAYS, once per end day. */
export function trialReminder(profile: ReminderProfile, sent: Set<string>, now: Date): ReminderItem | null {
  if (profile.subscription_tier === 'pro' || !profile.trial_ends_at) return null;
  const ends = new Date(profile.trial_ends_at);
  if (Number.isNaN(ends.getTime()) || ends.getTime() <= now.getTime()) return null;
  const daysLeft = daysBetween(budapestDay(now), budapestDay(ends));
  if (daysLeft > TRIAL_END_DAYS) return null;
  const item: ReminderItem = { kind: 'trial_end', ref: budapestDay(ends), daysLeft, trialEndsAt: profile.trial_ends_at };
  return sent.has(reminderKey(item)) ? null : item;
}

/** The daily send slot: 07:xx in Budapest (pg_cron calls at 05:00 and 06:00 UTC, as the digest). */
export function isReminderSlot(now: Date): boolean {
  const hour = +new Intl.DateTimeFormat('en-US', { timeZone: DIGEST_TIMEZONE, hourCycle: 'h23', hour: '2-digit' }).format(now);
  return hour === 7;
}

// ---------------------------------------------------------------------------------------------------------------
// The text. DRAFT for Péter's approval, like the digest's: Hungarian, no em dash, no promise beyond what the app does.

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const when = (daysLeft: number): string => (daysLeft === 0 ? 'ma' : `${daysLeft} nap múlva`);

const isOpening = (i: ReminderItem): boolean => !!i.grant?.opens_at;

export function reminderSubject(items: ReminderItem[]): string {
  const deadlines = items.filter((i) => i.kind !== 'trial_end');
  const trial = items.find((i) => i.kind === 'trial_end');
  if (deadlines.length && trial) return 'P-Search: határidő-emlékeztető';
  if (trial) return `P-Search: ${when(trial.daysLeft)} lejár a Pro-próbád`;
  if (deadlines.length === 1) {
    return isOpening(deadlines[0])
      ? `P-Search: ${when(deadlines[0].daysLeft)} megnyílik egy követett pályázat`
      : `P-Search: ${when(deadlines[0].daysLeft)} lejár egy követett pályázat határideje`;
  }
  return `P-Search: közelgő ${deadlines.some(isOpening) ? 'időpontok' : 'határidők'} a követett pályázataidnál`;
}

function deadlineLine(i: ReminderItem): string {
  const g = i.grant as DigestGrant;
  return `${g.title}: ${isOpening(i) ? 'a benyújtás kezdete' : 'beadási határidő'} ${formatDeadlineHu(nextDate(g)) ?? ''} (${i.daysLeft === 0 ? 'ma' : `még ${i.daysLeft} nap`})`;
}

function trialText(i: ReminderItem): string[] {
  return [
    `A Pro-próbád ${when(i.daysLeft)} lejár (${formatDeadlineHu(i.trialEndsAt ?? null) ?? ''}).`,
    `Utána a fiókod ingyenes marad: napi ${FREE_DAILY_SEARCH_CAP} keresés, napi ${FREE_DAILY_CHAT_CAP} Copilot-üzenet, heti automatikus keresés és legfeljebb ${FREE_FOLLOW_LIMIT} követett pályázat.`,
    'Az akcióterv, a dokumentumkészítés, a korlátlan és a napi automatikus keresés a Pro része. Ha folytatnád, az előfizetést az appban tudod elindítani.',
  ];
}

export interface ReminderRenderInput {
  companyName: string | null;
  items: ReminderItem[];
  appUrl: string;
  unsubscribeUrl: string;
}

export function renderReminder(input: ReminderRenderInput): { subject: string; text: string; html: string } {
  const { companyName, items, appUrl, unsubscribeUrl } = input;
  const greeting = companyName ? `Kedves ${companyName} csapata!` : 'Szia!';
  const deadlines = items.filter((i) => i.kind !== 'trial_end');
  const trial = items.find((i) => i.kind === 'trial_end');

  const text: string[] = [greeting, ''];
  const html: string[] = [`<p>${escapeHtml(greeting)}</p>`];
  if (deadlines.length) {
    const head = deadlines.some(isOpening)
      ? deadlines.length === 1 ? 'Hamarosan beadható egy követett pályázatod:' : 'Közelgő időpontok a követett pályázataidnál:'
      : deadlines.length === 1 ? 'Közeleg egy követett pályázatod határideje:' : 'Közelegnek a követett pályázataid határidői:';
    text.push(head, ...deadlines.map((i) => `- ${deadlineLine(i)}`), '');
    html.push(`<p><strong>${escapeHtml(head)}</strong></p>`, `<ul>${deadlines.map((i) => `<li>${escapeHtml(deadlineLine(i))}</li>`).join('')}</ul>`);
  }
  if (trial) {
    const lines = trialText(trial);
    text.push(...lines, '');
    html.push(...lines.map((l) => `<p>${escapeHtml(l)}</p>`));
  }
  const note = 'A P-Search összefoglalja a kiírások adatait, de a beadás előtt mindig a hivatalos kiírás a mérvadó.';
  const why = 'Ezt a levelet azért kapod, mert a P-Searchben kérted az e-mailes összefoglalót és értesítéseket.';
  text.push(`Megnyitom a P-Searchben: ${appUrl}`, '', note, '', why, `Leiratkozás egy kattintással: ${unsubscribeUrl}`);
  html.push(
    `<p><a href="${escapeHtml(appUrl)}">Megnyitom a P-Searchben</a></p>`,
    `<p style="color:#555;font-size:13px">${escapeHtml(note)}</p>`,
    `<p style="color:#555;font-size:13px">${escapeHtml(why)} <a href="${escapeHtml(unsubscribeUrl)}">Leiratkozás</a></p>`,
  );
  return { subject: reminderSubject(items), text: text.join('\n'), html: `<!doctype html><html lang="hu"><body>${html.join('')}</body></html>` };
}
