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
