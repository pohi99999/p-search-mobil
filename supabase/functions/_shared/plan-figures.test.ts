// What the plan may count (card addebf0b). The data are the live case of 2027-01-01, with a made-up company.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { givenFigures, inventedFigures, withoutInventedFigures } from './plan-figures.ts';

const GIVEN = givenFigures(`Cégnév: Próba Kft.
Alkalmazottak száma: 2 fő
Éves árbevétel: 10 000 000 Ft
Támogatás összege: 7 500 000 Ft – 94 400 000 Ft
Beadási határidő: 2027. 10. 31. 17:59
Pályázat leírása: 15. sora alapján 75%-os intenzitás. Egy lezárt üzleti évvel, és min. 3 fő. A (EU) 2021/1139 rendelet.`);

Deno.test('a given figure may stand in other words, and the rest of a percentage too', () => {
  for (const t of [
    '7 500 000 Ft', '7,5–94,4 millió Ft', '7,5 M Ft és 94,4 millió forint között', '10 millió Ft árbevétel', '75 százalék', 'a saját forrás 25%', 'legalább három fő',
    '2027. 10. 31-ig', '2027. október 31-ig', 'október 31. 17:59', 'októberben', '2027-ben', 'hetvenöt százalék', 'tízmillió forint', 'a támogatás háromnegyede', 'a költségek negyede saját forrás', 'a negyedik negyedévben', 'a 2027. IV. negyedévben', 'a 2027. 4. negyedévben', 'GINOP Plusz-1.1.5-24', 'egy árajánlat', '1 hét',
  ]) assertEquals(inventedFigures(t, GIVEN), [], t);
});

Deno.test('no figure: an ordinary word, a list number, and a step\'s own pace', () => {
  for (const t of ['Négy gépre van szükséged', 'kilenc részből áll az ajánlat', 'Az ajánlatot a kilenc fél írja alá.', 'Kilenc helyre telepítsd a gépeket.', 'Egy helyről is kérhetsz ajánlatot.', 'két részből áll az ajánlat', 'Készíts negyedéves beszámolót a projektről.', 'Küldj féléves jelentést a támogatónak.', 'Tegyél félre időt a negyedéves áfabevallásra.', 'Az ajánlatot a két fél írja alá.', 'Az árajánlatot két aláírással kérd.',
    'Az ajánlatban legyen két külön sor a gépre és a szerelésre.', 'Hasonlítsd össze az ajánlatokat két oldalról: ár és garancia.', 'Kérj ajánlatot, majd a két legjobbat hasonlítsd össze.', 'Az ajánlatban a három legfontosabb adat: ár, határidő, garancia.', 'Az ajánlatkérő levelet két változatban írd meg.',
    'két szempont szerint hasonlítsd össze az ajánlatokat', 'a hét végéig kérj ajánlatot', 'a hét első napján', 'ami hat az ajánlatra', 'negyedévente', 'a munka felét', 'Az 5. lépésben', 'Ipar 4.0', '24/7', '3D nyomtató', 'két részből áll', 'hétfőn', 'évente', 'a hatékony munka', '3. Készíts költségtervet', '### 4) Terv', '**5. Lépés**', 'Időzítés: 2 hét', '- **Határidő:** a beadási határidő előtt 3 héttel']) {
    assertEquals(inventedFigures(t, GIVEN), [], t);
  }
});

Deno.test('a made-up figure is found, also when the same number is given for something else', () => {
  for (const t of [
    'két árajánlat', '2 árajánlatot', '2–3 árajánlat', 'legalább három, egymástól független ajánlat', '50%', '6 hónap', 'három évre', '2 héttel a beadás előtt', 'nettó 200 000 Ft',
    // the word orders that got through (Ellenőr 15816), and numbers of more than one part
    'két piaci árajánlat', 'két céges árajánlat', 'két összehasonlítható árajánlat', 'legalább két, tételes árajánlat', 'két vagy több ajánlat', 'Legalább két beszállítótól kérj árajánlatot', 'árajánlat legalább két szállítótól', 'Két gyártótól kérj be ajánlatot', 'ajánlat két-három kivitelezőtől',
    'Az árajánlatok száma legalább kettő legyen', 'Kérj árajánlatot, legalább kettőt', 'Az ajánlatokból legalább négyet csatolj', 'Négy helyről kérj ajánlatot', 'Kérj árajánlatot kb. két helyről', 'Két helyről kérj ajánlatot', 'Kérj árajánlatot 2 különböző forrásból', 'ajánlat két vagy több vállalkozástól', 'Az árajánlatok száma legalább 2 legyen', 'két cégszerűen aláírt árajánlat', 'tucatnyi árajánlat', 'két milliárd forint', 'ötszáz ezer forint', 'ötezer euró',
    'Huszonhat százalékos előleg, harminc százalék önerő', 'legalább tizennégy nap', 'ötmillió forint', 'százmillió forint', 'kétszázötvenmillió Ft', 'öt millió forint', 'másfél millió forint', 'a támogatás egyharmada', 'az előleg a támogatás fele', 'fél évig', 'féléves futamidő', 'negyedéves türelmi idő', 'küldd el az ajánlatkérést két helyre', 'hat helyről kérj ajánlatot', 'másfél év', 'két és fél év', 'negyedéven belül', '2027. I. negyedévében', 'első negyedév',
    'egy éven belül', 'hathavi árbevétel', 'hároméves', 'két lezárt üzleti év', '30 napos érvényes ajánlat', '300 000 euró',
    '2027. 03. 15-ig', 'október 15-ig', 'novemberben', 'Határidő: 2027. 09. 01.', '5 fő', '12 taggal', '17 oldal',
  ]) assertEquals(inventedFigures(t, GIVEN).length > 0, true, t);
});

// Ellenőr 15816: the original fault in 15 word orders. Nine of them got through a list of words.
Deno.test('no word order keeps a made-up count of offers, and what is left is a whole sentence', () => {
  for (const [line, left] of [
    ['Kérj legalább két árajánlatot.', 'Kérj árajánlatokat.'],
    ['Kérj árajánlatot legalább két szállítótól.', 'Kérj árajánlatot több szállítótól.'],
    ['Legalább két beszállítótól kérj árajánlatot.', 'Több beszállítótól kérj árajánlatot.'],
    ['Kérj be két céges árajánlatot.', 'Kérj be céges árajánlatokat.'],
    ['Kérj legalább 2 szállítótól ajánlatot.', 'Kérj több szállítótól ajánlatot.'],
    ['Szerezz be ajánlatot minimum 2 cégtől.', 'Szerezz be ajánlatot több cégtől.'],
    ['Az árajánlatok száma legalább kettő legyen.', ''],
    ['Kérj ajánlatot két-három kivitelezőtől.', 'Kérj ajánlatot több kivitelezőtől.'],
    ['Kérj 2 db árajánlatot.', 'Kérj árajánlatokat.'],
    ['Kérj két összehasonlítható árajánlatot.', 'Kérj összehasonlítható árajánlatokat.'],
    ['Kérj két piaci árajánlatot.', 'Kérj piaci árajánlatokat.'],
    ['Kérj legalább két, tételes árajánlatot.', 'Kérj tételes árajánlatokat.'],
    ['Két gyártótól kérj be ajánlatot.', 'Több gyártótól kérj be ajánlatot.'],
    ['Kérj 2 részletes árajánlatot.', 'Kérj részletes árajánlatokat.'],
    ['A beszerzéshez kettő ajánlat elég.', ''],
  ]) {
    assertEquals(withoutInventedFigures(line, GIVEN), left, line);
    assertEquals(inventedFigures(left, GIVEN), [], left);
  }
});

Deno.test('what is made up goes: the number before an offer, the sentence elsewhere, and an empty item with its sub-points', () => {
  const clean = (t: string) => withoutInventedFigures(t, GIVEN);
  assertEquals(clean('5. **Kérj árajánlatot.** Kérj legalább két árajánlatot a főbb tételekre, és jegyezd fel őket.'), '5. **Kérj árajánlatot.** Kérj árajánlatokat a főbb tételekre, és jegyezd fel őket.');
  assertEquals(clean('- Három, egymástól független árajánlat kell.'), '- Egymástól független árajánlat kell.');
  assertEquals(clean('Kérj be két piaci árajánlatot.'), 'Kérj be piaci árajánlatokat.');
  assertEquals(clean('Legalább két beszállítótól kérj árajánlatot.'), 'Több beszállítótól kérj árajánlatot.');
  assertEquals(clean('Kérj ajánlatot két-három kivitelezőtől.'), 'Kérj ajánlatot több kivitelezőtől.');
  assertEquals(clean('A két szállítótól kérj számlát. Küldd el.'), 'Küldd el.');
  assertEquals(clean('A három ajánlat közül válaszd a legjobbat. Az 5 árajánlatot csatold.'), 'Az ajánlatok közül válaszd a legjobbat. Az árajánlatokat csatold.');
  assertEquals(clean('A három ajánlat megérkezik. A beszerzéshez két ajánlat elég. Küldd el.'), 'Küldd el.');
  assertEquals(clean('**Második szakasz (6 hónap):** Telepítsd a gépeket.'), '**Második szakasz:** Telepítsd a gépeket.');
  assertEquals(clean('- **Írd alá.** 6 hónap alatt végezz. Küldd el.'), '- **Írd alá.** Küldd el.');
  assertEquals(clean('- a\n- Tarts 6 hónap tartalékot\n  - b\n- c'), '- a\n- c');
  assertEquals(clean('- **Határidő:** 2027. 03. 15.\n- b'), '- b', 'no label is left alone');
  assertEquals(clean('- **Anyagok:** 6 hónapnyi adat.\n  - mérleg'), '- **Anyagok:**\n  - mérleg');
  const three = givenFigures('Három árajánlat kell, 24 hónap alatt, 14 nap türelmi idővel.');
  for (const t of ['Kérj három szállítótól árajánlatot.', 'Kérj 3 piaci árajánlatot.', 'Két év alatt végezz.', 'Két hét a türelmi idő.']) assertEquals(withoutInventedFigures(t, three), t, 'given in other words');
  assertEquals(withoutInventedFigures('Kérj két árajánlatot.', givenFigures('Két cég pályázhat együtt.')), 'Kérj árajánlatokat.', 'two companies are not two offers');
  // spelt out and in digits it is the same number
  for (const [a, b] of [['kétszázötvenmillió forint', '250 000 000 Ft'], ['kétezer-ötszáz euró', '2500 euró'], ['százhúszezer Ft', '120 000 Ft'], ['két és fél év', '30 hónap'], ['félmillió forint', '500 000 Ft'], ['huszonnégy hónap', '24 hónap']]) {
    assertEquals([inventedFigures(a, givenFigures(b)), inventedFigures(b, givenFigures(a))], [[], []], `${a} = ${b}`);
  }
  assertEquals(inventedFigures('két lezárt üzleti év', givenFigures('24 hónap alatt')).length, 1, 'two closed years are not the length of the project');
  assertEquals(inventedFigures('két-három hónap', givenFigures('három hónap')).length, 1, 'the first of two is a figure too');
  assertEquals(clean('Küldd el (a felhívás szerint), ha kész (6 hónap).'), 'Küldd el (a felhívás szerint), ha kész.');
  const same = '# Terv\n\n- A támogatás 75%.\n  - Határidő: 2027. 10. 31.\n';
  assertEquals(clean(same), same);
});
