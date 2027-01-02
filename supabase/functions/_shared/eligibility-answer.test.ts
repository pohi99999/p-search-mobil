// Marveen 11376: what the chat and the plan say about a call's conditions. The rules are the rows of the migration
// (callTexts.json); the profiles are made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { CallText, EligibilityProfile } from './eligibility.ts';
import { SECTOR_CONDITION, sectorNotice } from './call-sector.ts';
import { answerLead, answerPrompt, answerTask, answerText, budapestDay, grantAnswer, loadCallTexts } from './eligibility-answer.ts';

const CALLS = JSON.parse(await Deno.readTextFile(new URL('../../../src/lib/__tests__/fixtures/callTexts.json', import.meta.url))) as CallText[];
const grant = (code: string) => ({ source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}` });
const NOW = new Date('2026-12-10T12:00:00Z');
const answer = (profile: EligibilityProfile | null, code = 'GINOP_PLUSZ-2.1.3-24') => grantAnswer(grant(code), CALLS, profile, NOW);
const SMALL: EligibilityProfile = { yearly_revenue: 5_000_000, avg_headcount: 4 };
const FINE: EligibilityProfile = { yearly_revenue: 90_000_000, avg_headcount: 4, closed_years: 3, closed_years_on: '2026-12-01', project_county: 'Vas', company_size: 'small', legal_form: 'company' };

Deno.test('the live case: the revenue rules 2.1.3 out, and the model gets the threshold, the own value and what was not checked', () => {
  const p = answerPrompt(answer(SMALL)).replaceAll(' ', ' ');
  assertStringIncludes(p, '(a felhívás 2026. 11. 13-i szövege alapján)');
  assertStringIncludes(p, 'Eredmény: Kizáró ok: éves árbevétel');
  assertStringIncludes(p, '- éves árbevétel: a kiírásban legalább 42 857 143 Ft; a cégnél 5 000 000 Ft; KIZÁRÓ OK (Számított küszöb:');
  assertStringIncludes(p, '- létszám: a kiírásban legalább 3 fő; a cégnél 4 fő; ebben nem találtunk kizáró okot\n');
  assertStringIncludes(p, '- cégméret: a kiírásban mikro- vagy kisvállalkozás; nem tudjuk, hiányzik: a cégméret');
  assertStringIncludes(p, `- Ezeket a feltételeket nem ellenőriztük: ${SECTOR_CONDITION}, üzemi eredmény, saját tőke`);
  assertStringIncludes(p, 'Ezt még nézd meg (a táblán kívüli feltételek):\n- A kért támogatás');
});

Deno.test('the text for the user: the reason, its explanation, the open points and the date of the call text', () => {
  const t = answerText(answer(SMALL)).split('\n');
  assertEquals(t.length, 3);
  assertEquals(answerLead(answer(SMALL)), t.slice(0, 2).join('\n'), 'the lead is the same without the open points');
  assert(/^Kizáró ok: éves árbevétel .* \(a felhívás 2026\. 11\. 13-i szövege alapján\)\.$/.test(t[0]), t[0]);
  assert(t[1].startsWith('Számított küszöb: legalább 30 M Ft támogatás'), t[1]);
  assert(t[2].startsWith('Ezt még nézd meg: A kért támogatás'), t[2]);
  assert(answerText(answer(FINE)).startsWith('Ezekben a feltételekben nem találtunk kizáró okot (a felhívás'));
  assert(!answerText(answer(FINE)).includes('Számított'), 'the explanation belongs to a reason');
  assert(answerText(answer(null)).startsWith('Nem tudjuk, hiányzik: '), 'no profile: nothing is known, nothing is excluded');
});

Deno.test('a call we have not read, and rules that could not be read: not checked, never "there is no condition"', () => {
  for (const a of [answer(SMALL, 'GINOP_PLUSZ-9.9.9-26'), grantAnswer({ source_url: null }, CALLS, SMALL, NOW), grantAnswer(grant('GINOP_PLUSZ-2.1.3-24'), null, SMALL, NOW)]) {
    assertEquals(a.verdict, null);
    assertEquals(a.unchecked.length, 9);
    assertStringIncludes(answerText(a), 'nem ellenőriztük, ezért nem tudjuk, van-e kizáró ok. Nézd meg a felhívásban: tevékenységi kör (ágazat), létszám, ');
    assertStringIncludes(answerPrompt(a), 'Eredmény: ennek a kiírásnak a feltételeit nem ellenőriztük\n- Ezeket a feltételeket nem ellenőriztük: tevékenységi kör (ágazat), létszám, ');
    assert(!answerPrompt(a).includes('szövege alapján'));
  }
});

Deno.test('a call whose rules are missing keeps its open points out of the text: the list of what to look up is there already', () => {
  const call = { ...CALLS.find((c) => c.call_code === 'GINOP_PLUSZ-2.1.3-24')!, rules: [] };
  const a = grantAnswer(grant(call.call_code), [call], SMALL, NOW);
  assertEquals([a.verdict, a.checks.length > 0], [null, true]);
  assert(!answerText(a).includes('Ezt még nézd meg'), answerText(a));
});

Deno.test('a condition the text does not have is told so, one whose rule is off is "not checked"', () => {
  const call = structuredClone(CALLS.find((c) => c.call_code === 'GINOP_PLUSZ-2.1.3-24')!);
  call.rules.find((r) => r.condition === 'operating_result')!.active = true;
  const p = answerPrompt(grantAnswer(grant(call.call_code), [call], SMALL, NOW));
  assertStringIncludes(p, '- üzemi eredmény: a felhívás nem szab ilyen feltételt\n');
  assertStringIncludes(p, `- Ezeket a feltételeket nem ellenőriztük: ${SECTOR_CONDITION}, saját tőke\n`);
  call.rules.forEach((r) => (r.active = false));
  assertEquals(grantAnswer(grant(call.call_code), [call], SMALL, NOW).verdict, null, 'no active rule: nothing was checked');
});

Deno.test('the task of the plan names the reason first only when there is one', () => {
  assertEquals(answerTask(answer(SMALL)), { title: 'Kizáró ok: ezt nézd meg először', description: `${answerText(answer(SMALL))}\n${sectorNotice(null)}` });
  for (const p of [FINE, null]) assertEquals(answerTask(answer(p)), { title: 'Nézd át a jogosultsági feltételeket', description: `${sectorNotice(null)}\n${answerText(answer(p))}` });
  const unread = answer(FINE, 'GINOP_PLUSZ-9.9.9-26');
  assertEquals(answerTask(unread), { title: 'Nézd át a jogosultsági feltételeket', description: answerText(unread) }, 'the sector is on its list already');
});

// Ellenőr 15692: a metal-working company was sent to an aquaculture call, and the sector was nowhere.
Deno.test('a call for one sector says so first, in the task and in the prompt, and nobody is ruled out for it', () => {
  const a = answer(FINE, 'MAHOP_PLUSZ-2.4.1-26');
  assertEquals([a.verdict, a.sector], [null, 'halászat, akvakultúra és halfeldolgozás']);
  const task = answerTask(a);
  assertEquals(task.title, 'Nézd meg először, hogy a te ágazatodnak szól-e');
  assert(task.description.startsWith('Ez a kiírás ennek az ágazatnak szól: halászat, akvakultúra és halfeldolgozás. '), task.description);
  assert(task.description.endsWith(answerText(a)));
  assertStringIncludes(answerPrompt(a), '- A kiírás ennek az ágazatnak szól: halászat, akvakultúra és halfeldolgozás. Azt, hogy a cég ide tartozik-e, nem ellenőriztük.');
  assert(!/kizáró ok:/i.test(task.description), 'not a reason against the company');
});

Deno.test('the day is the one in Budapest', () => {
  assertEquals(budapestDay(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
});

Deno.test('the read asks for everything the answer uses; a failed one gives null', async () => {
  const db = (answer: (select: string) => unknown) => ({ from: () => ({ select: answer }) });
  // Like PostgREST: only the columns the select names, in the embedded lists too.
  const only = (row: object, list: string) => Object.fromEntries(Object.entries(row).filter(([k]) => list.split(/,\s*/).includes(k)));
  const asked = (select: string) => CALLS.map((call) => {
    const lists = Object.fromEntries([...select.matchAll(/(\w+):\w+\(([^)]*)\)/g)].map(([, name, list]) => [name, (call[name as 'rules' | 'checks'] as object[]).map((r) => only(r, list))]));
    return { ...only(call, select.replace(/,\s*\w+:\w+\([^)]*\)/g, '')), ...lists };
  });
  assertEquals(await loadCallTexts(db((select) => Promise.resolve({ data: asked(select), error: null }))), CALLS);
  assertEquals(await loadCallTexts(db(() => Promise.resolve({ data: null, error: { code: 'PGRST205' } }))), null);
  assertEquals(await loadCallTexts(db(() => { throw new TypeError('x'); })), null);
});
