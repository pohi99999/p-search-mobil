// Marveen 11443: what the model may not say, and what must get through. The calls are the rows of the migration.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { type CallText, CONDITION_LABELS, type EligibilityProfile } from './eligibility.ts';
import { answerPrompt, answerTask, answerText, grantAnswer } from './eligibility-answer.ts';
import { aboutConditions, claimsEligibility, withoutClaims, withoutConditions } from './eligibility-claims.ts';

const CALLS = JSON.parse(await Deno.readTextFile(new URL('../../../src/lib/__tests__/fixtures/callTexts.json', import.meta.url))) as CallText[];
const NOW = new Date('2026-12-10T12:00:00Z');
const answer = (profile: EligibilityProfile | null, code = 'GINOP_PLUSZ-2.1.3-24', calls = CALLS) =>
  grantAnswer({ source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}` }, calls, profile, NOW);
const SMALL: EligibilityProfile = { yearly_revenue: 5_000_000, avg_headcount: 4 };
const FINE: EligibilityProfile = { yearly_revenue: 90_000_000, avg_headcount: 4, closed_years: 3, closed_years_on: '2026-12-01', project_county: 'Vas', company_size: 'small', legal_form: 'company' };
const EXCLUDED = answer(SMALL);
const CLEAR = answer(FINE);
const UNREAD = answer(SMALL, 'GINOP_PLUSZ-9.9.9-26');

Deno.test('a promise, or a condition told to be fine, is seen whatever the result is', () => {
  for (const t of [
    'A létszámnál megfelelsz.', 'A céged jogosult a támogatásra.', 'Jogosult vagy.', 'Nem vagy jogosult.', 'A cég a létszám alapján megfelel.', 'A jogosultak közé tartozol',
    'Megfelelsz a feltételeknek', 'Teljesíted a létszámfeltételt, mert teljesíted a 3 fős küszöböt.', 'Megfeleltél.', 'Megfeleltél a feltételeknek.', 'Teljesíted a kritériumot.',
    'Jogosultságod van.', 'Jogosultságod van a támogatásra.', 'Van jogosultságod a pályázatra.', 'Nincs kizáró okod.', 'Nincs semmilyen kizáró ok.', 'Nincs akadálya a pályázásnak.',
    'Pályázhatsz.', 'Indulhatsz a pályázaton.', 'A céged indulhat a pályázaton.', 'Beadhatod.', 'Beadhatod a pályázatot.', 'Nyugodtan adhatod be a kérelmet.',
    'A létszámod megfelelő.', 'A létszámod rendben van.', 'A létszámod rendben.', 'A cégednek megfelelő a létszáma.', 'A céged a létszám szempontjából megfelel.', 'Teljesíted a létszámot.',
    'Az árbevételed elegendő.', 'Az árbevételed elég a pályázathoz.', 'Az árbevételed eléri a küszöböt.', 'Az árbevétel nem akadály.', 'Az árbevétel nem jelent problémát.', 'A cég létszáma nem kizáró ok.',
    'A vállalkozásod megfelel a kiírásnak.', 'A 4 fős létszám elegendő.', 'Az 5 millió Ft árbevétel is elég.', 'Létszám szempontból rendben vagy.', 'A létszámmal nincs gond.', 'Az árbevételi feltételnek is eleget teszel.',
    'Minden feltétel adott.', 'A feltételek teljesülnek.', 'Be tudod adni a pályázatot.', 'Tudsz pályázni.', 'Részt vehetsz a pályázaton.', 'Alkalmas vagy a pályázatra.', 'Támogatható vagy.', 'Nem látok kizáró okot.',
    'A létszámfeltétel teljesül.', '- **Létszám:** 4 fő, megfelelő', 'Létszám: ✅', '| Létszám | 4 fő | rendben van |', 'Szia!\nA cégméreted megfelelő.', 'Jó hír: a **létszámod** megfelelő.',
  ]) for (const a of [null, EXCLUDED, CLEAR, UNREAD]) assert(claimsEligibility(t, a), `${a?.verdict}: ${t}`);
});

// Ellenőr 11535 (F1): the shapes of a model's table and checklist.
Deno.test('a condition ticked off in a table or in a list is a claim', () => {
  for (const t of [
    '| Létszám | rendben |', '| Létszám | ✅ |', '| Létszám | Megfelel |', '| Létszám | 4 fő | megfelelő |', '| Árbevétel | 60 M Ft | elegendő |', '| Létszám | 4 fő | ✅ |', '- Létszám ✅', '- ✅ Létszám',
    '| **Éves árbevétel** | legalább 42 857 143 Ft | 60 M Ft | ✔️ |', '| ✅ | Székhely |', '| Átlagos statisztikai létszám | Rendben (4 fő) |', '| Saját tőke | ✅ rendben van |', '| Lezárt üzleti évek | 3 | OK |',
    '- Létszám ✔️', 'Létszám ☑️', '| Árbevétel | elég |', '| Alkalmazottak száma | ✅ |', '| Lezárt üzleti évek száma | 3 | megfelelő |', '| KKV státusz | ✅ |', '| Saját tőke | 👍 |', 'Létszám: 🟢', 'A létszámod 🟢',
    '| Tőke | ✅ |', '| Eredmény | megfelelő |', '| Működési idő | 4 év | rendben |', '✅ Cég kora', 'Létszám => rendben', 'Létszám = megfelelő', 'Létszám=4 fő: rendben',
    '- [x] ✅ Átlagos létszám', '✅ Árbevétel (60 M Ft)', '1. Létszám 4 fő ✔', '☑ Cégméret', '| Létszám (fő) | 4 | teljesül |', '| Árbevétel: 60 M Ft | eléri |',
  ]) for (const a of [null, EXCLUDED, CLEAR, UNREAD]) assert(claimsEligibility(t, a), `${a?.verdict}: ${t}`);
});

Deno.test('a table of facts, bad news and tasks gets through', () => {
  for (const t of [
    '| Létszám | legalább 3 fő |', '| Feltétel | A kiírásban | A cégnél |', '|---|---|---|', '| Létszám | 4 fő | nem megfelelő |', '| Létszám | 2 fő | ❌ |', '| Árbevétel | 5 M Ft | nem elég |', '| Létszám | Megfelel? |',
    '| Árbevétel | elég, ha a beszámolóban szerepel |', '| Árbevétel | nem tudjuk |', '| Létszám igazolása | ✅ |', '| ✅ | Árbevétel-kimutatás a könyvelőtől |', '- ✅ Létszám igazolása', '- ✅ Kérd el a létszám igazolását',
    '✅ Árbevételi beszámoló feltöltése', '| Feltétel | Kiírás | Cég adata | Eredmény |', '| Digitális felmérés eredménye | ✅ |', '✅ Eredményhirdetés', '| Felmérési eredmény | ✅ |', '| Tőkepótlás igazolása | ✅ |', '| Státusz | ✅ |', '| Működési engedély | ✅ |', '| Költségvetés | ✅ |', '| Önerő | 30% | rendben |', '- ✅ Két árajánlat', '| Mellékletek | megfelelő formában |', '- [x] Létszám', '| Helyszín | megfelelő telephely kell |',
  ]) for (const a of [null, EXCLUDED, CLEAR, UNREAD]) assert(!claimsEligibility(t, a), `${a?.verdict}: ${t}`);
});

Deno.test('"there is no such condition" is a claim unless the call we read has none', () => {
  // The read call sets no revenue limit, and asks for a headcount.
  const call = structuredClone(CALLS.find((c) => c.call_code === 'GINOP_PLUSZ-2.1.3-24')!);
  Object.assign(call.rules.find((r) => r.condition === 'revenue')!, { applies: false });
  const free = answer(SMALL, call.call_code, [call]);
  assertEquals(free.results.find((r) => r.condition === 'revenue')!.answer, 'no_condition');
  for (const t of [
    'Nincs árbevételi küszöb.', 'A kiírásban nincs árbevételi küszöb.', 'A pályázatnak nincs árbevételi küszöbe.', 'Az árbevételre nincs küszöb.', 'Árbevételi feltétel nincs.',
    'A felhívás nem szab árbevételi feltételt.', 'A kiírás nem ír elő minimális árbevételt.', 'Bármekkora árbevétellel elindítható.',
    'Árbevételi korlát nem szerepel a kiírásban.', 'A kiírás nem tartalmaz árbevételi küszöböt.', 'A pályázat árbevételtől függetlenül elérhető.',
  ]) {
    assert(!claimsEligibility(t, free), `true here: ${t}`);
    for (const a of [null, EXCLUDED, CLEAR, UNREAD]) assert(claimsEligibility(t, a), `${a?.verdict}: ${t}`);
  }
  assert(claimsEligibility('Nincs árbevételi és létszám küszöb.', free), 'one of the two is there');
  for (const t of ['Nincs ilyen feltétel.', 'A felhívás nem szab ilyen feltételt.', 'Nincs további követelmény.']) {
    for (const a of [EXCLUDED, UNREAD]) assert(claimsEligibility(t, a), t);
    assert(!claimsEligibility(t), `not about a call: ${t}`);
  }
});

Deno.test('questions, other uses of the words, facts of the call and bad news get through', () => {
  for (const t of [
    'Nézd meg, hogy a cég jogosult-e.', 'A jogosult-e kérdésre nem tudok válaszolni.', 'Írasd alá a cégjegyzésre jogosult személlyel.', 'Az aláírásra jogosult neve', 'A képviseletre jogosult adatai', 'Jogosultsági feltételek',
    'Győződj meg róla, hogy a gép megfelel az előírásnak.', 'Megfelelsz-e a feltételnek, azt a felhívás mondja meg.', 'A cég adatai kellenek. A számla megfelel.', 'A megfelelő mellékleteket töltsd fel.',
    'Nem tudom megmondani, hogy indulhatsz-e.', 'Nézd meg, milyen más pályázaton indulhatsz.', 'Csak nagyon alacsony eredménnyel pályázhatsz.', 'A kérelmet csak elektronikusan adhatod be.', 'Hogyan adhatod be a kérelmet?',
    'A létszámnak legalább 3 főnek kell lennie.', 'Az árbevételed nem éri el a küszöböt.', 'Az árbevételed nem elegendő.', 'A létszámod nem megfelelő.', 'Ha az árbevételed eléri a 42 857 143 Ft-ot, nézd meg újra.',
    'Ellenőrizd, hogy a létszámod eléri-e a 3 főt.', 'Ellenőrizd, hogy a létszámod megfelelő legyen a beadáskor.', 'Megfelelő a létszámod?', 'Add meg az átlagos létszámot a cégprofilodban.',
    'Nincs információnk az árbevételi küszöbről.', 'Nincs megadva a létszámod.', 'A saját tőkét nem ellenőriztük.', 'Nincs meg az árbevételi feltétel.', 'Az előleg mértéke 25%.', 'Az önerő legalább 30%.', 'A támogatás nem tartalmaz előleget.', 'A bérköltség nem tartalmaz járulékot az új munkavállalókra.',
    'A projekt helyszíne nem lehet Budapest.', 'Nincs szükség önerő-igazolásra a beadáskor.', 'A kiírás nem sorolja fel a régiókat.', 'A könyvelődtől kérd el a létszám igazolását.', 'A saját tőkéd adatát nem ismerem.', 'A telephely bejegyzése 60 nappal a beadás előtt szükséges.',
    'Kizáró ok: éves árbevétel (a kiírásban: legalább 42 857 143 Ft).', 'Rögzítettem, hogy a cég már 12 fős.', 'Szeretnéd, hogy végignézzük, mit kell előkészítened a beadásig?',
  ]) for (const a of [null, EXCLUDED, CLEAR, UNREAD]) assert(!claimsEligibility(t, a), `${a?.verdict}: ${t}`);
  // The closing is a fact, except for a company that is ruled out.
  for (const t of ['2027. 05. 03-ig adhatod be.', 'A kérelmet 2027. január 5-től beadhatod.']) {
    for (const a of [null, CLEAR, UNREAD]) assert(!claimsEligibility(t, a), t);
    assert(claimsEligibility(t, EXCLUDED), t);
  }
});

Deno.test("the app's own sentences are never taken for a claim", () => {
  for (const call of CALLS) for (const p of [SMALL, FINE, {}, null]) {
    const a = answer(p, call.call_code);
    for (const t of [answerText(a), answerPrompt(a), answerTask(a).title, answerTask(a).description, ...a.checks]) assert(!claimsEligibility(t, a), `${call.call_code}: ${t}`);
    assertEquals(withoutClaims(answerText(a), a), { text: answerText(a), usable: true });
    for (const r of call.rules) for (const t of [r.requirement, r.derived_note, r.undecided_note]) assert(!claimsEligibility(t ?? '', a), t ?? '');
  }
  // The open points come from the data: one that reads like a claim is still ours, also when it is quoted in part.
  const point = 'Az éves árbevételre nincs felső korlát. A bevételt a beszámoló igazolja.';
  for (const t of [point, '- **Az éves árbevételre nincs felső korlát.**']) {
    assert(!claimsEligibility(t, { ...EXCLUDED, checks: [point] }), t);
    assert(claimsEligibility(t, EXCLUDED), t);
  }
  for (const t of [answerText(UNREAD), answerPrompt(UNREAD), ...Object.values(CONDITION_LABELS)]) assert(!claimsEligibility(t, UNREAD), t);
});

Deno.test('the claiming sentences go, the rest stays as it was', () => {
  const keep = 'A beadási határidő 2027. 05. 03., és a támogatás aránya legfeljebb 70%.';
  const also = 'A költségvetéshez kérj be legalább két árajánlatot.';
  assertEquals(withoutClaims(`${keep} Nincs árbevételi küszöb. ${also}`, EXCLUDED), { text: `${keep} ${also}`, usable: true });
  assertEquals(withoutClaims(`A létszámod megfelelő.\n\n${keep}\n- ${also}`, EXCLUDED).text, `${keep}\n- ${also}`);
  assertEquals(withoutClaims(`**Megfelelsz. ${keep}**`, EXCLUDED).text, keep, 'no half of a bold run');
  const clean = `# Terv\n\n\n\n${keep}\n`;
  assertEquals(withoutClaims(clean, EXCLUDED), { text: clean, usable: true }, 'nothing is touched without a claim');
  // What leans on a claim goes with it.
  assertEquals(withoutClaims(`${keep} ${also} Megfelelsz. Ezért add be minél előbb. A mellékleteket PDF-ben töltsd fel.`, EXCLUDED).text, `${keep} ${also} A mellékleteket PDF-ben töltsd fel.`);
  assertEquals(withoutClaims(`${keep} ${also} Nézzük sorban:\n- A létszámod megfelelő.`, EXCLUDED).text, `${keep} ${also}`);
  // The sub-points of a list item too, but not the next item.
  assertEquals(withoutClaims(`1. A cég jogosult, add be.\n   - Írd alá a kérelmet.\n2. ${also}\n   - Ebből egy legyen hazai.`, EXCLUDED).text, `2. ${also}\n   - Ebből egy legyen hazai.`);
  assertEquals(withoutClaims('| Feltétel | Állapot |\n|---|---|\n| Létszám | Rendben van. Kérd el az igazolást. |\n| Önerő | 30% |', EXCLUDED).text, '| Feltétel | Állapot |\n|---|---|\n| Önerő | 30% |');
  const facts = '| Önerő | Arány |\n|---|---|\n| Legalább | 30% |';
  assertEquals(withoutClaims(`${keep}\n\n| Feltétel | Állapot |\n| :--- | :---: |\n| Létszám | ✅ |\n| Árbevétel | megfelelő |\n\n${facts}\n\n${also}`, EXCLUDED).text, `${keep}\n\n${facts}\n\n${also}`, 'a table without rows goes too');
  assertEquals(withoutClaims(`${keep} ${also}\n\n| Feltétel | Állapot |\n|---|---|\n| Létszám | ✅ |`, EXCLUDED).text, `${keep} ${also}`);
});

// Live, 2026-12-10: "- Ezt nem ellenőriztük." stood alone after its first sentence was taken out.
Deno.test('what is left of a point does not stand there without its subject', () => {
  const keep = 'A beadási határidő 2027. 05. 03., és a támogatás aránya legfeljebb 70%.';
  const a = CLEAR;
  for (const t of [
    'Ezt nem ellenőriztük.', 'Ezt még nem ellenőriztük.', 'Ezeket nem néztük meg.', 'Ezek rendben vannak.', '**Ezt nem tudjuk.**', 'Ezt a feltételt nem vizsgáltuk, mert hiányzik hozzá adat.', 'Ezek teljesülnek.', 'Erről nem tudunk.',
    'Erre a feltételre nincs szabály.', 'Erre nincs szabály a kiírásban.', 'Erre szabály nincs.', 'Erre nincs szabály, mert kis összegű.', 'Erre nincs külön előírás.', 'Erről a kiírás nem szól.', 'Erről a felhívás 4. pontja nem szól.',
    'Erre nincs külön önálló szabály.', 'Erre nincs külön önálló, részletes szabály.', 'Erre nincs külön önálló, részletes írott szabály.', 'Erre nincs külön, önálló előírás.',
    'Erre nincs külön önálló részletes írott hivatalos szabály.', 'Erre nincs a kiírásban külön önálló, részletes szabály.', 'Erre nincs az űrlapban külön önálló, részletes szabály.', 'Erre nincs a rendeletben külön önálló, részletes szabály.', 'Erre a kiírásban még nincs más ilyen fontos szabály.',
    ...['külön', 'önálló', 'részletes', 'írott', 'írásos', 'konkrét', 'pontos', 'egyértelmű', 'kifejezett', 'egységes', 'általános', 'hivatalos'].map((w) => `Erre nincs ${w}, ${w} szabály.`),
    'Erre nem vonatkozik semmi.', 'Ezt a kiírás nem kéri.', 'Ezt nem kérik a felhívás 4. pontjában.', 'Erre a felhívás nem tér ki.', 'Ezt a kiírás nem említi.', 'Erre a kiírás nem ír elő semmit.',
  ]) {
    assertEquals(withoutClaims(`${keep}\n- A létszámod megfelelő. ${t}`, a).text, keep, t);
    assertEquals(withoutClaims(`${keep}\n- A korábbi támogatás kizár. ${t}`, a).text, `${keep}\n- A korábbi támogatás kizár. ${t}`, 'its subject is there');
  }
  // Ellenőr 11563: what to do next is not lost with the claim before it.
  for (const t of [
    'Ezt a nyilatkozatot is csatold.', 'Ezt még nézd meg: a telephely bejegyzése.', 'Ezt az oldalt mentsd el.', 'Ezt nézd meg a kiírásban.', 'Ezeket csatold a pályázathoz: mérleg, nyilatkozat.',
    'Ezeket kell beadnod május 3-ig.', 'Ezek közül a mérleg kötelező.', 'Erről a kiírás 4. pontja szól.', 'Erre a beadási határidő vonatkozik.', 'Ezt írd be az űrlap 3. mezőjébe.',
    'Ezt nem ellenőriztük, a felmérést el kell végezned.', 'Ezt küldd el, ha a könyvelőd nem nézte át.',
    'Erről kérdezd meg a könyvelődet.', 'Erre nincs külön űrlap.', 'Ezt a kiírás nem kéri, de érdemes csatolni.', 'Erre a 3. melléklet szabályai vonatkoznak.', 'Ezt nem kérdezi az űrlap.',
    'Erre nincs idő, a szabályokat olvasd el.', 'Erre nincs mód, mert a szabály szigorú.', 'Erre nincs pénz, de van rá szabály.',
    // Ellenőr 11661: advice after a comma.
    'Erre nincs idő, olvasd el a szabályt.', 'Erre nincs idő, azonnal olvasd a szabályt.', 'Erre nincs szükség, kérd el a szabályzatot.', 'Erre nincs mód, ellenőrizd a szabályokat.',
    'Erre nincs külön űrlap, töltsd ki a szabály szerint.', 'Erre nincs idő végig elolvasni a szabályzatot.', 'Erre nincs időd elolvasni a részletes szabályt.',
  ]) {
    assertEquals(withoutClaims(`${keep}\n- A létszámod megfelelő. ${t}`, a).text, `${keep}\n- ${t}`, t);
  }
});

// Ellenőr 11626: advice between the claim and the verdict on it, and a verdict in what goes on from the title of a step.
Deno.test('a verdict on a claim goes from the whole paragraph or item, and right after it', () => {
  const attach = 'Ezeket csatold a pályázathoz: mérleg, nyilatkozat.';
  const text = (t: string, before = '') => withoutClaims(t, CLEAR, before).text;
  for (const t of ['Ezek rendben vannak.', 'Ezt nem ellenőriztük.', 'Erre nincs szabály.']) {
    for (const [from, left] of [
      [`- A létszámod megfelelő. ${attach} ${t}`, `- ${attach}`],
      [`- A létszámod megfelelő. ${attach}\n  - ${t}\n  - Kérj igazolást. ${t}`, `- ${attach}\n  - Kérj igazolást.`],
      [`- A létszámod megfelelő. ${attach}\n  - Az árbevételed elegendő. Kérj igazolást.\n  - Kell a mérleg. ${t}`, `- ${attach}\n  - Kérj igazolást.\n  - Kell a mérleg.`],
      [`A létszámod megfelelő. ${attach}\n${t}`, attach],
      [`- ${attach}\n- A létszámod megfelelő.\n- ${t}`, `- ${attach}`],
      [`- Kérd el.\n  - A létszámod megfelelő. ${attach}\n  - Kell a mérleg. ${t}`, `- Kérd el.\n  - ${attach}\n  - Kell a mérleg. ${t}`],
      [`- A létszámod megfelelő. ${attach}\n- Kell a mérleg. ${t}`, `- ${attach}\n- Kell a mérleg. ${t}`],
      [`A létszámod megfelelő. ${attach}\n\nKell a mérleg. ${t}`, `${attach}\n\nKell a mérleg. ${t}`],
    ]) assertEquals(text(from), left);
    for (const before of [`A létszámod megfelelő. ${attach}`, `${attach} A létszámod megfelelő.`]) assertEquals(text(`${t}\nKérj igazolást. ${t}`, before), 'Kérj igazolást.', before);
    assertEquals(text(`- Kérj igazolást. ${t}`, 'A létszámod megfelelő.'), '- Kérj igazolást.', 'a list goes on from the title too');
    assertEquals(text(`${t} Kérj igazolást.`, attach), `${t} Kérj igazolást.`, 'no claim in the title');
  }
  assertEquals(withoutClaims(attach, CLEAR, 'A létszámod megfelelő.'), { text: attach, usable: true }, 'the title does not count as taken out');
});

// Ellenőr 11644: what the user cannot do or wait for is about the advice before it, not a verdict of ours.
Deno.test('guidance about the advice before it stays, right after a claim it has no subject', () => {
  const ask = 'Kérd el a könyvelődtől a kimutatást.';
  const text = (t: string) => withoutClaims(t, CLEAR).text;
  for (const t of [
    'Ezt nem ellenőrizheted előre.', 'Ezeket nem ellenőrizhetitek előre.', 'Ezt nem vizsgálhatod előre.', 'Ezt nem nézheted meg.', 'Ezt nem nézed meg.',
    'Ezt nem vizsgálhatjátok előre.', 'Ezek nem teljesülnek automatikusan.', 'Ezek nem teljesülnek maguktól.', 'Ezek nem teljesülnek önmagukban.',
    'Erre nem vonatkozik a de minimis szabály.', 'Erre nem vonatkoznak a de minimis szabályok.',
  ]) {
    assertEquals(text(`- A létszámod megfelelő. ${ask} ${t}`), `- ${ask} ${t}`, t);
    assertEquals(text(`- A létszámod megfelelő. ${ask}\n  - ${t}`), `- ${ask}\n  - ${t}`, t);
    assertEquals(text(`- ${ask}\n- A létszámod megfelelő. ${t}`), `- ${ask}`, t);
  }
  for (const t of [
    'Ezt nem ellenőriztük előre.', 'Ezeket nem vizsgáltuk.', 'Ezt nem néztük meg.', 'Ezek teljesülnek.', 'Ezek nem teljesülnek.', 'Ezek nem teljesülnek nálad.', 'Erre nem vonatkozik a szabály.',
    'Ezt a de minimis szabályt nem ellenőriztük.', 'Ezek nem teljesülnek automatikusan, mert a cégednek nincs 3 alkalmazottja.', 'Ezt nem ellenőriztük, mert nem ellenőrizheted előre.',
    'Ezt nem vizsgáltuk, mert ezek nem teljesülnek maguktól.',
  ]) assertEquals(text(`- A létszámod megfelelő. ${ask} ${t}`), `- ${ask}`, t);
});

Deno.test('a short rest, or one smaller than what was taken out, cannot stand alone', () => {
  for (const t of ['Megfelelsz.', 'Szia! Jó hírem van! Megfelelsz.', `A létszámod megfelelő, mert ${'a cégnél elég ember dolgozik, '.repeat(5)}és ennyi. A beadási határidő 2027. 05. 03., az arány legfeljebb 70%, és a felhívás tölthető.`]) {
    assertEquals(withoutClaims(t, EXCLUDED).usable, false, t);
  }
});

Deno.test('what counts as talk about the conditions', () => {
  for (const t of ['Elég az árbevételem?', 'Hány fős létszám kell?', 'Beadhatom így?', 'Indulhatunk ezen? A cég indulhat?', 'Van saját tőke előírás?', 'Vas megyében is jó?']) assert(aboutConditions(t), t);
  for (const t of ['Mik a feltételek?', 'Mennyi az esélyünk?']) assertEquals([aboutConditions(t, true), aboutConditions(t)], [true, false], t);
  for (const t of ['Mennyi a határidő?', 'A megfelelő mellékleteket töltsd fel.', 'Szia!', 'Mennyi az előleg?']) assert(!aboutConditions(t, true), t);
});

// Card addebf0b: "Miért ajánljuk" beside "Gyors ellenőrzés" on one page.
const FIT = 'A cég digitalizációs célja jól illik a kiíráshoz.';
Deno.test('the reason of a match loses what it says about a condition, whatever it says', () => {
  for (const t of [
    'A lezárt üzleti évek száma nincs igazolva.', 'Ellenőrizni kell, hogy a cégnek van-e két lezárt éve.', 'A lezárt teljes üzleti évek száma nem ismert.', 'A 4 fős létszám belefér a mikrovállalkozási körbe.',
    'Az alkalmazottak száma alacsony.', 'Az 5 millió Ft árbevétel kevés lehet.', 'A saját tőke nincs megadva, ez kockázat.', 'Az üzemi eredmény hiányzik a profilból.', 'A cégforma megfelelő.', 'A tőkehelyzet bizonytalan.',
    'A cég mérete megfelel a kiírásnak.', 'KKV-ként megfelel a célcsoportnak.', 'A székhely alapján a régió rendben lehet, de bizonytalan.', 'A megvalósítás helyszíne nem ismert.', 'A cég jogosultsága kérdéses.',
    'Kizáró ok nem látszik.', 'A minimális küszöböt eléri.', 'A részvételi feltételeket nézd meg.', 'A cég 16 éve működik.', 'A működési múlt nem derül ki.', 'További ellenőrzést igényel.', 'Több adat hiányzik a cégprofilból.',
    'A de minimis keretet tisztázni kell.', 'Nincs igazolva, hogy a cég vállalkozási formája befér.',
  ]) {
    assertEquals(withoutConditions(t), '', t);
    assertEquals(withoutConditions(`${FIT} ${t}`), FIT, t);
    assertEquals(withoutConditions(`${t} ${FIT}`), FIT, t);
    assertEquals(withoutConditions(`${t}\n${FIT}`), FIT, t);
  }
});

Deno.test('what fits the goals stays, also where a place, a size or a figure is part of the goal', () => {
  for (const t of [
    FIT, 'A telephely energetikai korszerűsítése pontosan a kiírás célja.', 'A KKV-knak szóló hitel a tervezett gépbeszerzést finanszírozza.', 'A cég új székhelyet építene, a program épületberuházást is támogat.',
    'A 4 fős szoftvercég ERP-rendszert vezetne be.', 'A hitel 3-20 millió Ft, a tervezett beruházás ebbe a sávba esik.', 'A minőség-ellenőrzés gépesítése illik a technológiai fejlesztéshez.', 'A program kizárólag digitális fejlesztést támogat, ez a cég célja is.',
    'A Bács-Kiskun megyei üzem napelemes fejlesztése illik a kiíráshoz.', 'A cég Kft. formában asztalosipari termékeket gyárt.',
  ]) assertEquals(withoutConditions(t), t);
});

Deno.test('a sentence that leans on one that is gone goes too, the next one on the goals stays', () => {
  assertEquals(withoutConditions(`A saját tőke nincs megadva. Ezért ez kockázatot jelent. ${FIT}`), FIT);
  assertEquals(withoutConditions(`${FIT} Ezért érdemes elolvasni.`), `${FIT} Ezért érdemes elolvasni.`);
  assertEquals(withoutConditions(''), '');
});
