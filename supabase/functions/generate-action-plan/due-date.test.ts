import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { dueDateOf, grantDeadlineDay, parseDueText } from "./due-date.ts";

const TODAY = "2026-12-05";
const GRANT = "2027-01-31";

Deno.test("an explicit date wins, in every shape seen live", () => {
  assertEquals(parseDueText("2026. 11. 30.", TODAY, GRANT), "2026-11-30");
  assertEquals(parseDueText("a beadási határidőig (2021. 07. 19.)", TODAY, GRANT), "2021-07-19");
  assertEquals(parseDueText("2027-02-15", TODAY, GRANT), "2027-02-15");
  assertEquals(parseDueText("2027. február 15.", TODAY, GRANT), "2027-02-15");
  assertEquals(parseDueText("2027. febr. 3.", TODAY, GRANT), "2027-02-03");
});

Deno.test("a date without a year is its next occurrence", () => {
  assertEquals(parseDueText("december 20.", TODAY, null), "2026-12-20");
  assertEquals(parseDueText("Jan. 15.", TODAY, null), "2027-01-15");
});

Deno.test("an impossible date gives none", () => {
  assertEquals(parseDueText("2026. 02. 30.", TODAY, GRANT), null);
  assertEquals(parseDueText("2026. 13. 01.", TODAY, GRANT), null);
});

Deno.test("'a beadási határidő' without a date is the grant's deadline, and nothing without a grant", () => {
  assertEquals(parseDueText("A beadási határidő előtt", TODAY, GRANT), GRANT);
  assertEquals(parseDueText("a beadási határidőig", TODAY, null), null);
});

Deno.test("relative terms count from today", () => {
  assertEquals(parseDueText("1 hét", TODAY, GRANT), "2026-12-12");
  assertEquals(parseDueText("két héten belül", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("hét nap", TODAY, GRANT), "2026-12-12");
  assertEquals(parseDueText("3 nap", TODAY, GRANT), "2026-12-08");
  assertEquals(parseDueText("1 hónap", TODAY, GRANT), "2027-01-05");
  assertEquals(parseDueText("1 hónap", "2027-01-31", GRANT), "2027-02-28");
  assertEquals(parseDueText("1-2 hét", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("Azonnal", TODAY, GRANT), TODAY);
});

Deno.test("free text without a date gives none", () => {
  assertEquals(parseDueText("folyamatosan", TODAY, GRANT), null);
  assertEquals(parseDueText("a szerződéskötés után", TODAY, GRANT), null);
});

Deno.test("dueDateOf reads the 'Határidő:' line of a description", () => {
  assertEquals(dueDateOf("Árajánlatok bekérése.\nHatáridő: 2026. 12. 20.", TODAY, GRANT), "2026-12-20");
  assertEquals(dueDateOf("Határidőig: 2027. 01. 10.", TODAY, GRANT), "2027-01-10");
  // the loan answers of 12-05 time the steps with "**Időzítés:**"
  assertEquals(dueDateOf("Fedezet.\nIdőzítés: a beadási határidő (2026. 11. 15.) előtt, a lehető leghamarabb", TODAY, GRANT), "2026-11-15");
  assertEquals(dueDateOf("Időzítés: a beadási határidő előtt", TODAY, GRANT), GRANT);
  assertEquals(dueDateOf("Időzítés: a hitelkérelem benyújtása előtt", TODAY, GRANT), null);
  assertEquals(dueDateOf("Nincs benne dátum, 2026. 12. 20. csak említés.", TODAY, GRANT), null, "a date outside the deadline line is not the due date");
  assertEquals(dueDateOf("", TODAY, GRANT), null);
});

Deno.test("grantDeadlineDay: the stored Budapest midnight is that Budapest day", () => {
  assertEquals(grantDeadlineDay("2036-12-30T23:00:00+00:00"), "2036-12-31");
  assertEquals(grantDeadlineDay("2027-06-29T22:00:00+00:00"), "2027-06-30");
  assertEquals(grantDeadlineDay(null), null);
  assertEquals(grantDeadlineDay("nem dátum"), null);
});

// Ellenőr 10529 A: JS \b is ASCII-only, so a month name starting with an accented letter, or ending in one the old
// suffix class lacked, gave no date.
Deno.test("every month name in every shape, the accented ones included", () => {
  const shapes = (m: string, short: string) => [`${m} 20.`, `${m[0].toUpperCase()}${m.slice(1)} 20.`, `${m} 20-ig`, `${short}. 20.`, `2027. ${m} 20.`];
  const short = ["jan", "febr", "márc", "ápr", "máj", "jún", "júl", "aug", "szept", "okt", "nov", "dec"];
  ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"]
    .forEach((m, i) => {
      const mm = String(i + 1).padStart(2, "0");
      const yearless = i + 1 === 12 ? `2026-12-20` : `2027-${mm}-20`;
      shapes(m, short[i]).forEach((text, k) => assertEquals(parseDueText(text, TODAY, GRANT), k === 4 ? `2027-${mm}-20` : yearless, text));
    });
  assertEquals(parseDueText("öt nap", TODAY, GRANT), "2026-12-10");
  assertEquals(parseDueText("Öt héten belül", TODAY, GRANT), "2027-01-09");
  // a word that only ends like a month or a count is not one
  assertEquals(parseDueText("a május-tervezet 20 oldal", TODAY, GRANT), null);
  assertEquals(parseDueText("május 20-án", TODAY, GRANT), "2027-05-20");
  assertEquals(parseDueText("kötet 3", TODAY, GRANT), null);
});

// Ellenőr 10529 B: "a beadási határidő előtt 2 héttel" gave the grant's deadline itself, a later day than meant.
Deno.test("an offset from the submission deadline is counted from it; working days and no deadline give none", () => {
  assertEquals(parseDueText("a beadási határidő előtt 2 héttel", TODAY, GRANT), "2027-01-17");
  assertEquals(parseDueText("a beadási határidő előtt 5 nappal", TODAY, GRANT), "2027-01-26");
  assertEquals(parseDueText("a beadási határidőt megelőzően egy hónappal", TODAY, GRANT), "2026-12-31");
  assertEquals(parseDueText("a beadási határidő után 3 hónappal", TODAY, GRANT), "2027-04-30");
  assertEquals(parseDueText("a beadási határidőt követő két héten belül", TODAY, GRANT), "2027-02-14");
  // the live hybrid answer: one working day before; holidays decide which day that is
  assertEquals(parseDueText("a beadási határidő előtt, lehetőleg a határidőt megelőzően egy teljes munkanappal", TODAY, GRANT), null);
  assertEquals(parseDueText("a beadási határidő előtt 2 héttel", TODAY, null), null, "not two weeks from today");
  // unchanged: no offset is the deadline itself; an explicit date still wins
  assertEquals(parseDueText("a beadási határidő előtt", TODAY, GRANT), GRANT);
  assertEquals(parseDueText("2027. 01. 10. (a beadási határidő előtt 3 héttel)", TODAY, GRANT), "2027-01-10");
});

// Ellenőr 10550 points 2 and 3: an offset from an event other than the submission deadline is counted from that event,
// which we do not know; it gave today + n. An ordinal week before the deadline gave the deadline itself.
Deno.test("an offset before/after an unknown event, or an ordinal week, is no date; 'legkésőbb 5 napon belül' still is", () => {
  const TODAY = "2026-12-05", GRANT = "2027-03-15";
  for (const t of [
    "a hiánypótlási határidő előtt 3 nappal",
    "a támogatói okirat kézhezvétele előtt 2 héttel",
    "a projekt kezdete után 2 héttel",
    "a szerződéskötést követő 30 napon belül",
    "a beadási határidő előtti 2. héten",
  ]) assertEquals(parseDueText(t, TODAY, GRANT), null, t);
  assertEquals(parseDueText("legkésőbb 5 napon belül", TODAY, GRANT), "2026-12-10");
  assertEquals(parseDueText("legkorábban 2 hét múlva", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("2 hét", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("a beadási határidő előtt 2 héttel", TODAY, GRANT), "2027-03-01");
});

// Ellenőr 10624: the anchor word counts only next to the count, and the ordinal rule only right after an anchor word.
Deno.test("an anchor word elsewhere in the text does not stop a count from today; an ordinal week elsewhere does not drop the deadline", () => {
  const TODAY = "2026-12-05", GRANT = "2027-03-15";
  assertEquals(parseDueText("3 nap, utána a beadás", TODAY, GRANT), "2026-12-08");
  assertEquals(parseDueText("2 héten belül, még a beadás előtt", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("5 napon belül, a megállapodás megkötése előtt", TODAY, GRANT), "2026-12-10");
  // no comma: "2 héten belül" is not "2 héttel", so the "előtt" after it is not its anchor
  assertEquals(parseDueText("2 héten belül még a beadás előtt", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("a beadási határidő előtt 2 héttel, azaz a 11. héten", TODAY, GRANT), "2027-03-01");
  assertEquals(parseDueText("a beadási határidőig, 1. hét", TODAY, GRANT), GRANT);
  // still no date: the anchor right before the count, or after an instrumental count ("2 héttel ... előtt")
  for (const t of [
    "2 héttel a projekt kezdete előtt",
    "3 nappal a hiánypótlás után",
    "a kezdés utáni 3. napon",
    "a beadási határidő utáni 3. napon",
    "a beadási határidő előtt 10. napon",
    "előtte 2 héttel",
    // Ellenőr 10626 H1, H2, H12, H13: a qualifier, a comma or an article between the anchor and the count
    "a projekt kezdete előtt legalább 2 héttel",
    "a szerződés aláírása előtt minimum 3 nappal",
    "a beadási határidő előtt, a 2. héten",
    "a beadási határidő előtt az utolsó 2. héten",
  ]) assertEquals(parseDueText(t, TODAY, GRANT), null, t);
  // the anchor is a whole word ("utánpótlás", "követelés" are not "után", "követő"), and a comma ends the clause after
  // an instrumental count (Ellenőr 10626 M6, M8)
  assertEquals(parseDueText("2 héttel az utánpótlás elfogadása", TODAY, GRANT), "2026-12-19");
  assertEquals(parseDueText("3 nappal a követelések rendezése", TODAY, GRANT), "2026-12-08");
  assertEquals(parseDueText("3 nappal, a szerződés aláírása előtt", TODAY, GRANT), "2026-12-08");
  // the other order: the event clause first, a comma, then a count of its own from today (Ellenőr 10641)
  assertEquals(parseDueText("a megállapodás megkötése előtt, 3 napon belül", TODAY, GRANT), "2026-12-08");
  assertEquals(parseDueText("a beadás előtt, 2 héten belül", TODAY, GRANT), "2026-12-19");
  // "még", "pontosan" are qualifiers too
  assertEquals(parseDueText("a projekt kezdete előtt még 2 héttel", TODAY, GRANT), null);
  assertEquals(parseDueText("a projekt kezdete előtt pontosan 2 héttel", TODAY, GRANT), null);
});

// 2026-12-10: next to "a beadási határidő előtt" a period of its own ("2 héten belül") was taken off the deadline.
Deno.test("a period of its own beside the submission deadline counts from today, capped by the deadline", () => {
  const TODAY = "2026-12-05", GRANT = "2027-03-15";
  for (const t of [
    "2 héten belül, a beadási határidő előtt",
    "a beadási határidő előtt, 2 héten belül",
    "2 héten belül a beadási határidő előtt",
    "két hét múlva, még a beadási határidő előtt",
    "2 hét, a beadási határidő előtt",
  ]) {
    assertEquals(parseDueText(t, TODAY, GRANT), "2026-12-19", t);
    assertEquals(parseDueText(t, TODAY, null), "2026-12-19", `${t} (no known deadline)`);
    assertEquals(parseDueText(t, TODAY, "2026-12-12"), "2026-12-12", `${t} (the deadline comes first)`);
  }
  assertEquals(parseDueText("5 munkanapon belül, a beadási határidő előtt", TODAY, GRANT), null);
  // still an offset from the deadline
  for (const t of ["a beadási határidő előtt 2 héttel", "2 héttel a beadási határidő előtt", "a beadási határidő előtt 2 hét", "2 héttel, a beadási határidő előtt", "a beadási határidőnél 2 héttel korábban", "2 hét a beadási határidő előtt", "a beadási határidő előtt 2 héten belül"]) {
    assertEquals(parseDueText(t, TODAY, GRANT), "2027-03-01", t);
  }
  assertEquals(parseDueText("5 nappal, a beadási határidő előtt", TODAY, GRANT), "2027-03-10");
  assertEquals(parseDueText("1 hónappal, a beadási határidő előtt", TODAY, GRANT), "2027-02-15");
  for (const t of ["a beadási határidőt követő 2 héten belül", "a beadási határidő után, 2 héten belül", "2 héten belül a beadási határidő után"]) {
    assertEquals(parseDueText(t, TODAY, GRANT), "2027-03-29", t);
  }
});

Deno.test("the edges: today itself, 'ma', a year ahead at most, and the 'Ütemezés:' line", () => {
  assertEquals(parseDueText("december 5.", TODAY, null), TODAY);
  assertEquals(parseDueText("még ma", TODAY, null), TODAY);
  assertEquals(parseDueText("ma", TODAY, null), TODAY);
  assertEquals(parseDueText("366 nap", TODAY, null), "2027-12-06");
  assertEquals(parseDueText("367 nap", TODAY, null), null);
  assertEquals(dueDateOf("Költségvetés.\nÜtemezés: 1 hét", TODAY, GRANT), "2026-12-12");
});
