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
    '2027. 10. 31-ig', '2027. október 31-ig', 'október 31. 17:59', 'októberben', '2027-ben', 'GINOP Plusz-1.1.5-24', 'egy árajánlat', '1 hét',
  ]) assertEquals(inventedFigures(t, GIVEN), [], t);
});

Deno.test('no figure: an ordinary word, a list number, and a step\'s own pace', () => {
  for (const t of ['két részből áll', 'hétfőn', 'évente', 'a hatékony munka', '3. Készíts költségtervet', '### 4) Terv', '**5. Lépés**', 'Időzítés: 2 hét', '- **Határidő:** a beadási határidő előtt 3 héttel']) {
    assertEquals(inventedFigures(t, GIVEN), [], t);
  }
});

Deno.test('a made-up figure is found, also when the same number is given for something else', () => {
  for (const t of [
    'két árajánlat', '2 árajánlatot', '2–3 árajánlat', 'legalább három, egymástól független ajánlat', '50%', '6 hónap', 'három évre', '2 héttel a beadás előtt', 'nettó 200 000 Ft',
    '2027. 03. 15-ig', 'október 15-ig', 'novemberben', 'Határidő: 2027. 09. 01.', '5 fő', '12 taggal', '17 oldal',
  ]) assertEquals(inventedFigures(t, GIVEN).length > 0, true, t);
});

Deno.test('what is made up goes: the number before an offer, the sentence elsewhere, and an empty item with its sub-points', () => {
  const clean = (t: string) => withoutInventedFigures(t, GIVEN);
  assertEquals(clean('5. **Kérj árajánlatot.** Kérj legalább két árajánlatot a főbb tételekre, és jegyezd fel őket.'), '5. **Kérj árajánlatot.** Kérj árajánlatokat a főbb tételekre, és jegyezd fel őket.');
  assertEquals(clean('- Három, egymástól független árajánlat kell.'), '- Egymástól független árajánlat kell.');
  assertEquals(clean('- **Írd alá.** 6 hónap alatt végezz. Küldd el.'), '- **Írd alá.** Küldd el.');
  assertEquals(clean('- a\n- Tarts 6 hónap tartalékot\n  - b\n- c'), '- a\n- c');
  assertEquals(clean('- **Határidő:** 2027. 03. 15.\n- b'), '- b', 'no label is left alone');
  assertEquals(clean('- **Anyagok:** 6 hónapnyi adat.\n  - mérleg'), '- **Anyagok:**\n  - mérleg');
  const same = '# Terv\n\n- A támogatás 75%.\n  - Határidő: 2027. 10. 31.\n';
  assertEquals(clean(same), same);
});
