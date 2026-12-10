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

/** The Budapest midnight that starts `day`, as the grants table stores a deadline. */
function budapestMidnight(day: string): string {
  for (const hours of [1, 2]) {
    const at = new Date(new Date(`${day}T00:00:00Z`).getTime() - hours * 3600_000);
    if (budapestDay(at) === day && budapestDay(new Date(at.getTime() - 1)) !== day) return at.toISOString();
  }
  return `${day}T00:00:00Z`;
}

/**
 * `{ "test": true, "preview": true }` when nothing is due: a sample e-mail with made-up items (a grant 3 and 10 days
 * out, the trial ending in 2 days), built by the same functions as a real one, so the owner can see one before any
 * real reminder is due. Only in test runs, so under the switch and the allowlist, and never recorded.
 */
export const SAMPLE_NOTE = 'MINTA LEVÉL, kitalált adatokkal: a pályázatok és a próba-dátum nem valódiak.';

export function sampleReminders(now: Date): ReminderItem[] {
  const dayIn = (n: number) => budapestDay(new Date(now.getTime() + n * 86_400_000));
  const grant = (id: string, n: number): DigestGrant => ({
    id, title: `MINTA: példa pályázat ${id.slice(-1)} (nem valódi kiírás)`, amount_min: 1_000_000, amount_max: 10_000_000,
    deadline: budapestMidnight(dayIn(n)),
  });
  const items = deadlineReminders([grant('minta-1', 3), grant('minta-2', 10)], new Set(), now);
  const trial = trialReminder({ subscription_tier: 'free', trial_ends_at: new Date(now.getTime() + 2 * 86_400_000).toISOString() }, new Set(), now);
  return trial ? [...items, trial] : items;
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
  let preview = false;
  try {
    const body = await req.json();
    test = body?.test === true;
    preview = test && body?.preview === true;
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
      let items = deadlineReminders(await deps.getFollowed(r.id), sent, now);
      const trial = trialReminder(r, sent, now);
      if (trial) items.push(trial);
      const sample = preview && !items.length;
      if (sample) items = sampleReminders(now);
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
      if (sample) {
        // the whole e-mail is marked, not only the subject: the trial paragraph would otherwise read as real
        content.subject = `[MINTA] ${content.subject}`;
        content.text = `${SAMPLE_NOTE}\n\n${content.text}`;
        // inside <body>, not before the doctype (Ellenőr 10585: the e-mail was not a valid document)
        content.html = content.html.replace(/<body[^>]*>/i, (tag) => `${tag}<p><strong>${SAMPLE_NOTE}</strong></p>`);
      }
      await deps.send({
        from: DIGEST_FROM,
        to: email,
        ...content,
        headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        idempotencyKey: test ? `reminder-test:${r.id}:${now.toISOString().slice(0, 16)}` : `reminder:${r.id}:${today}`,
      });
      if (!test) await deps.recordSent(r.id, items, now.toISOString());
      summary.sent++;
      log(`reminders user=${r.id} sent test=${test} sample=${sample} items=${items.map(reminderKey).join(',')}`);
    } catch (err) {
      summary.failed++;
      log(`reminders user=${r.id} failed=${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return json(summary, 200);
}
