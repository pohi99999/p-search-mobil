// The deadline-reminders Edge Function's logic (round 12-09, proposal 2), with its I/O passed in so it is tested
// without a network or a database. deadline-reminders/index.ts wires the real Supabase and Resend calls.
//
// The switches, both needed before anyone gets anything:
// - REMINDERS_ENABLED = 'true' (its own switch, so the digest and the reminders are turned on separately);
// - DIGEST_ALLOWLIST: the same list as the digest's (user ids, or '*' only after the owner's approval).
// And the user's own opt-in, profiles.weekly_digest: the reminders go to whoever asked for the e-mails, and the
// digest's one-click unsubscribe turns both off.
import { DEFAULT_APP_URL, DIGEST_FROM, isAllowed, parseAllowlist, unsubscribeToken, unsubscribeUrl, type DigestGrant } from './digest.ts';
import {
  budapestDay,
  deadlineReminders,
  isReminderSlot,
  reminderKey,
  renderReminder,
  trialReminder,
  type ReminderItem,
} from './reminders.ts';
import type { OutgoingEmail } from './weekly-digest-handler.ts';

export interface ReminderRecipient {
  id: string;
  subscription_tier: string | null;
  trial_ends_at: string | null;
}

export interface ReminderDeps {
  env: (name: string) => string | undefined;
  now: () => Date;
  /** Opted-in users (weekly_digest = true) with their tier and trial end. */
  listRecipients: () => Promise<ReminderRecipient[]>;
  getFollowed: (userId: string) => Promise<DigestGrant[]>;
  /** reminderKey() of everything already sent to the user (public.email_reminders_sent). */
  getSent: (userId: string) => Promise<Set<string>>;
  recordSent: (userId: string, items: ReminderItem[], at: string) => Promise<void>;
  getEmail: (userId: string) => Promise<string | null>;
  getCompanyName: (userId: string) => Promise<string | null>;
  send: (email: OutgoingEmail) => Promise<void>;
  log?: (line: string) => void;
}

export interface ReminderRunSummary {
  ok: true;
  skipped?: 'disabled' | 'not_send_slot';
  test: boolean;
  considered: number;
  sent: number;
  nothingDue: number;
  notAllowed: number;
  failed: number;
}

function secureCompare(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * POST, Bearer SCHEDULER_SECRET (pg_cron daily, or an operator for a test run). One e-mail per user per day with
 * everything due for them. Body `{ "test": true }`: skips the 07:00 gate, records nothing (so the real run still
 * sends), per-minute idempotency key. REMINDERS_ENABLED and the allowlist apply to test runs too.
 */
export async function handleReminders(req: Request, deps: ReminderDeps): Promise<Response> {
  const log = deps.log ?? ((l: string) => console.log(l));
  if (req.method !== 'POST') return json({ error: 'Csak POST.' }, 405);

  const expected = deps.env('SCHEDULER_SECRET');
  if (!expected) return json({ error: 'A szolgáltatás nincs konfigurálva.' }, 503);
  const presented = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!secureCompare(presented, expected)) return json({ error: 'Hozzáférés megtagadva' }, 401);

  let test = false;
  try {
    test = (await req.json())?.test === true;
  } catch {
    test = false;
  }

  const summary: ReminderRunSummary = { ok: true, test, considered: 0, sent: 0, nothingDue: 0, notAllowed: 0, failed: 0 };
  if (deps.env('REMINDERS_ENABLED') !== 'true') return json({ ...summary, skipped: 'disabled' }, 200);

  const now = deps.now();
  if (!test && !isReminderSlot(now)) return json({ ...summary, skipped: 'not_send_slot' }, 200);

  const apiKey = deps.env('RESEND_API_KEY');
  const supabaseUrl = deps.env('SUPABASE_URL');
  if (!apiKey || !supabaseUrl) return json({ error: 'A levélküldés nincs konfigurálva.' }, 503);

  const allow = parseAllowlist(deps.env('DIGEST_ALLOWLIST'));
  const appUrl = deps.env('DIGEST_APP_URL') || DEFAULT_APP_URL;
  const today = budapestDay(now);

  for (const r of await deps.listRecipients()) {
    summary.considered++;
    if (!isAllowed(allow, r.id)) {
      summary.notAllowed++;
      continue;
    }
    try {
      // fail closed: without the sent-list (table missing, read error) nothing is sent to this user
      const sent = await deps.getSent(r.id);
      const items = deadlineReminders(await deps.getFollowed(r.id), sent, now);
      const trial = trialReminder(r, sent, now);
      if (trial) items.push(trial);
      if (!items.length) {
        summary.nothingDue++;
        continue;
      }
      const email = await deps.getEmail(r.id);
      if (!email) {
        summary.failed++;
        log(`reminders user=${r.id} reason=no_email`);
        continue;
      }
      const unsub = unsubscribeUrl(supabaseUrl, r.id, await unsubscribeToken(expected, r.id));
      const content = renderReminder({ companyName: await deps.getCompanyName(r.id), items, appUrl, unsubscribeUrl: unsub });
      await deps.send({
        from: DIGEST_FROM,
        to: email,
        ...content,
        headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        idempotencyKey: test ? `reminder-test:${r.id}:${now.toISOString().slice(0, 16)}` : `reminder:${r.id}:${today}`,
      });
      if (!test) await deps.recordSent(r.id, items, now.toISOString());
      summary.sent++;
      log(`reminders user=${r.id} sent test=${test} items=${items.map(reminderKey).join(',')}`);
    } catch (err) {
      summary.failed++;
      log(`reminders user=${r.id} failed=${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return json(summary, 200);
}
