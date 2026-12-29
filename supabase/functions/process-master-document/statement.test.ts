import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { companyMatch, COMPUTED_EBITDA_NOTE, normaliseStatement, overLimits, readNumber, statementWarnings, unitFactor } from "./statement.ts";
import { decodeBytes, pdfPageCount, sniffMime } from "./file-check.ts";

const NOW = new Date("2026-12-10T14:00:00Z");

Deno.test("readNumber: the ways a Hungarian statement and a model write a number", () => {
  const cases: [unknown, number | null][] = [
    [45000000, 45000000], ["45 000 000", 45000000], ["45 000 000 Ft", 45000000], ["45.000.000", 45000000],
    ["1.234", 1234], ["4,5", 4.5], ["4.5", 4.5], ["1.234,5", 1234.5], ["(1 200)", -1200], ["-300", -300], ["−300", -300], ["12 fő", 12],
    ["", null], ["n/a", null], ["12-15", null], ["1.23.456", null], [null, null], [true, null], [NaN, null], [Infinity, null], [{}, null],
  ];
  for (const [input, expected] of cases) assertEquals(readNumber(input), expected, JSON.stringify(input));
});

Deno.test("unitFactor: forints, thousands, millions; anything else counts as forints but is not known", () => {
  for (const u of ["ezer Ft", "EZER", "E Ft", "eFt", "E Ft-ban", "ezer forint", "THUF", "ezer HUF"]) assertEquals(unitFactor(u), { factor: 1000, known: true }, u);
  for (const u of ["millió Ft", "M Ft", "millió"]) assertEquals(unitFactor(u), { factor: 1000000, known: true }, u);
  for (const u of ["Ft", "HUF", "forint", "Ft-ban"]) assertEquals(unitFactor(u), { factor: 1, known: true }, u);
  for (const u of [null, "", "EUR", "ezer EUR", 1000]) assertEquals(unitFactor(u), { factor: 1, known: false }, String(u));
});

Deno.test("EBITDA: the printed one wins, else result + depreciation whatever its sign, else nothing", () => {
  const ebitda = (o: Record<string, unknown>) => normaliseStatement({ unit: "ezer Ft", ...o }, NOW).ebitda;
  assertEquals(ebitda({ ebitda: 900, operating_result: 1, depreciation: 1 }), 900000);
  assertEquals(ebitda({ operating_result: 500, depreciation: 100 }), 600000);
  assertEquals(ebitda({ operating_result: 500, depreciation: -100 }), 600000);
  assertEquals(ebitda({ operating_result: -500, depreciation: 100 }), -400000);
  assertEquals(ebitda({ operating_result: 500 }), null);
  assertEquals(ebitda({ depreciation: 100 }), null);
});

Deno.test("a computed EBITDA says so, and the model's 'there is no EBITDA' does not stand next to it", () => {
  const read = (o: Record<string, unknown>) => normaliseStatement({ unit: "ezer Ft", ...o }, NOW);
  const parts = { operating_result: 500, depreciation: 100 };
  const a = read({ ...parts, notes: "A 2025. évi beszámoló tárgyévi oszlopából. Az EBITDA nem szerepel a dokumentumon. A létszám a kiegészítő mellékletből." });
  assertEquals([a.ebitda, a.ebitda_computed], [600000, true]);
  assertEquals(a.notes, `A 2025. évi beszámoló tárgyévi oszlopából. A létszám a kiegészítő mellékletből. ${COMPUTED_EBITDA_NOTE}`);
  assertEquals(read({ ...parts, notes: "Az adatok a mérlegből vannak, az ebitda hiányzik." }).notes, COMPUTED_EBITDA_NOTE);
  assertEquals(read({ ...parts, notes: null }).notes, COMPUTED_EBITDA_NOTE);
  assertEquals(read({ ...parts, notes: "A 2025. évi EBITDA nincs feltüntetve. A mérlegből." }).notes, `A mérlegből. ${COMPUTED_EBITDA_NOTE}`);
  assertEquals(read({ ...parts, notes: "x".repeat(900) }).notes?.endsWith(COMPUTED_EBITDA_NOTE), true);
  // Printed, or not there at all: the model's note is left as it is, and nothing claims a calculation.
  const b = read({ ...parts, ebitda: 900, notes: "Az EBITDA a 3. oldalon áll." });
  assertEquals([b.ebitda, b.ebitda_computed, b.notes], [900000, false, "Az EBITDA a 3. oldalon áll."]);
  const c = read({ operating_result: 500, notes: "Az EBITDA nem szerepel." });
  assertEquals([c.ebitda, c.ebitda_computed, c.notes], [null, false, "Az EBITDA nem szerepel."]);
  assertEquals(read({ notes: "  " }).notes, null);
});

Deno.test("the operating result is given as printed, never from the EBITDA, and not from a ledger", () => {
  const result = (o: Record<string, unknown>) => normaliseStatement({ unit: "ezer Ft", document_type: "annual_report", ...o }, NOW).operating_result;
  assertEquals(result({ operating_result: -500, depreciation: 100 }), -500000);
  assertEquals(result({ ebitda: 900, depreciation: 100 }), null);
  assertEquals(result({ operating_result: 500, document_type: "general_ledger" }), null);
  assertEquals(result({ operating_result: 0, document_type: "income_statement" }), 0);
});

Deno.test("a zero is a figure, an impossible year or headcount is not", () => {
  const s = normaliseStatement({ unit: "Ft", net_revenue: 0, employee_count: 0, document_year: 2025 }, NOW);
  assertEquals([s.net_revenue, s.employee_count, s.document_year], [0, 0, 2025]);
  for (const y of [25, 1989, 2028, 2025.5, "tavaly"]) assertEquals(normaliseStatement({ document_year: y }, NOW).document_year, null, String(y));
  assertEquals(normaliseStatement({ document_year: "2027" }, NOW).document_year, 2027);
  assertEquals(normaliseStatement({ employee_count: -2 }, NOW).employee_count, null);
});

// Review of #439: for an app without the review screen (build 26 and older) the read figures go straight into the profile, and they
// had no upper limit, while every form of the app and the Copilot have had one since #437 and #439.
Deno.test("a figure over the limits of the company's forms is no figure: it is left empty, not written", () => {
  const top = 999_999_999_999_999;
  const at = normaliseStatement({ unit: "Ft", net_revenue: top, equity: -top, ebitda: top, operating_result: -top, employee_count: 1_000_000 }, NOW);
  assertEquals([at.net_revenue, at.equity, at.ebitda, at.operating_result, at.employee_count], [top, -top, top, -top, 1_000_000]);
  const over = normaliseStatement({ unit: "Ft", net_revenue: top + 1, equity: -(top + 1), ebitda: 1e20, operating_result: 1e16, employee_count: 1_000_001 }, NOW);
  assertEquals([over.net_revenue, over.equity, over.ebitda, over.operating_result, over.employee_count, over.employee_count_printed], [null, null, null, null, null, null]);
  // The unit counts: the limit is of the forints, not of the printed number.
  assertEquals(normaliseStatement({ unit: "millió Ft", net_revenue: 2_000_000_000 }, NOW).net_revenue, null);
  assertEquals(normaliseStatement({ unit: "ezer Ft", net_revenue: 999_999_999_999 }, NOW).net_revenue, 999_999_999_999_000);
  assertEquals(normaliseStatement({ unit: "ezer Ft", net_revenue: 1_000_000_000_000 }, NOW).net_revenue, null);
  // An EBITDA we would compute past the limit is none, and is not called a computed one.
  const sum = normaliseStatement({ unit: "Ft", operating_result: top, depreciation: top }, NOW);
  assertEquals([sum.ebitda, sum.ebitda_computed, sum.operating_result], [null, false, top]);
  // The headcount is judged as it would be stored: rounded.
  const rounds = normaliseStatement({ employee_count: 1_000_000.4 }, NOW);
  assertEquals([rounds.employee_count, rounds.employee_count_printed], [1_000_000, 1_000_000.4]);
  const past = normaliseStatement({ employee_count: 1_000_000.5 }, NOW);
  assertEquals([past.employee_count, past.employee_count_printed], [null, null]);
  assertEquals(normaliseStatement({ employee_count: "2.147.483.648" }, NOW).employee_count, null);
  // The ordinary statement of the tests above is untouched.
  const usual = normaliseStatement({ unit: "ezer Ft", net_revenue: 45000, equity: -1200, employee_count: 4.5 }, NOW);
  assertEquals([usual.net_revenue, usual.equity, usual.employee_count, usual.employee_count_printed], [45_000_000, -1_200_000, 5, 4.5]);
});

// Marveen 14720: a document whose figures were read and then refused for the limits is not an unreadable one. Which of the four
// figures of the profile were refused is known, so the handler can tell the two apart.
Deno.test("overLimits names the figures that were read and refused for the limits, and no other empty field", () => {
  const top = 999_999_999_999_999;
  assertEquals(overLimits({ unit: "Ft", net_revenue: top + 1, equity: -(top + 1), ebitda: 1e20, employee_count: 1_000_001 }), ["net_revenue", "ebitda", "equity", "employee_count"]);
  assertEquals(overLimits({ unit: "Ft", net_revenue: top, equity: -top, ebitda: top, employee_count: 1_000_000 }), []);
  // Not read, not a number, or impossible for another reason: not a matter of the limits.
  assertEquals(overLimits({ unit: "Ft", net_revenue: null, equity: "nincs", employee_count: -2 }), []);
  assertEquals(overLimits({}), []);
  // The unit counts, as in the figure itself.
  assertEquals(overLimits({ unit: "millió Ft", net_revenue: 2_000_000_000 }), ["net_revenue"]);
  assertEquals(overLimits({ unit: "ezer Ft", net_revenue: 999_999_999_999 }), []);
  // The EBITDA: refused only when neither the printed nor the computed one stands.
  assertEquals(overLimits({ unit: "Ft", ebitda: 1e20, operating_result: 800, depreciation: 90 }), []);
  assertEquals(overLimits({ unit: "Ft", ebitda: 1e20 }), ["ebitda"]);
  assertEquals(overLimits({ unit: "Ft", operating_result: top, depreciation: top }), ["ebitda"]);
  assertEquals(overLimits({ unit: "Ft", operating_result: 1e20, depreciation: 5 }), ["ebitda"]);
  // The operating result alone is no figure of the profile (hasFigures), so it is not named either.
  assertEquals(overLimits({ unit: "Ft", operating_result: 1e20 }), []);
  // Each name is a field normaliseStatement left empty.
  const raw = { unit: "Ft", net_revenue: 1e16, equity: 5, ebitda: 1e20, employee_count: 2_000_000 };
  const st = normaliseStatement(raw, NOW) as unknown as Record<string, unknown>;
  for (const f of overLimits(raw)) assertEquals(st[f], null, f);
  assertEquals(st.equity, 5);
});

Deno.test("companyMatch: the tax number decides, then the name without its legal form; nothing to compare is not a mismatch", () => {
  const own = { company_name: "Árvíztűrő és Társa Kft.", tax_number: "12345678-2-42" };
  assertEquals(companyMatch({ company_name: "Egészen Más Bt.", tax_number: "12345678-6920-113-01" }, own), "match");
  assertEquals(companyMatch({ company_name: "Árvíztűrő és Társa Kft.", tax_number: "87654321-2-42" }, own), "mismatch");
  assertEquals(companyMatch({ company_name: "ÁRVÍZTŰRŐ ÉS TÁRSA Korlátolt Felelősségű Társaság" }, own), "match");
  assertEquals(companyMatch({ company_name: "Árvíztűrő és Társa Könyvelő Iroda Kft." }, { company_name: own.company_name }), "match");
  assertEquals(companyMatch({ company_name: "Smart Kft." }, { company_name: "Art Kft." }), "mismatch");
  assertEquals(companyMatch({ company_name: "Másik Bt." }, own), "mismatch");
  assertEquals(companyMatch({}, own), "unknown");
  assertEquals(companyMatch({ company_name: "Kft." }, own), "unknown");
  assertEquals(companyMatch({ company_name: "Másik Bt." }, { company_name: "" }), "unknown");
});

Deno.test("magnitude: about a thousand times off the user's own figure, either way", () => {
  const warn = (net: number, unit: string, yearly: number | null) =>
    statementWarnings(normaliseStatement({ unit, net_revenue: net }, NOW), "match", { yearly_revenue: yearly }).includes("magnitude");
  assertEquals(warn(7341, "Ft", 7000000), true);
  assertEquals(warn(7341000, "ezer Ft", 7000000), true);
  assertEquals(warn(7341, "ezer Ft", 7000000), false);
  assertEquals(warn(70000, "ezer Ft", 7000000), false); // ten times grown is possible
  assertEquals(warn(7341, "Ft", null), false);
  assertEquals(warn(0, "Ft", 7000000), false);
});

Deno.test("a ledger is named only against an annual report of the same or a later year", () => {
  const w = (type: string, year: number | null, saved: Record<string, unknown> | null) =>
    statementWarnings(normaliseStatement({ document_type: type, document_year: year, unit: "Ft" }, NOW), "match", { saved });
  const report = { document_year: 2024, document_type: "balance_sheet" };
  assertEquals(w("general_ledger", 2024, report), ["ledger_over_statement"]);
  assertEquals(w("general_ledger", null, report), ["ledger_over_statement"]);
  assertEquals(w("general_ledger", 2025, report), []);
  assertEquals(w("annual_report", 2024, report), []);
  assertEquals(w("general_ledger", 2024, { document_year: 2024, document_type: "general_ledger" }), []);
  assertEquals(w("general_ledger", 2023, report), ["older_year", "ledger_over_statement"]);
});

Deno.test("sniffMime and the page count read the file itself", () => {
  assertEquals(sniffMime("junk\n%PDF-1.4"), "application/pdf");
  assertEquals(sniffMime("\xff\xd8\xff\xe0JFIF"), "image/jpeg");
  assertEquals(sniffMime("\x89PNG\r\n\x1a\n"), "image/png");
  assertEquals(sniffMime("RIFF\x10\x00\x00\x00WEBPVP8 "), "image/webp");
  assertEquals(sniffMime("RIFF\x10\x00\x00\x00WAVE"), null);
  assertEquals(sniffMime("x".repeat(2000) + "%PDF-1.4"), null);
  assertEquals(sniffMime(""), null);
  assertEquals(pdfPageCount("<</Type /Pages /Count 12>> <</Type /Pages /Count 130 >>"), 130);
  assertEquals(pdfPageCount("%PDF-1.7 (compressed)"), null);
  assertEquals(decodeBytes("***"), null);
});
