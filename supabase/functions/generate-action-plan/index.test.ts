// Marveen 11376, 11443: the plan follows the eligibility check. The real handler runs over a fake database and a fake
// model, both at fetch, so the order of the tasks, the second call and the stored text are measured, not the source.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import CALLS from '../../../src/lib/__tests__/fixtures/callTexts.json' with { type: 'json' };
import { sectorNotice } from '../_shared/call-sector.ts';
import { FIGURES_RULE } from '../_shared/plan-figures.ts';
import { handler } from './index.ts';

const USER = '00000000-0000-4000-8000-000000000001';
const GRANT = {
  id: 'g1', title: 'GINOP Plusz 2.1.3', grant_type: 'VNT', deadline: '2099-05-03T22:00:00Z',
  source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=GINOP_PLUSZ-2.1.3-24',
};
const WINDOW = { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '4', opens_at: null, closes_at: '2098-02-02T11:00:00Z', amount_min: null, amount_max: null, checked_on: '2026-12-10' };
const ENV = { SUPABASE_URL: 'http://db.test', SUPABASE_ANON_KEY: 'anon', ANTHROPIC_API_KEY: 'k' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Task { order_index: number; title: string; description: string; due_date?: string | null }

async function plan(replies: (string | null)[], o: { revenue?: number; match?: boolean; windows?: object[]; oldTasks?: boolean; grant?: object; tier?: string } = {}) {
  const prompts: string[] = [];
  let tasks: Task[] = [];
  let markdown = '';
  let planTitle = '';
  const rows: Record<string, unknown[]> = {
    profiles: [{ id: USER, subscription_tier: o.tier ?? 'pro', trial_ends_at: null }],
    business_profiles: [{ id: 'b1', user_id: USER, company_name: 'Minta Kft.', yearly_revenue: o.revenue ?? 5_000_000 }],
    grant_matches: [{ id: 'm1', business_id: 'b1', grants: { ...GRANT, ...o.grant } }],
    grant_call_texts: CALLS,
    grant_windows: o.windows ?? [],
  };
  const real = { fetch: globalThis.fetch, env: Object.keys(ENV).map((k) => [k, Deno.env.get(k)] as const) };
  for (const [k, v] of Object.entries(ENV)) Deno.env.set(k, v);
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (url.hostname !== 'db.test') {
      prompts.push(body.messages.at(-1).content);
      const reply = replies[prompts.length - 1];
      if (typeof reply !== 'string') return Promise.resolve(json({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }, 400));
      return Promise.resolve(json({ content: [{ type: 'text', text: reply }], stop_reason: 'end_turn' }));
    }
    if (url.pathname.startsWith('/auth/')) return Promise.resolve(json({ id: USER }));
    const table = url.pathname.split('/').pop()!;
    if (init?.method === 'POST' && table === 'action_plans') {
      markdown = body[0].ai_context.markdown_plan;
      planTitle = body[0].title;
      return Promise.resolve(json(body.map((r: object, i: number) => ({ id: `p${i}`, ...r })), 201));
    }
    if (init?.method === 'POST' && table === 'action_tasks') {
      if (o.oldTasks && 'due_date' in body[0]) return Promise.resolve(json({ code: 'PGRST204', message: 'x' }, 400));
      tasks = body;
      return Promise.resolve(json(body, 201));
    }
    const single = new Headers(init?.headers).get('Accept')?.includes('object');
    return Promise.resolve(json(single ? (rows[table] ?? [])[0] ?? null : rows[table] ?? []));
  }) as typeof fetch;
  try {
    const res = await handler(new Request('http://x/generate-action-plan', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_profile_id: 'b1', ...(o.match === false ? {} : { match_id: 'm1' }) }),
    }));
    const body = await res.text();
    // The sector notice stands under the title; the tests below are about the model's own text.
    return { status: res.status, body, prompts, tasks, stored: markdown, markdown: markdown.replace(`${sectorNotice(null)}\n\n`, ''), planTitle, titles: tasks.map((t) => t.title) };
  } finally {
    globalThis.fetch = real.fetch;
    for (const [k, v] of real.env) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}
const md = (...steps: string[]) => `# Terv\n\n## Következő lépések\n${steps.map((s) => `- ${s}`).join('\n')}`;
const FIRST = 'Kizáró ok: ezt nézd meg először';
const CLEAN = md('Gyűjtsd össze a mellékleteket', 'Készítsd el a költségvetést');
const CLEAN_TITLES = ['Gyűjtsd össze a mellékleteket', 'Készítsd el a költségvetést'];

Deno.test("the model gets the check for this company, and the check's own words are the first task", async () => {
  const r = await plan([CLEAN]);
  assertEquals([r.status, r.prompts.length, r.titles], [200, 1, [FIRST, ...CLEAN_TITLES]]);
  assertEquals(r.tasks.map((t) => t.order_index), [1, 2, 3]);
  assert(/^Kizáró ok: éves árbevétel \(a kiírásban: legalább 42.857.143 Ft, a profilodban: 5.000.000 Ft\) \(a felhívás 2026\. 11\. 13-i szövege alapján\)\.\n/.test(r.tasks[0].description), r.tasks[0].description);
  assertStringIncludes(r.prompts[0], '\nEredmény: Kizáró ok: éves árbevétel');
  assertStringIncludes(r.prompts[0], 'A fenti ellenőrzésnek soha ne mondj ellent.');
  assertEquals(r.markdown, CLEAN);
  assertEquals(r.stored, CLEAN.replace('# Terv\n\n', `# Terv\n\n${sectorNotice(null)}\n\n`));
  assertEquals((await plan([CLEAN], { revenue: 90_000_000 })).titles[0], 'Nézd át a jogosultsági feltételeket', 'the own figure decides');
});

// Owner's decision of 2026-12-30: the feature has one name, "Akcióterv". The saved title carried "Felkészülési Terv".
Deno.test('the saved plan is titled with the one name: the grant and "Akcióterv", or "Pályázati akcióterv" without a grant', async () => {
  const withGrant = await plan([CLEAN]);
  assertEquals([withGrant.status, withGrant.planTitle], [200, 'GINOP Plusz 2.1.3 - Akcióterv']);
  const none = await plan([CLEAN], { match: false });
  assertEquals([none.status, none.planTitle], [200, 'Pályázati akcióterv']);
  for (const t of [withGrant.planTitle, none.planTitle]) assertEquals(/felkészülési/i.test(t), false);
});

Deno.test('a free account is told that the plan is part of Pro, under its one name, and no model is asked', async () => {
  const r = await plan([CLEAN], { tier: 'free' });
  assertEquals([r.status, r.prompts.length, r.planTitle], [403, 0, '']);
  assertEquals(JSON.parse(r.body), { error: 'Az akcióterv a Pro csomag része. Válts Pro-ra a használatához.', code: 'pro_required' });
});

Deno.test('the plan is timed to the window that counts now, and without windows to the one deadline', async () => {
  assertStringIncludes((await plan([CLEAN], { windows: [WINDOW] })).prompts[0], 'Beadási határidő: 2098. 02. 02. 12:00');
  assertStringIncludes((await plan([CLEAN])).prompts[0], 'Beadási határidő: 2099. 05. 04.');
});

Deno.test('a plan that claims eligibility is asked again once, with the reminder', async () => {
  const r = await plan([md('Nincs árbevételi küszöb, add be'), CLEAN]);
  assertEquals([r.prompts.length, r.titles, r.markdown], [2, [FIRST, ...CLEAN_TITLES], CLEAN]);
  assert(r.prompts[1].startsWith(r.prompts[0]) && r.prompts[1].includes('Az előző változatod azt állította'), r.prompts[1].slice(-300));
  assertEquals((await plan([md('Nincs ilyen feltétel', ...CLEAN_TITLES), CLEAN])).prompts.length, 2, 'a claim only next to the answer');
});

Deno.test('claimed again: neither the tasks nor the stored text have it, and its sub-points move under no other step', async () => {
  const bad = `# Terv\nA céged jogosult a támogatásra. A cél a termelés bővítése.\n\n## Következő lépések\n- Készítsd el a költségvetést\n- A létszámod megfelelő, add be\n  - Írd alá a kérelmet\n- **Gyűjtsd össze a mellékleteket:** Beadhatod a kérelmet. Kérj árajánlatokat.`;
  const r = await plan([bad, bad]);
  assertEquals(r.titles, [FIRST, 'Készítsd el a költségvetést', 'Gyűjtsd össze a mellékleteket']);
  assertEquals(r.tasks[2].description, 'Kérj árajánlatokat.');
  assert(!r.tasks[1].description.includes('Írd alá'), r.tasks[1].description);
  assertEquals(r.markdown, '# Terv\n\nA cél a termelés bővítése.\n\n## Következő lépések\n- Készítsd el a költségvetést\n- Kérj árajánlatokat.', 'a label goes with the sentence it introduces');
});

Deno.test('what to attach is not lost with the claim before it', async () => {
  const attach = 'Ezeket csatold a pályázathoz: mérleg, nyilatkozat.';
  const bad = md(`A létszámod megfelelő. ${attach}`, 'Az árbevételed elegendő. Ezt nem ellenőriztük.', ...CLEAN_TITLES);
  const r = await plan([bad, bad]);
  const told = JSON.stringify(r.tasks);
  assertEquals(r.titles, [FIRST, attach, ...CLEAN_TITLES]);
  const bare = md(`Nincs ilyen feltétel. ${CLEAN_TITLES[0]}`, CLEAN_TITLES[1]);
  assertEquals((await plan([bare, bare])).titles, [FIRST, ...CLEAN_TITLES], 'a claim only next to the answer');
  assert(r.markdown.includes(attach), r.markdown);
  for (const gone of ['létszámod', 'árbevételed', 'Ezt nem ellen']) assert(!told.includes(gone) && !r.markdown.includes(gone), gone);
  // Ellenőr 11626: the verdicts under it are about the claim that is gone
  const orphans = `${md(`A létszámod megfelelő. ${attach}`)}\n  - Ezek rendben vannak.\n  - Ezt nem ellenőriztük.\n  - Kérj igazolást.`;
  const o = await plan([orphans, orphans]);
  assertEquals(o.tasks.slice(1).map((t) => [t.title, t.description]), [[attach, 'Kérj igazolást.']]);
  assertEquals(o.markdown, `${md(attach)}\n  - Kérj igazolást.`);
});

Deno.test('the second call fails: the first plan stays, without its claims', async () => {
  const r = await plan([md('A cég jogosult, add be', ...CLEAN_TITLES), null]);
  assertEquals([r.status, r.prompts.length, r.titles], [200, 2, [FIRST, ...CLEAN_TITLES]]);
  assertEquals(r.markdown, CLEAN);
  assertEquals((await plan([null])).status, 503, 'a failed first call is still an error');
});

Deno.test('a plan without a call: no check in it, and the claims are still taken out', async () => {
  const r = await plan([CLEAN], { match: false });
  assertEquals(r.titles, CLEAN_TITLES);
  assert(!r.prompts[0].includes('JOGOSULTSÁGI ELLENŐRZÉS'));
  const bad = md('Pályázhatsz a GINOP-ra', ...CLEAN_TITLES);
  assertEquals((await plan([bad, bad], { match: false })).titles, CLEAN_TITLES);
});

Deno.test("each step has its own date, counted from the window that counts now; the check's own task has none", async () => {
  const dated = md('Készítsd el a költségvetést\n  - Határidő: a beadási határidő előtt 2 héttel', 'Add be a kérelmet\n  - Határidő: a beadási határidőig', 'Gyűjtsd össze a mellékleteket');
  const due = (r: { tasks: Task[] }) => r.tasks.map((t) => t.due_date);
  assertEquals(due(await plan([dated], { windows: [WINDOW] })), [null, '2098-01-19', '2098-02-02', null]);
  assertEquals(due(await plan([dated])), [null, '2099-04-20', '2099-05-04', null]);
  // A calendar date the call does not have is made up (Ellenőr 15692): the step stays, its date goes.
  const made = md('Készítsd el a költségvetést\n  - Határidő: 2097. 11. 30.', 'Gyűjtsd össze a mellékleteket');
  const m = await plan([made, made]);
  assertEquals([m.prompts.length, m.titles, due(m)], [2, [FIRST, ...CLEAN_TITLES.toReversed()], [null, null, null]]);
  // Before the migration: the same tasks in the same order, without the dates.
  const old = await plan([dated], { oldTasks: true });
  assertEquals([old.status, old.titles.length, old.tasks.map((t) => t.order_index)], [200, 4, [1, 2, 3, 4]]);
  assert(old.tasks.every((t) => !('due_date' in t)));
});

// Péter's live test on 2026-12-11: three wording faults of one plan.
Deno.test('a plan in the polite form is asked again once, with the reminder; tegezés is not', async () => {
  const formal = md('Gyűjtse össze a mellékleteket', 'Készítse el a költségvetést');
  const r = await plan([formal, CLEAN]);
  assertEquals([r.prompts.length, r.titles], [2, [FIRST, ...CLEAN_TITLES]]);
  assertStringIncludes(r.prompts[1], 'végig tegezed');
  assertStringIncludes(r.prompts[0], 'Az egész tervet tegezve írd');
  assertEquals((await plan([CLEAN], { match: false })).prompts.length, 1);
  assertStringIncludes((await plan([CLEAN], { match: false })).prompts[0], 'Az egész tervet tegezve írd', 'the plan without a call too');
});

const EQUITY = { title: 'Magvető Alap', grant_type: 'Pénzügyi eszköz – kockázati tőke', amount_max: 300_000_000, source_url: null };
Deno.test('venture capital is an investment in the prompt and in the plan; a grant stays support', async () => {
  const r = await plan([md('Készítsd elő a támogatási kérelmet'), md('Készíts befektetői bemutatót')], { grant: EQUITY });
  assertEquals([r.prompts.length, r.titles.at(-1)], [2, 'Készíts befektetői bemutatót']);
  assertStringIncludes(r.prompts[0], 'Befektetés összege: legfeljebb 300 000 000 Ft');
  assertStringIncludes(r.prompts[0], 'kockázatitőke-befektetés, nem támogatás');
  assertStringIncludes(r.prompts[1], 'támogatásnak nevezte');
  const grant = await plan([md('Készítsd elő a támogatási kérelmet')], { grant: { amount_max: 300_000_000 } });
  assertEquals(grant.prompts.length, 1);
  assertStringIncludes(grant.prompts[0], 'Támogatás összege: legfeljebb 300 000 000 Ft');
});

Deno.test('a step that repeats our first task is joined to it, with its sub-points and its deadline', async () => {
  const again = md('Ellenőrizd a jogosultsági feltételeket\n  - Kérj adóigazolást\n  - Határidő: a beadási határidő előtt 2 héttel', ...CLEAN_TITLES);
  const r = await plan([again]);
  assertEquals(r.titles, [FIRST, ...CLEAN_TITLES]);
  assert(r.tasks[0].description.startsWith('Kizáró ok: éves árbevétel') && r.tasks[0].description.includes('\nKérj adóigazolást\n'), r.tasks[0].description);
  assertEquals(r.tasks.map((t) => [t.order_index, t.due_date]), [[1, '2099-04-20'], [2, null], [3, null]]);
  assertStringIncludes(r.prompts[0], 'olyan lépést ne írj, ami ugyanezt kéri');
  // The programme's own title in the step is no other subject.
  const named = await plan([md('Nézd át a Magvető Alap feltételeit', 'Készíts befektetői bemutatót')], { grant: EQUITY });
  assertEquals(named.titles.slice(1), ['Készíts befektetői bemutatót']);
  // Without our first task nothing is joined, and nothing is lost.
  assertEquals((await plan([again], { match: false })).titles[0], 'Ellenőrizd a jogosultsági feltételeket');
});

// Ellenőr 15692, live on 2027-01-01: the plan sent a metal-working company to an aquaculture call without a word about the
// sector, and asked for "legalább két árajánlatot" where the call wants three.
const MAHOP = {
  title: 'Termelői szervezetek létrehozásának támogatása', grant_type: 'Vissza nem térítendő támogatás (VNT)', provider: 'Széchenyi Terv Plusz / MAHOP_PLUSZ',
  amount_min: 7_500_000, amount_max: 94_400_000, deadline: '2027-10-31T16:59:00Z',
  description: 'Az ETHAA rendelet III. melléklet 15. sora alapján 75%-os támogatási intenzitás nyújtható. A költségek legalább 25%-át saját forrásból kell fedezni.',
  source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=MAHOP_PLUSZ&code=MAHOP_PLUSZ-2.4.1-26',
};
Deno.test('a call for one sector: the plan, its first task and the prompt all start with the sector', async () => {
  const r = await plan([CLEAN], { grant: MAHOP });
  const notice = sectorNotice('halászat, akvakultúra és halfeldolgozás');
  assertEquals([r.prompts.length, r.titles], [1, ['Nézd meg először, hogy a te ágazatodnak szól-e', ...CLEAN_TITLES]]);
  assert(r.tasks[0].description.startsWith(notice), r.tasks[0].description);
  assert(r.stored.startsWith(`# Terv\n\n${notice}\n\n`), r.stored);
  assertStringIncludes(r.prompts[0], 'nevezd meg ezt az ágazatot');
  const general = await plan([CLEAN]);
  assertStringIncludes(general.prompts[0], FIGURES_RULE);
  assert(!general.prompts[0].includes('ennek az ágazatnak szól') && !JSON.stringify(general.tasks).includes('ennek az ágazatnak szól'), 'no sector is claimed where we know of none');
  assertEquals((await plan([CLEAN], { match: false })).stored, CLEAN, 'a plan without a call has no sector');
});

Deno.test('a made-up figure is asked about once, and then it goes; the given ones stay', async () => {
  const offers = md('Kérj legalább két árajánlatot a főbb tételekre', 'Készíts költségtervet\n  - A saját forrás legalább 25%.\n  - Tartalékolj 10%-ot. Írd fel a tételeket.');
  const again = await plan([offers, CLEAN], { grant: MAHOP });
  assertEquals([again.prompts.length, again.titles.slice(1)], [2, CLEAN_TITLES]);
  assertStringIncludes(again.prompts[1], 'olyan szám vagy határidő volt, ami nincs az adatok között: "két árajánlatot a", "10%"');
  const r = await plan([offers, offers], { grant: MAHOP });
  assertEquals(r.titles.slice(1), ['Kérj árajánlatokat a főbb tételekre', 'Készíts költségtervet']);
  assertEquals(r.tasks[2].description, 'A saját forrás legalább 25%.\nÍrd fel a tételeket.');
  assertEquals((await plan([md('Tervezz úgy, hogy a beadás vége 2027. október 31., 17:59', 'A támogatás 7,5 és 94,4 millió Ft közötti')], { grant: MAHOP })).prompts.length, 1, 'the given figures in other words');
});
