import { assertEquals, assert } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { companyContext, companyRevenue, grantContext, knownFigure, NO_MISSING_DATA_RULE, mentionsMissingData, planGrantSection, PLAN_TIMING_RULE } from "./company-context.ts";
import { type BusinessProfileRow, buildProfileText } from "./matching.ts";

// Common test 2026-10-07 (card 431a496e): Péter's profile had only the company name, and the PDF said
// "Mivel a cég TEÁOR kódja nincs megadva, feltételezzük..." because the prompt itself carried
// "TEÁOR kód (iparág): Nincs megadva". An empty field must not reach the prompt at all.
const EMPTY = { company_name: "Minta Kft", industry_code: "", employee_count: null, yearly_revenue: null, goals: "" };
const FULL = { company_name: "Minta Kft", industry_code: "62.01", employee_count: 12, yearly_revenue: 250000000, goals: "Felhőalapú termék fejlesztése" };

Deno.test("an empty profile gives only the name: no 'Nincs megadva', no 'Ismeretlen', no empty label", () => {
  const c = companyContext(EMPTY);
  assertEquals(c, "Cégnév: Minta Kft");
  assert(!/nincs megadva|ismeretlen/i.test(c));
});

Deno.test("a filled profile carries the given numbers, the revenue with Hungarian grouping", () => {
  const c = companyContext(FULL);
  assert(c.includes("TEÁOR kód (iparág): 62.01"));
  assert(c.includes("Alkalmazottak száma: 12 fő"));
  assert(c.includes("Éves árbevétel: 250 000 000 Ft"), c);
  assert(c.includes("Cég céljai: Felhőalapú termék fejlesztése"));
});

Deno.test("grant context: missing provider, criteria, description are left out, not 'Nincs megadva'", () => {
  const g = grantContext({ title: "GINOP Plusz", provider: null, amount_min: 1000000, amount_max: null, eligibility_criteria: "", description: null });
  assert(!/nincs megadva/i.test(g), g);
  assert(g.includes("Pályázat címe: GINOP Plusz"));
  assert(g.includes("Támogatás összege: legalább 1 000 000 Ft"), g);
});

Deno.test("the prompt rule forbids naming missing data and assumptions", () => {
  assert(/nincs megadva/i.test(NO_MISSING_DATA_RULE) && /feltétel/i.test(NO_MISSING_DATA_RULE));
});

Deno.test("the output check catches the 2026-10-07 phrases and lets a clean text through", () => {
  assert(mentionsMissingData("Mivel a cég TEÁOR kódja nincs megadva, feltételezzük, hogy..."));
  assert(mentionsMissingData("Bár az éves árbevételünk nincs megadva"));
  assert(mentionsMissingData("A pontos létszám ismeretlen, ezért"));
  assert(mentionsMissingData("Feltételezve, hogy a cég"));
  assert(!mentionsMissingData("A Minta Kft. a támogatásból új fejlesztői kapacitást épít ki."));
});

// P-Search kör 2 (Kenshin P1-1, Irisz P1-1): the document and the action plan get the amount and the deadline as
// the app shows them; "1 - 138 937 500 000 Ft" (a placeholder minimum and a programme budget) never reaches them.
Deno.test("grantContext: a placeholder minimum is dropped and a programme budget reads keretösszeg", () => {
  const g = grantContext({ title: "KEHOP", amount_min: 1, amount_max: 138937500000 });
  assert(g.includes("Támogatás összege: keretösszeg 138 937 500 000 Ft"), g);
  assert(!g.includes("1 - 138"), g);
  const normal = grantContext({ title: "GINOP", amount_min: 2000000, amount_max: 30000000 });
  assert(normal.includes("Támogatás összege: 2 000 000 Ft - 30 000 000 Ft"), normal);
  const none = grantContext({ title: "X", amount_min: 1, amount_max: null });
  assert(!/Támogatás összege/.test(none), "only a placeholder: no amount line at all");
});

Deno.test("grantContext: the deadline as the app shows it, and the type, each only when filled", () => {
  const g = grantContext({ title: "BAY Voucher", grant_type: "vissza nem térítendő", deadline: "2026-12-01T23:00:00.000Z" });
  assert(g.includes("Beadási határidő: 2026. 12. 02."), g);
  assert(g.includes("Típus: vissza nem térítendő"), g);
  const bare = grantContext({ title: "X" });
  assertEquals(bare, "Pályázat címe: X");
});

Deno.test("planGrantSection: the action plan gets the grant lines and the deadline-timing rule, no missing-data words", () => {
  const s = planGrantSection({ title: "BAY Voucher", amount_min: 1, amount_max: 3000000, deadline: "2026-12-01T23:00:00.000Z", eligibility_criteria: "KKV" });
  assert(s.startsWith("Kiválasztott pályázat:\nPályázat címe: BAY Voucher"), s);
  assert(s.includes("Beadási határidő: 2026. 12. 02."), s);
  assert(s.includes("Támogatás összege: legfeljebb 3 000 000 Ft"), s);
  assert(s.includes("Kritériumok: KKV"), s);
  assert(s.includes(PLAN_TIMING_RULE), s);
  assert(/határidőhöz időzítsd/.test(PLAN_TIMING_RULE) && /Más dátumot/.test(PLAN_TIMING_RULE));
  assert(!mentionsMissingData(s), s);
});

// Round 12-10, B2: a revenue read from a statement never reached the plan or the PDF, the search got two different
// ones, and a company without employees was treated as one that had not answered.
Deno.test("one revenue: the profile's own, the one read from a statement only when that is empty", () => {
  assertEquals(companyRevenue({ yearly_revenue: 7000000, net_revenue: 9000000 }), 7000000);
  assertEquals(companyRevenue({ yearly_revenue: null, net_revenue: 9000000 }), 9000000);
  assertEquals(companyRevenue({ yearly_revenue: 0, net_revenue: 9000000 }), 0);
  assertEquals(companyRevenue({ yearly_revenue: null }), null);
  assertEquals(companyRevenue(null), null);
  assert(companyContext({ ...EMPTY, net_revenue: 9000000 }).includes("Éves árbevétel: 9 000 000 Ft"));
});

Deno.test("zero is a value, null and a nonsense number are not", () => {
  assertEquals([0, 5, "12", null, undefined, "", -3, "abc"].map(knownFigure), [0, 5, 12, null, null, null, null, null]);
  const ctx = companyContext({ ...EMPTY, employee_count: 0, yearly_revenue: 0 });
  assert(ctx.includes("Alkalmazottak száma: 0 fő"), ctx);
  assert(ctx.includes("Éves árbevétel: 0 Ft"), ctx);
});

Deno.test("the search prompt names one revenue, the same as the plan", () => {
  const row = { id: "b", ...FULL, yearly_revenue: 7000000, net_revenue: 9000000, ebitda: null, equity: null } as BusinessProfileRow;
  const plain = (t: string) => t.replace(/\u00a0/g, " ");
  const text = plain(buildProfileText(row));
  assertEquals(text.split("\n").filter((l) => /rbevétel/.test(l)), ["Éves árbevétel: 7 000 000 Ft"]);
  assert(plain(buildProfileText({ ...row, yearly_revenue: null })).includes("Éves árbevétel: 9 000 000 Ft"));
  assert(buildProfileText({ ...row, employee_count: 0 }).includes("Alkalmazottak száma: 0"));
});
