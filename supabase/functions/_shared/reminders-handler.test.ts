import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { handleReminders, SAMPLE_NOTE, sampleReminders, type ReminderDeps, type ReminderRecipient } from './reminders-handler.ts';
import type { DigestGrant } from './digest.ts';
import type { OutgoingEmail } from './weekly-digest-handler.ts';
import type { ReminderItem } from './reminders.ts';

const SECRET = 'scheduler-secret';
const SLOT = new Date('2026-12-05T06:10:00Z'); // 07:10 Budapest
const OFF_SLOT = new Date('2026-12-05T05:10:00Z'); // 06:10 Budapest
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const midnight = (day: string) => new Date(new Date(`${day}T00:00:00Z`).getTime() - 3600000).toISOString();
const g = (id: string, day: string): DigestGrant => ({ id, title: `Pályázat ${id}`, amount_min: 1, amount_max: 5_000_000, deadline: midnight(day) });

function setup(opts: { env?: Record<string, string>; unset?: string[]; now?: Date; recipients?: ReminderRecipient[]; followed?: Record<string, DigestGrant[]>; sent?: Record<string, string[]>; getSentFails?: boolean } = {}) {
  const env: Record<string, string> = {
    SCHEDULER_SECRET: SECRET, REMINDERS_ENABLED: 'true', DIGEST_ALLOWLIST: A, RESEND_API_KEY: 're_test', SUPABASE_URL: 'https://x.supabase.co',
    ...(opts.env ?? {}),
  };
  for (const name of opts.unset ?? []) delete env[name];
  const sentMails: OutgoingEmail[] = [];
  const recorded: { userId: string; keys: string[] }[] = [];
  const deps: ReminderDeps = {
    env: (n) => env[n],
    now: () => opts.now ?? SLOT,
    listRecipients: async () => opts.recipients ?? [{ id: A, subscription_tier: 'free', trial_ends_at: null }],
    getFollowed: async (id) => opts.followed?.[id] ?? [g('g1', '2026-12-08')],
    getSent: async (id) => {
      if (opts.getSentFails) throw new Error('relation "public.email_reminders_sent" does not exist');
      return new Set(opts.sent?.[id] ?? []);
    },
    recordSent: async (userId, items: ReminderItem[]) => { recorded.push({ userId, keys: items.map((i) => `${i.kind}:${i.ref}`) }); },
    getEmail: async (id) => `${id.slice(0, 4)}@example.test`,
    getCompanyName: async () => 'Teszt Kft',
    send: async (m) => { sentMails.push(m); },
    log: () => {},
  };
  return { deps, sentMails, recorded };
}

const call = (deps: ReminderDeps, body: unknown = {}, auth = `Bearer ${SECRET}`) =>
  handleReminders(new Request('https://f/deadline-reminders', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body) }), deps);

Deno.test('the switch: REMINDERS_ENABLED off (or unset) sends nothing, test run included', async () => {
  for (const value of [undefined, 'false', '1']) {
    const { deps, sentMails } = value === undefined ? setup({ unset: ['REMINDERS_ENABLED'] }) : setup({ env: { REMINDERS_ENABLED: value } });
    const res = await call(deps, { test: true });
    assertEquals((await res.json()).skipped, 'disabled');
    assertEquals(sentMails.length, 0);
  }
});

Deno.test('the allowlist: only the listed user gets one, a test run too; empty list = nobody', async () => {
  const recipients = [{ id: A, subscription_tier: 'free', trial_ends_at: null }, { id: B, subscription_tier: 'free', trial_ends_at: null }];
  const listed = setup({ recipients });
  const body = await (await call(listed.deps, { test: true })).json();
  assertEquals([body.sent, body.notAllowed], [1, 1]);
  assertEquals(listed.sentMails.map((m) => m.to), ['1111@example.test']);

  const none = setup({ recipients, env: { DIGEST_ALLOWLIST: '' } });
  assertEquals((await (await call(none.deps, { test: true })).json()).notAllowed, 2);
  assertEquals(none.sentMails.length, 0);
});

Deno.test('auth: no or wrong scheduler secret is 401, GET is 405', async () => {
  const { deps, sentMails } = setup();
  assertEquals((await call(deps, {}, 'Bearer nope')).status, 401);
  assertEquals((await handleReminders(new Request('https://f/x'), deps)).status, 405);
  assertEquals(sentMails.length, 0);
});

Deno.test('the 07:00 slot: off-slot real runs send nothing; the slot run sends and records', async () => {
  const off = setup({ now: OFF_SLOT });
  assertEquals((await (await call(off.deps)).json()).skipped, 'not_send_slot');
  assertEquals(off.sentMails.length, 0);

  const on = setup();
  const body = await (await call(on.deps)).json();
  assertEquals(body.sent, 1);
  assertEquals(on.sentMails[0].subject, 'P-Search: 3 nap múlva lejár egy követett pályázat határideje');
  assertEquals(on.sentMails[0].idempotencyKey, `reminder:${A}:2026-12-05`);
  assert(on.sentMails[0].headers['List-Unsubscribe'].includes('/functions/v1/digest-unsubscribe?u='));
  assertEquals(on.recorded, [{ userId: A, keys: ['deadline_3:g1:2026-12-08'] }]);
});

Deno.test('already sent: nothing again; a test run records nothing', async () => {
  const again = setup({ sent: { [A]: ['deadline_3:g1:2026-12-08'] } });
  const body = await (await call(again.deps)).json();
  assertEquals([body.sent, body.nothingDue], [0, 1]);

  const test = setup();
  await call(test.deps, { test: true });
  assertEquals(test.sentMails.length, 1);
  assertEquals(test.recorded, []);
  assert(test.sentMails[0].idempotencyKey.startsWith(`reminder-test:${A}:`));
});

Deno.test('fail closed: without the sent-list (table missing) no e-mail goes out', async () => {
  const { deps, sentMails } = setup({ getSentFails: true });
  const body = await (await call(deps)).json();
  assertEquals([body.sent, body.failed], [0, 1]);
  assertEquals(sentMails.length, 0);
});

Deno.test('one e-mail with the deadlines and the trial end together', async () => {
  const { deps, sentMails, recorded } = setup({
    recipients: [{ id: A, subscription_tier: 'free', trial_ends_at: '2026-12-07T10:00:00Z' }],
    followed: { [A]: [g('g1', '2026-12-08'), g('g2', '2026-12-19')] },
  });
  await call(deps);
  assertEquals(sentMails.length, 1);
  assertEquals(sentMails[0].subject, 'P-Search: határidő-emlékeztető');
  assertEquals(recorded[0].keys, ['deadline_3:g1:2026-12-08', 'deadline_14:g2:2026-12-19', 'trial_end:2026-12-07']);
});

// The owner's first look (Marveen 10557): Péter follows no grant and his trial ends in 14 days, so a test run would
// send nothing. { test, preview } sends a sample, only when nothing real is due, never recorded, never past the
// switch or the allowlist.
Deno.test('preview: a [MINTA] sample when nothing is due; real items win; only in a test run', async () => {
  const empty = { [A]: [] as DigestGrant[] };
  const s = setup({ followed: empty });
  const body = await (await call(s.deps, { test: true, preview: true })).json();
  assertEquals([body.sent, body.nothingDue], [1, 0]);
  assert(s.sentMails[0].subject.startsWith('[MINTA] P-Search: '));
  assert(s.sentMails[0].text.includes('MINTA: példa pályázat 1 (nem valódi kiírás): beadási határidő 2026. 12. 08. (még 3 nap)'));
  assert(s.sentMails[0].text.includes('A Pro-próbád 2 nap múlva lejár'));
  assert(s.sentMails[0].text.startsWith(`${SAMPLE_NOTE}\n\n`), 'the body says it is a sample, not only the subject');
  assert(s.sentMails[0].html.startsWith(`<!doctype html><html lang="hu"><body><p><strong>${SAMPLE_NOTE}</strong></p>`), s.sentMails[0].html.slice(0, 120));
  assertEquals(SAMPLE_NOTE, 'MINTA LEVÉL, kitalált adatokkal: a pályázatok és a próba-dátum nem valódiak.');
  assertEquals(s.recorded, []);

  const real = setup();
  await call(real.deps, { test: true, preview: true });
  assert(!real.sentMails[0].subject.startsWith('[MINTA]'), 'something real is due: the real e-mail');
  assert(!real.sentMails[0].text.includes('MINTA'));

  const notTest = setup({ followed: empty });
  assertEquals((await (await call(notTest.deps, { preview: true })).json()).nothingDue, 1, 'preview without test is nothing');
  assertEquals(notTest.sentMails.length, 0);

  const off = setup({ followed: empty, env: { REMINDERS_ENABLED: 'false' } });
  assertEquals((await (await call(off.deps, { test: true, preview: true })).json()).skipped, 'disabled');
  const notListed = setup({ followed: empty, env: { DIGEST_ALLOWLIST: B } });
  assertEquals((await (await call(notListed.deps, { test: true, preview: true })).json()).notAllowed, 1);
  assertEquals(off.sentMails.length + notListed.sentMails.length, 0);
});

Deno.test('the sample items: 3 and 10 days, trial in 2, in summer time too', () => {
  for (const now of [SLOT, new Date('2026-07-05T05:10:00Z')]) {
    assertEquals(sampleReminders(now).map((i) => [i.kind, i.daysLeft]), [['deadline_3', 3], ['deadline_14', 10], ['trial_end', 2]]);
  }
});
