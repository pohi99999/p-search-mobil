// Round 12-10 (Marveen 11336): the search, the action plan, the reminder and the weekly e-mail use the closing that
// counts now, and between two windows the next opening. GINOP Plusz 2.1.3's real windows; its one deadline is the last.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { planGrantSection } from './company-context.ts';
import { type DigestGrant, type DigestMatch, renderDigest, selectDigestItems } from './digest.ts';
import { type GrantWindow, loadGrantWindows, withGrantWindow } from './grant-windows.ts';
import { collectCandidateGrants, scoreCandidates } from './matching.ts';
import { deadlineReminders, reminderKey, reminderSubject, renderReminder } from './reminders.ts';

const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}`;
const CODE = 'GINOP_PLUSZ-2.1.3-24';
const W = (label: string, opens_at: string | null, closes_at: string, over: Partial<GrantWindow> = {}): GrantWindow => ({
  call_code: CODE, label, opens_at, closes_at, amount_min: 30_000_000, amount_max: 100_000_000, checked_on: '2026-12-10', ...over,
});
const WINDOWS = [
  W('5. szakasz', '2027-04-02T07:00:00Z', '2027-05-04T10:00:00Z'),
  W('4. szakasz', '2026-12-01T08:00:00Z', '2027-02-02T11:00:00Z'),
  W('3. szakasz', '2025-09-09T07:00:00Z', '2025-09-23T10:00:00Z'),
];
const GRANT = { id: 'g213', title: 'GINOP 2.1.3', grant_type: 'VNT', amount_min: 20_000_000, amount_max: 50_000_000, deadline: '2027-05-03T22:00:00Z', source_closed_at: null, source_url: link(CODE) };
const on = (day: string) => new Date(`${day}T06:10:00Z`);
const at = (day: string): DigestGrant => withGrantWindow(GRANT, WINDOWS, on(day));

Deno.test('the closing of the open window, then the next opening, then the next closing, then the one deadline', () => {
  const dates = (day: string) => [at(day).deadline, at(day).opens_at];
  assertEquals(dates('2026-12-10'), ['2027-02-02T11:00:00Z', null]);
  assertEquals(dates('2027-02-02'), ['2027-02-02T11:00:00Z', null]);
  assertEquals(dates('2027-02-03'), ['2027-05-04T10:00:00Z', '2027-04-02T07:00:00Z']);
  assertEquals(dates('2027-04-03'), ['2027-05-04T10:00:00Z', null]);
  assertEquals(dates('2027-05-05'), [GRANT.deadline, null]);
  // Open through the last moment, and not after it.
  const moment = (iso: string) => withGrantWindow(GRANT, WINDOWS, new Date(iso)).deadline;
  assertEquals([moment('2027-02-02T11:00:00.000Z'), moment('2027-02-02T11:00:00.001Z')], ['2027-02-02T11:00:00Z', '2027-05-04T10:00:00Z']);
  // Two that have not opened yet: the earlier one is the next, whatever their order in the table.
  assertEquals(dates('2026-11-15'), ['2027-02-02T11:00:00Z', '2026-12-01T08:00:00Z']);
});

Deno.test('the amounts are the window\'s, both or neither; another call stays as it is', () => {
  assertEquals([at('2026-12-10').amount_min, at('2026-12-10').amount_max], [30_000_000, 100_000_000]);
  const half = withGrantWindow(GRANT, [W('x', null, '2027-02-02T11:00:00Z', { amount_min: null })], on('2026-12-10'));
  assertEquals([half.amount_min, half.amount_max], [null, 100_000_000]);
  const none = withGrantWindow(GRANT, [W('x', null, '2027-02-02T11:00:00Z', { amount_min: null, amount_max: null })], on('2026-12-10'));
  assertEquals([none.amount_min, none.amount_max, none.deadline], [20_000_000, 50_000_000, '2027-02-02T11:00:00Z']);
  for (const source_url of [link('GINOP_PLUSZ-9.9.9-99'), null]) {
    assertEquals(withGrantWindow({ ...GRANT, source_url }, WINDOWS, on('2026-12-10')), { ...GRANT, source_url, opens_at: null });
  }
});

Deno.test('loading: a window read before the source moved the deadline is left out; any failure gives none', async () => {
  type Answer = { data: unknown; error: { code: string } | null };
  const db = (windows: Answer | 'throws', moved: Answer = { data: [], error: null }) => {
    const asked: unknown[] = [];
    const client = {
      from(table: string) {
        if (table === 'grant_windows') {
          if (windows === 'throws') throw new TypeError('offline');
          return { select: () => Promise.resolve(windows) };
        }
        return { select: () => ({ gt: (c: string, v: string) => { asked.push([table, c, v]); return Promise.resolve(moved); } }) };
      },
    };
    return { client, asked };
  };
  const good = { data: [...WINDOWS, W('más', null, '2027-01-01T00:00:00Z', { call_code: 'X-1', checked_on: '2026-12-01' })], error: null };
  const row = (code: string, deadline_changed_at: string) => ({ source_url: link(code), deadline_changed_at });
  const labels = async (moved?: Answer) => (await loadGrantWindows(db(good, moved).client)).map((w) => w.label);

  assertEquals(await labels(), ['5. szakasz', '4. szakasz', '3. szakasz', 'más']);
  assertEquals(await labels({ data: [row('X-1', '2026-12-05T08:00:00Z'), row(CODE, '2026-12-05T08:00:00Z')], error: null }), ['5. szakasz', '4. szakasz', '3. szakasz']);
  assertEquals(await labels({ data: [row(CODE, '2026-12-11T08:00:00Z'), row(CODE, '2026-12-05T08:00:00Z')], error: null }), ['más']);
  const asked = db(good);
  await loadGrantWindows(asked.client);
  assertEquals(asked.asked, [['grants', 'deadline_changed_at', '2026-12-01']]);

  const bad = { data: null, error: { code: 'PGRST205' } };
  assertEquals(await loadGrantWindows(db(bad).client), []);
  assertEquals(await loadGrantWindows(db(good, bad).client), []);
  assertEquals(await loadGrantWindows(db('throws').client), []);
});

Deno.test('the search gives the model the closing that counts now', async () => {
  const rows = [{ ...GRANT, description: 'd', provider: 'p', eligibility_criteria: 'e' }];
  const query = { or: () => query, is: () => query, order: () => query, limit: () => Promise.resolve({ data: rows, error: null }) };
  const supabase = { rpc: () => Promise.resolve({ data: [], error: null }), from: () => ({ select: () => query }) };
  const year = new Date().getUTCFullYear();
  const future = [W('most', null, `${year + 2}-02-02T11:00:00Z`)];
  const { candidates } = await collectCandidateGrants(supabase, 'x', 'k', () => Promise.resolve([0]), new Set(), undefined, future);
  assertEquals(candidates[0].deadline, `${year + 2}-02-02T11:00:00Z`);

  const prompts: string[] = [];
  const realFetch = globalThis.fetch;
  const realGet = Deno.env.get;
  Deno.env.get = (name) => (name === 'ANTHROPIC_API_KEY' ? 'k' : undefined);
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    prompts.push(String(init?.body));
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: 'text', text: '[]' }], stop_reason: 'end_turn' })));
  }) as typeof fetch;
  try {
    for (const day of ['2026-12-10', '2027-02-03']) {
      await scoreCandidates('x', [{ ...rows[0], ...at(day) }] as Parameters<typeof scoreCandidates>[1]);
    }
  } finally {
    globalThis.fetch = realFetch;
    Deno.env.get = realGet;
  }
  assertEquals(prompts.length, 2);
  assertStringIncludes(prompts[0], 'Határidő: 2027. 02. 02.');
  assert(!prompts[0].includes('benyújtás kezdete'));
  assertStringIncludes(prompts.at(-1)!, 'Határidő: 2027. 05. 04.');
  assertStringIncludes(prompts.at(-1)!, 'Még nem adható be, a benyújtás kezdete: 2027. 04. 02.');
});

Deno.test('the action plan is timed to the open window, and says when a closed call opens', () => {
  const open = planGrantSection(at('2026-12-10'));
  assertStringIncludes(open, 'Beadási határidő: 2027. 02. 02.');
  assert(!open.includes('Benyújtás kezdete'));
  const later = planGrantSection(at('2027-02-03'));
  assertStringIncludes(later, 'Benyújtás kezdete: 2027. 04. 02.');
  assertStringIncludes(later, 'Beadási határidő: 2027. 05. 04.');
});

const mail = (items: ReturnType<typeof deadlineReminders>) => renderReminder({ companyName: null, items, appUrl: 'https://x', unsubscribeUrl: 'https://y' });

Deno.test('the reminder: before the closing of each window, and before the opening of the next', () => {
  const due = (day: string, sent: string[] = []) => deadlineReminders([at(day)], new Set(sent), on(day));
  assertEquals(due('2027-01-18'), []);
  assertEquals(due('2027-01-19').map(reminderKey), ['deadline_14:g213:2027-02-02']);
  assertEquals(due('2027-01-30').map(reminderKey), ['deadline_3:g213:2027-02-02']);
  assertEquals(due('2027-03-18'), []);
  assertEquals(due('2027-03-19').map((i) => [reminderKey(i), i.daysLeft]), [['deadline_14:g213:opens:2027-04-02', 14]]);
  assertEquals(due('2027-03-19', ['deadline_14:g213:opens:2027-04-02']), []);
  assertEquals(due('2027-03-31').map(reminderKey), ['deadline_3:g213:opens:2027-04-02']);
  assertEquals(due('2027-04-20').map(reminderKey), ['deadline_14:g213:2027-05-04']);
});

Deno.test('the reminder\'s text never calls an opening a deadline', () => {
  const opening = deadlineReminders([at('2027-03-30')], new Set(), on('2027-03-30'));
  const closing = deadlineReminders([{ ...GRANT, id: 'b', title: 'Másik', deadline: '2027-04-04T22:00:00Z' }], new Set(), on('2027-03-30'));
  const one = mail(opening);
  assertEquals(one.subject, 'P-Search: 3 nap múlva megnyílik egy követett pályázat');
  assertStringIncludes(one.text, 'Hamarosan beadható egy követett pályázatod:\n- GINOP 2.1.3: a benyújtás kezdete 2027. 04. 02.');
  assert(!/határid/i.test(one.text), one.text);
  const both = mail([...opening, ...closing]);
  assertEquals(both.subject, 'P-Search: közelgő időpontok a követett pályázataidnál');
  assertStringIncludes(both.text, 'Közelgő időpontok a követett pályázataidnál:');
  assertStringIncludes(both.html, 'Másik: beadási határidő 2027. 04. 05.');
  assertEquals(reminderSubject(closing), 'P-Search: 6 nap múlva lejár egy követett pályázat határideje');
  assertStringIncludes(mail(closing).text, 'Közeleg egy követett pályázatod határideje:');
  assertEquals(reminderSubject([...closing, ...closing]), 'P-Search: közelgő határidők a követett pályázataidnál');
});

Deno.test('the weekly e-mail: the window\'s closing, and an opening said as an opening', () => {
  const letter = (day: string, score = 80) => {
    const match: DigestMatch = { id: 'm', match_score: score, status: 'new', created_at: on(day).toISOString(), grants: at(day) };
    const items = selectDigestItems({ matches: [match], followed: [], since: new Date(0), now: on(day) });
    return { items, text: renderDigest({ companyName: null, items, appUrl: 'https://x', unsubscribeUrl: 'https://y' }).text };
  };
  const open = letter('2027-01-25');
  assertStringIncludes(open.text, 'határidő: 2027. 02. 02.');
  assertStringIncludes(open.text, '- GINOP 2.1.3: 2027. 02. 02.');
  assert(!open.text.includes('benyújtás kezdete'));
  const soon = letter('2027-03-25');
  assertEquals(soon.items.deadlines.length, 1);
  assertStringIncludes(soon.text, 'benyújtás kezdete: 2027. 04. 02.');
  assertStringIncludes(soon.text, '(a benyújtás kezdete)');
  // In the order of what comes next: the opening on 04-02 is before a closing on 04-05, its own closing is not.
  const other: DigestGrant = { ...GRANT, id: 'b', title: 'Másik', deadline: '2027-04-04T22:00:00Z', source_url: null };
  const both = selectDigestItems({ matches: [], followed: [other, at('2027-03-30')], since: new Date(0), now: on('2027-03-30') });
  assertEquals(both.deadlines.map((g) => g.id), ['g213', 'b']);
  assertEquals(letter('2027-02-10').items.deadlines, []);
  assertEquals(letter('2026-12-10').items.deadlines, []);
});
