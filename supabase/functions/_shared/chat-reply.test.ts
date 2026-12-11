// Marveen 11443, 11446: the check's own sentence in front of the chat's answer, whole once, then a short one.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { CallText, EligibilityProfile } from './eligibility.ts';
import { answerLead, answerText, grantAnswer } from './eligibility-answer.ts';
import { chatAnswerText, chatReply, shortLead } from './chat-reply.ts';
import { claimsEligibility } from './eligibility-claims.ts';

const CALLS = JSON.parse(await Deno.readTextFile(new URL('../../../src/lib/__tests__/fixtures/callTexts.json', import.meta.url))) as CallText[];
const NOW = new Date('2026-12-10T12:00:00Z');
const answer = (profile: EligibilityProfile, code = 'GINOP_PLUSZ-2.1.3-24') =>
  grantAnswer({ source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${code}` }, CALLS, profile, NOW);
const FULL: EligibilityProfile = { yearly_revenue: 90_000_000, avg_headcount: 4, closed_years: 3, closed_years_on: '2026-12-01', project_county: 'Vas', company_size: 'small', legal_form: 'company' };
const EXCLUDED = answer({ yearly_revenue: 5_000_000 });
const ALL = {
  excluded: EXCLUDED,
  unknown: answer({}),
  clear: answer(FULL),
  unread: answer(FULL, 'GINOP_PLUSZ-9.9.9-26'),
};
const turn = (text: string, sender = 'ai') => ({ id: 'x', sender, text });
const ASK = 'Elég az árbevételem?';
const REST = 'A felhívás szövegét érdemes elejétől a végéig elolvasnod, mert a mellékletek listája is abban van.';

Deno.test('every result stands in front of an answer about the conditions, whatever the model wrote', () => {
  for (const [name, a] of Object.entries(ALL)) {
    assertEquals(chatReply(REST, ASK, a, []), `${answerLead(a)}\n\n${REST}`, name);
    assertEquals(chatReply('A létszám az átlagos statisztikai létszám.', 'És nálam?', a, []).startsWith(answerLead(a)), true, name);
    assertEquals(chatReply(REST, 'Mikor zárul?', a, []), REST, `${name}: not about the conditions`);
  }
  assertEquals(chatReply(REST, ASK, null, []), REST, 'no call is discussed');
});

Deno.test('whole once in a conversation, short while the result is the same', () => {
  const words = {
    excluded: 'A kizáró ok továbbra is fennáll: éves árbevétel.',
    unknown: 'Továbbra sem tudjuk, van-e kizáró ok, mert hiányzik hozzá adat.',
    clear: 'Az ellenőrzött feltételekben továbbra sem találtunk kizáró okot.',
    unread: 'Ennek a kiírásnak a feltételeit nem ellenőriztük.',
  };
  for (const [name, a] of Object.entries(ALL)) {
    const short = words[name as keyof typeof words];
    assertEquals(shortLead(a), short);
    assert(!claimsEligibility(short, a), short);
    const first = chatReply(REST, ASK, a, []);
    const second = chatReply(REST, ASK, a, [turn(ASK, 'user'), turn(first)]);
    assertEquals(second, `${short}\n\n${REST}`);
    assertEquals(chatReply(REST, ASK, a, [turn(first), turn(second)]), `${short}\n\n${REST}`, 'the third one too');
    assertEquals(chatReply(REST, ASK, a, [turn(first, 'user')]), first, 'the user quoting it is not us telling it');
  }
});

Deno.test('a changed result is told whole, also when it changes back', () => {
  const a = chatReply(REST, ASK, ALL.excluded, []);
  const b = chatReply(REST, ASK, ALL.clear, [turn(a)]);
  assertEquals(b, `${answerLead(ALL.clear)}\n\n${REST}`);
  assertEquals(chatReply(REST, ASK, ALL.excluded, [turn(a), turn(b)]), a);
  const other = answer({ yearly_revenue: 6_000_000 });
  assertEquals(chatReply(REST, ASK, other, [turn(a)]), `${answerLead(other)}\n\n${REST}`, 'the same reason with another figure');
});

Deno.test("the model's own copy of the result goes, ours stands", () => {
  const lead = answerLead(EXCLUDED);
  assertEquals(chatReply(`**Kizáró ok:** az árbevétel (2026. 11. 13-i szöveg). ${REST}`, ASK, EXCLUDED, []), `${lead}\n\n${REST}`);
  assertEquals(chatReply(`${lead}\n\n${REST}`, ASK, EXCLUDED, []).split('Kizáró ok:').length, 2);
  assertEquals(chatReply('Kizáró ok: éves árbevétel.', ASK, EXCLUDED, []), lead);
  assertEquals(chatReply('Kizáró ok: éves árbevétel', ASK, EXCLUDED, []), lead);
});

// The live answer of 2026-12-10: the result in front, then the same once more in the model's order of words.
Deno.test("the model's near copy of the result goes too", () => {
  const { clear, excluded, unknown, unread } = ALL;
  const day = answerLead(clear).match(/\d{4}\. \d{2}\. \d{2}/)![0];
  assertEquals(chatReply(`Az ellenőrzés a felhívás ${day}-i szövege alapján ezekben a feltételekben nem talált kizáró okot. ${REST}`, ASK, clear, []), `${answerLead(clear)}\n\n${REST}`);
  assertEquals(chatReply(`Ezekben a feltételekben nem találtunk kizáró okot. A felhívás szövege alapján nem találtunk kizáró okot. ${REST}`, ASK, clear, []), `${answerLead(clear)}\n\n${REST}`, 'twice');
  const again = 'A felhívás szövege alapján nem találtunk kizáró okot.';
  assertEquals(chatReply(`${again} ${again} ${again} ${REST}`, ASK, clear, []), `${answerLead(clear)}\n\n${again} ${REST}`, 'two at most');
  assertEquals(chatReply(`Az elvégzett vizsgálat a felhívás szövege alapján ezekben a feltételekben nem talált kizáró okot. ${REST}`, ASK, clear, []), `${answerLead(clear)}\n\n${REST}`, 'a few words of its own');
  assertEquals(chatReply(`Az elvégzett gondos vizsgálat nem talált kizáró okot ezekben a feltételekben. ${REST}`, ASK, clear, []), `${answerLead(clear)}\n\n${REST}`, 'three of nine');
  assertEquals(chatReply(`Az ellenőrzött feltételekben továbbra sem találtunk kizáró okot. ${REST}`, ASK, clear, [turn(answerLead(clear))]), `${shortLead(clear)}\n\n${REST}`);
  for (const [a, t] of [
    [clear, 'Nem találtunk kizáró okot, de a digitális felmérést ki kell töltened a beadás előtt.'],
    [clear, 'Nem ellenőriztük a korábbi támogatásaidat.'],
    [clear, 'Nem ellenőriztük a felmérésed eredményét.'],
    [excluded, 'A kizáró ok megszűnik, ha a következő beszámolódban nagyobb lesz a bevétel.'],
    [excluded, 'A kizáró ok az árbevétel, amelynek 99 000 000 Ft a küszöbe.'],
    [excluded, 'Az éves árbevétel a felhívás szövegében is benne van.'],
    [excluded, 'Éves árbevétel!'],
    [excluded, 'A kizáró ok továbbra is fennáll: éves árbevétel, és érdemes más kiírást keresni a megyédben.'],
    [unknown, 'Az hiányzik még, hogy a beszámolódat feltöltsd a profilodba.'],
    [unread, 'A kizáró okok listája a felhívás 4. fejezetében van.'],
  ] as const) assertEquals(chatReply(`${t} ${REST}`, ASK, a, []), `${answerLead(a)}\n\n${t} ${REST}`, 'says more than ours');
});

Deno.test('a table goes out as a list, with or without a result in front', () => {
  const table = 'Így áll:\n\n| Önerő | Mérték |\n|---|---|\n| Legalább | 30% |\n\nEnnyi.';
  const list = 'Így áll:\n\n- **Legalább:** 30%\n\nEnnyi.';
  assertEquals(chatReply(table, 'Mikor zárul?', null, []), list);
  assertEquals(chatReply(table, 'Mikor zárul?', ALL.clear, []), list);
  assertEquals(chatReply(table, ASK, ALL.clear, []), `${answerLead(ALL.clear)}\n\n${list}`);
});

Deno.test('a claim goes out of the answer; when too little is left, our whole text is the answer', () => {
  assertEquals(chatReply(`A létszámod megfelelő. ${REST}`, 'Mikor zárul?', EXCLUDED, []), `${answerLead(EXCLUDED)}\n\n${REST}`);
  assertEquals(chatReply(`Részt vehetsz benne. ${REST}`, 'Mikor zárul?', EXCLUDED, []), `${answerLead(EXCLUDED)}\n\n${REST}`, 'a claim alone brings the lead');
  const told = [turn(answerLead(EXCLUDED))];
  for (const t of ['Megfelelsz.', 'Szia! Nincs árbevételi küszöb.', 'Igen! Pályázhatsz. Ezért add be!']) {
    for (const history of [[], told]) assertEquals(chatReply(t, ASK, EXCLUDED, history), answerText(EXCLUDED), t);
  }
  assertEquals(chatReply('Megfelelsz.', ASK, null, []), chatAnswerText(null));
  assertEquals(chatReply(`Megfelelsz. ${REST}`, ASK, null, []), `${chatAnswerText(null)}\n\n${REST}`);
  assert(!claimsEligibility(chatAnswerText(null)));
});

// The live answer of 2026-12-10 with made-up figures (Marveen 11545): its judging cells are right and in our words.
Deno.test('the live table: told once, every right cell stays, no orphan point', () => {
  const call = CALLS.find((c) => c.call_code === 'DIMOP_PLUSZ-1.2.3/A-24')!;
  const a = grantAnswer(
    { source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(call.call_code)}` },
    [{ ...call, rules: call.rules.map((r) => (r.condition === 'equity' ? { ...r, active: true } : r)) }], FULL, NOW,
  )!;
  assertEquals([a.verdict, a.results.find((r) => r.condition === 'equity')?.answer], ['nothing_found', 'no_condition']);
  const none = 'Nincs ilyen feltétel';
  const points = [
    '- **Digitális érettségi felmérés:** csak nagyon alacsony vagy alacsony eredménnyel pályázhatsz. Ezt még nem ellenőriztük, a felmérést el kell végezned.',
    '- **Megvalósítás helye:** a fejlesztés helyszínének legalább egy éve bejegyzettnek kell lennie. Ezt nem ellenőriztük, a bejegyzés dátumát még meg kell nézned.',
  ].join('\n');
  const reply = [
    'Az ellenőrzés a felhívás 2024. 12. 06-i szövege alapján ezekben a feltételekben nem talált kizáró okot.', '',
    '| Feltétel | Kiírás | Cég adata | Eredmény |', '|---|---|---|---|',
    '| Éves árbevétel | Legalább 3 000 000 Ft | 90 000 000 Ft | Nem találtunk kizáró okot |',
    `| Létszám | ${none} | 4 fő | ${none} a felhívásban |`, `| Saját tőke | ${none} | – | ${none} a felhívásban |`, '',
    'Ezt még nézd meg (a táblán kívüli feltételek):', points,
    '- Ha még nem kaptál ebből támogatást, pályázhatsz. Ezt nem ellenőriztük.', '',
    'Ha új árbevételt vagy létszámot adsz meg, az ellenőrzést újraszámoljuk.',
  ].join('\n');
  assertEquals(chatReply(reply, 'Megfelel a cégem a feltételeknek?', a, []), [
    answerLead(a), '',
    '- **Éves árbevétel:** Kiírás: Legalább 3 000 000 Ft; Cég adata: 90 000 000 Ft; Eredmény: Nem találtunk kizáró okot',
    `- **Létszám:** Kiírás: ${none}; Cég adata: 4 fő; Eredmény: ${none} a felhívásban`,
    `- **Saját tőke:** Kiírás: ${none}; Cég adata: –; Eredmény: ${none} a felhívásban`, '',
    'Ezt még nézd meg (a táblán kívüli feltételek):', points, '',
    'Ha új árbevételt vagy létszámot adsz meg, az ellenőrzést újraszámoljuk.',
  ].join('\n'));
});
