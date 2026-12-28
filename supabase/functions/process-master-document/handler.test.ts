import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { type DocumentDeps, handleDocument, MAX_ATTEMPTS_PER_DAY, type ProfileRow } from "./handler.ts";
import { UPLOAD_ERROR_TEXT } from "./file-check.ts";
import { AiUnavailableError } from "../_shared/llm.ts";

// P-Search round 12-10, B1 + B3: the whole flow of an upload, with a fake database and a fake model. The figures are
// made up; the shape (an annual report in thousands, EBITDA from two lines, a ledger in forints) is a real upload's.
const REPORT = {
  document_type: "annual_report", company_name: "MINTA MŰHELY Korlátolt Felelősségű Társaság", tax_number: "12345678-1623-113-01",
  unit: "ezer Ft", net_revenue: 7341, operating_result: 812, depreciation: 93, ebitda: null, equity: 5127,
  employee_count: 3, document_year: 2025, extraction_confidence: "high", notes: "A 2025. évi beszámolóból.",
};
const LEDGER = {
  ...REPORT, document_type: "general_ledger", unit: "Ft", net_revenue: 7340518, operating_result: null, depreciation: 93210,
  equity: 4315000, employee_count: null,
};
const PROFILE: ProfileRow = {
  id: "bp-1", user_id: "user-1", company_name: "Minta Műhely Kft.", tax_number: "12345678-2-13",
  yearly_revenue: 7000000, net_revenue: null, ebitda: null, equity: null, employee_count: null, raw_ocr_json: null,
};
const b64 = (s: string) => btoa(s);
const PDF = b64("%PDF-1.7\n1 0 obj <</Type /Pages /Count 4>> endobj trailer <</Root 1 0 R>>");
const LOCKED_PDF = b64("%PDF-1.7\n1 0 obj <</Type /Pages /Count 4>> endobj trailer <</Root 1 0 R /Encrypt 9 0 R>>");
const LONG_PDF = b64("%PDF-1.4\n1 0 obj <</Type /Pages /Count 340>> endobj 2 0 obj <</Type /Pages /Count 20>> endobj");
const PNG = b64("\x89PNG\r\n\x1a\nrest");

const refused = () => new AiUnavailableError("claude_error", 400);
const down = () => new AiUnavailableError("claude_busy", 529);

function world(answer: unknown, over: Partial<DocumentDeps> & { profile?: ProfileRow | null; attempts?: number } = {}) {
  const w = {
    profileWrites: [] as Record<string, unknown>[],
    docs: [] as Record<string, unknown>[],
    consumed: 0, refunded: 0, refundedTo: [] as string[], lines: [] as string[], sent: [] as { mimeType: string; base64: string }[],
  };
  const { profile = PROFILE, attempts = 0, ...rest } = over;
  const deps: DocumentDeps = {
    corsOrigin: "https://app.example",
    now: () => new Date("2026-12-10T14:00:00Z"),
    getUser: (h) => Promise.resolve(h === "Bearer ok" ? { id: "user-1" } : null),
    getProfile: (id) => Promise.resolve(profile && profile.id === id ? profile : null),
    countAttempts: () => Promise.resolve(attempts),
    consumeOcr: () => { w.consumed++; return Promise.resolve({ allowed: true }); },
    refundOcr: (id) => { w.refunded++; w.refundedTo.push(id); return Promise.resolve(); },
    insertDocument: (row) => { w.docs.push({ ...row }); return Promise.resolve("doc-1"); },
    updateDocument: (_id, patch) => { Object.assign(w.docs[0], patch); return Promise.resolve(); },
    updateProfile: (_id, patch) => { w.profileWrites.push(patch); return Promise.resolve(); },
    extract: (_p, file) => {
      w.sent.push(file);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(typeof answer === "string" ? answer : JSON.stringify(answer));
    },
    log: (l) => w.lines.push(l),
    warn: (l) => w.lines.push(l),
    ...rest,
  };
  const call = async (body: Record<string, unknown> = {}, auth = "Bearer ok") => {
    const res = await handleDocument(
      new Request("https://fn.example", {
        method: "POST",
        headers: auth ? { Authorization: auth } : {},
        body: JSON.stringify({ business_profile_id: "bp-1", file_base64: PDF, mime_type: "application/pdf", file_name: "beszamolo.pdf", ...body }),
      }),
      deps,
    );
    // deno-lint-ignore no-explicit-any
    return { status: res.status, body: await res.json() as any };
  };
  return { w, call };
}

Deno.test("review: an annual report in thousands comes back in forints, and the profile is not touched", async () => {
  const { w, call } = world(REPORT);
  const r = await call({ review: true });
  assertEquals(r.status, 200);
  assertEquals(r.body.saved, false);
  const d = r.body.extracted_data;
  assertEquals([d.net_revenue, d.ebitda, d.equity, d.employee_count, d.document_year], [7341000, 905000, 5127000, 3, 2025]);
  assertEquals(d.document_type, "balance_sheet");
  assertEquals(r.body.warnings, ["unit_converted"]);
  assertEquals(w.profileWrites, []);
  assertEquals([w.consumed, w.refunded], [1, 0]);
  assertEquals([w.docs[0].processing_status, w.docs[0].document_type], ["completed", "balance_sheet"]);
});

Deno.test("build 26 (no review field): the profile is written, in forints, and a missing figure erases nothing", async () => {
  const { w, call } = world(LEDGER);
  const r = await call();
  assertEquals([r.status, r.body.success, r.body.saved], [200, true, true]);
  assertEquals(w.profileWrites.length, 1);
  const p = w.profileWrites[0];
  assertEquals([p.net_revenue, p.equity], [7340518, 4315000]);
  assert(!("employee_count" in p) && !("ebitda" in p), JSON.stringify(p));
  assert(!("yearly_revenue" in p), "the figure the user typed stays");
});

// Review of #439: on this path nothing stands between the reading and the profile, so a figure no form would keep is not written.
Deno.test("build 26: a figure over the limits of the company's forms is not written, the others are", async () => {
  const { w, call } = world({ ...LEDGER, net_revenue: 1e15, equity: 4315000, employee_count: 2_147_483_648 });
  const r = await call();
  assertEquals([r.status, r.body.success, r.body.saved], [200, true, true]);
  const p = w.profileWrites[0];
  assert(!("net_revenue" in p) && !("employee_count" in p), JSON.stringify(Object.keys(p)));
  assertEquals(p.equity, 4315000);
  // In thousands the same printed number is over as well; just under the limit it is written, in forints.
  const thousands = world({ ...REPORT, net_revenue: 1_000_000_000_000 });
  await thousands.call();
  assert(!("net_revenue" in thousands.w.profileWrites[0]), JSON.stringify(Object.keys(thousands.w.profileWrites[0])));
  const under = world({ ...REPORT, net_revenue: 999_999_999_999, employee_count: 1_000_000 });
  await under.call();
  assertEquals([under.w.profileWrites[0].net_revenue, under.w.profileWrites[0].employee_count], [999_999_999_999_000, 1_000_000]);
});

// Marveen 14720: when every figure read is over the limits, the app with the review screen gets its form, empty, to fill in by hand.
// "We could not read the figures" would be untrue: they were read, and refused.
Deno.test("review: every figure over the limits is an empty form, not an unreadable document", async () => {
  const huge = { ...REPORT, net_revenue: 1e15, operating_result: 1e15, depreciation: 1e15, ebitda: 1e15, equity: -1e15, employee_count: 2_147_483_648 };
  const { w, call } = world(huge);
  const r = await call({ review: true });
  assertEquals([r.status, r.body.success, r.body.saved], [200, true, false]);
  const d = r.body.extracted_data;
  assertEquals([d.net_revenue, d.ebitda, d.equity, d.employee_count, d.operating_result, d.ebitda_computed], [null, null, null, null, null, false]);
  assertEquals([d.document_year, d.document_type], [2025, "balance_sheet"]);
  assertEquals(w.profileWrites.length, 0);
  // It was read: the reading is used, as any reading that came back, and the document is not a failed one.
  assertEquals([w.consumed, w.refunded], [1, 0]);
  assertEquals(w.docs.at(-1)?.processing_status, "completed");
  // One figure over, the others not read at all: the same.
  const one = world({ ...REPORT, net_revenue: 1e15, operating_result: null, depreciation: null, ebitda: null, equity: null, employee_count: null });
  assertEquals((await one.call({ review: true })).status, 200);
  // Nothing read and nothing refused is still an unreadable document, and so is a document that is no statement at all.
  const none = world({ ...REPORT, net_revenue: null, operating_result: null, depreciation: null, ebitda: null, equity: null, employee_count: null });
  const rn = await none.call({ review: true });
  assertEquals([rn.status, none.w.refunded], [422, 1]);
  const other = world({ ...huge, document_type: "other" });
  const ro = await other.call({ review: true });
  assertEquals([ro.status, ro.body.code, other.w.refunded], [422, "not_financial", 1]);
});

Deno.test("build 26: every figure over the limits keeps its banner, since it has no form to fill in", async () => {
  const { w, call } = world({ ...LEDGER, net_revenue: 1e15, equity: 1e15, depreciation: null });
  const r = await call();
  assertEquals([r.status, r.body.success, r.body.saved, r.body.extracted_data.extraction_confidence], [200, true, false, "low"]);
  assertEquals([w.profileWrites.length, w.refunded], [0, 1]);
});

Deno.test("only `review: true` skips the write: another value is an old caller", async () => {
  for (const review of ["true", 1, false, undefined]) {
    const { w, call } = world(REPORT);
    await call({ review });
    assertEquals(w.profileWrites.length, 1, String(review));
  }
});

Deno.test("a fractional headcount is rounded and named, on both paths", async () => {
  const a = world({ ...REPORT, employee_count: 4.5 });
  const r = await a.call({ review: true });
  assertEquals([r.body.extracted_data.employee_count, r.body.extracted_data.employee_count_printed], [5, 4.5]);
  assert(r.body.warnings.includes("headcount_rounded"));
  const b = world({ ...REPORT, employee_count: "4,5" });
  await b.call();
  assertEquals(b.w.profileWrites[0].employee_count, 5);
});

Deno.test("another company's statement, an older year and a ledger over an annual report are named", async () => {
  const saved: ProfileRow = { ...PROFILE, raw_ocr_json: { document_year: 2025, document_type: "balance_sheet" } };
  const other = await world({ ...REPORT, tax_number: "87654321-2-41" }).call({ review: true });
  assertEquals(other.body.warnings[0], "other_company");
  assertEquals(other.body.document_company, REPORT.company_name);
  const older = await world({ ...REPORT, document_year: 2023 }, { profile: saved }).call({ review: true });
  assert(older.body.warnings.includes("older_year"));
  const ledger = await world(LEDGER, { profile: saved }).call({ review: true });
  assert(ledger.body.warnings.includes("ledger_over_statement"));
  const same = await world(REPORT, { profile: saved }).call({ review: true });
  assertEquals(same.body.warnings, ["unit_converted"]);
});

Deno.test("build 26: a ledger uploaded after the annual report of the same year does not overwrite it", async () => {
  const report = { document_year: 2025, document_type: "balance_sheet" };
  const saved: ProfileRow = { ...PROFILE, yearly_revenue: null, net_revenue: 7341000, ebitda: 905000, equity: 5127000, employee_count: 0, raw_ocr_json: report };
  const ledger = { ...LEDGER, operating_result: 800000, employee_count: 2 };
  const kept = world(ledger, { profile: saved });
  const r = await kept.call();
  assertEquals([r.status, r.body.success, r.body.saved], [200, true, true]);
  assertEquals(Object.keys(kept.w.profileWrites[0]), ["updated_at"], "no figure, and the saved report stays the saved document");
  assert(r.body.message.includes("megtartottuk"), r.body.message);
  // What the report left empty is filled in; a typed revenue counts as known.
  const gap = world(ledger, { profile: { ...saved, yearly_revenue: 7000000, net_revenue: null, equity: null } });
  await gap.call();
  assertEquals(gap.w.profileWrites[0].equity, 4315000);
  assertEquals(Object.keys(gap.w.profileWrites[0]).sort(), ["equity", "updated_at"]);
  // The other way round, and for a newer year, the upload is written as before.
  const report2 = world(REPORT, { profile: { ...saved, raw_ocr_json: { document_year: 2025, document_type: "general_ledger" } } });
  const r2 = await report2.call();
  assertEquals([report2.w.profileWrites[0].equity, r2.body.message.includes("megtartottuk")], [5127000, false]);
  assert("raw_ocr_json" in report2.w.profileWrites[0]);
  const newer = world({ ...ledger, document_year: 2026 }, { profile: saved });
  await newer.call();
  assertEquals(newer.w.profileWrites[0].equity, 4315000);
});

Deno.test("the other company's name and tax number are not stored", async () => {
  const { w, call } = world({ ...REPORT, company_name: "Idegen Titkos Zrt.", tax_number: "87654321-2-41" });
  await call({ review: true });
  const stored = JSON.stringify(w.docs);
  assert(stored.includes('"company_match":"mismatch"'), stored);
  assert(!stored.includes("Titkos") && !stored.includes("87654321"), stored);
});

Deno.test("each cause has its own answer, and a reading that gave nothing is given back", async () => {
  const none = { ...REPORT, net_revenue: null, operating_result: null, depreciation: null, equity: null, employee_count: null };
  const cases: [string, unknown, Record<string, unknown>, number][] = [
    ["pdf_password", refused(), { file_base64: LOCKED_PDF }, 422],
    ["pdf_password", none, { file_base64: LOCKED_PDF }, 422],
    ["file_damaged", refused(), {}, 422],
    ["too_long", refused(), { file_base64: LONG_PDF }, 422],
    ["too_long", new AiUnavailableError("claude_timeout"), { file_base64: LONG_PDF }, 422],
    ["temporary", down(), {}, 503],
    ["temporary", new AiUnavailableError("claude_timeout"), {}, 503],
    ["temporary", new TypeError("ours"), {}, 503],
    ["temporary", down(), { file_base64: LOCKED_PDF }, 503],
    ["temporary", down(), { file_base64: LONG_PDF }, 503],
    // Ours, though the status alone would blame the file: no credit is a 400 too, a bad key a 401.
    ["temporary", new AiUnavailableError("claude_credit", 400), { file_base64: LOCKED_PDF }, 503],
    ["temporary", new AiUnavailableError("claude_error", 401), { file_base64: LONG_PDF }, 503],
    ["temporary", new AiUnavailableError("claude_no_key"), {}, 503],
    ["unreadable", new AiUnavailableError("claude_bad_json", 200), {}, 422],
    ["unreadable", "Sajnos nem látom a számokat.", {}, 422],
    ["unreadable", none, {}, 422],
    ["not_financial", { ...none, document_type: "other" }, {}, 422],
  ];
  for (const [code, answer, body, http] of cases) {
    const { w, call } = world(answer);
    const r = await call({ review: true, ...body });
    assertEquals([r.status, r.body.code, r.body.success], [http, code, false], code);
    assertEquals(r.body.error, UPLOAD_ERROR_TEXT[code as keyof typeof UPLOAD_ERROR_TEXT]);
    assertEquals([w.consumed, w.refunded, w.profileWrites.length], [1, 1, 0], code);
    assertEquals(w.refundedTo, ["user-1"], "the caller's own reading, nobody else's");
    assertEquals(w.docs[0].processing_status, "failed", code);
  }
});

Deno.test("a file that is not what it claims is refused before anything is counted or paid", async () => {
  for (const file_base64 of [b64("PK\x03\x04 word"), b64("ftypheic"), "%%%not base64%%%"]) {
    const { w, call } = world(REPORT);
    const r = await call({ review: true, file_base64 });
    assertEquals([r.status, r.body.code], [422, "file_damaged"]);
    assertEquals([w.consumed, w.sent.length, w.docs.length], [0, 0, 0]);
  }
});

Deno.test("the browser's data URL is read: the model gets bare base64", async () => {
  const { w, call } = world(REPORT);
  const r = await call({ review: true, file_base64: `data:application/pdf;base64,${PDF}` });
  assertEquals(r.status, 200);
  assertEquals(w.sent[0].base64, PDF);
});

Deno.test("the model gets the file's real type, not the declared one", async () => {
  const { w, call } = world(REPORT);
  await call({ review: true, file_base64: PNG, mime_type: "image/jpeg" });
  assertEquals(w.sent[0].mimeType, "image/png");
});

Deno.test("build 26: an unreadable file keeps its own banner (200, low), writes nothing and is given back", async () => {
  const none = { ...REPORT, net_revenue: null, operating_result: null, depreciation: null, equity: null, employee_count: null };
  const { w, call } = world(none);
  const r = await call();
  assertEquals([r.status, r.body.success, r.body.extracted_data.extraction_confidence], [200, true, "low"]);
  assertEquals([w.profileWrites.length, w.refunded], [0, 1]);
  assertEquals(w.refundedTo, ["user-1"]);
});

Deno.test("a profile write that fails is an error, and the reading is given back", async () => {
  const { w, call } = world(REPORT, { updateProfile: () => Promise.reject(new Error("invalid input syntax")) });
  const r = await call();
  assertEquals([r.status, r.body.code], [503, "temporary"]);
  assert(!JSON.stringify(r.body).includes("invalid input"), "the database's text stays inside");
  assertEquals(w.refunded, 1);
});

// What Gemini really answered on 2026-12-10 to an upload from the web: the refused file, whole, inside the message.
// What a provider once answered: our helper does not let such a text through, and the handler must not rely on that.
const providerEcho = (data: string) =>
  Object.assign(new Error(`[400 Bad Request] Invalid value at 'contents[0].parts[1].inline_data.data' (TYPE_BYTES), Base64 decoding failed for "${data}"`), { name: "ProviderError", status: 400 });

Deno.test("an error never carries the document: not in the answer, not in the row, not in the log", async () => {
  const pgEcho = Object.assign(new Error('invalid input syntax for type integer: "7341000"'), { name: "Error", code: "22P02" });
  const runs: [unknown, Partial<DocumentDeps>][] = [
    [providerEcho(PDF), {}],
    [providerEcho(`data:application/pdf;base64,${PDF}`), {}],
    [REPORT, { updateProfile: () => Promise.reject(pgEcho) }],
    [REPORT, { updateDocument: () => Promise.reject(providerEcho(PDF)) }],
    [`MINTA MŰHELY árbevétele 7341000`, {}],
  ];
  for (const [answer, over] of runs) {
    for (const review of [true, false]) {
      const { w, call } = world(answer, over);
      const r = await call({ review });
      const error = r.status === 200 ? "" : JSON.stringify(r.body);
      const all = [error, String(w.docs[0].error_message ?? ""), ...w.lines].join("\n");
      assert(!all.includes(PDF.slice(0, 20)) && !/7341000|MINTA|Base64 decoding|invalid input/.test(all), all);
      assert(String(w.docs[0].error_message ?? "").length < 250);
    }
  }
});

Deno.test("the log still says what went wrong: our code, the error's class and its status", async () => {
  const { w, call } = world(refused());
  await call({ review: true });
  assert(w.lines.includes("process-master-document hiba: file_damaged (AiUnavailableError 400 gemini_busy)"), w.lines.join("\n"));
  assertEquals(w.docs[0].error_message, `file_damaged: ${UPLOAD_ERROR_TEXT.file_damaged}`);
});

Deno.test("nothing is given back that was not consumed", async () => {
  const { w, call } = world(REPORT, { countAttempts: () => Promise.reject(new Error("down")) });
  const r = await call({ review: true });
  assertEquals([r.status, w.consumed, w.refunded], [503, 0, 0]);
});

Deno.test("a failed status update does not spoil a good reading", async () => {
  const { w, call } = world(REPORT, { updateDocument: () => Promise.reject(new Error("down")) });
  const r = await call({ review: true });
  assertEquals([r.status, w.refunded], [200, 0]);
});

Deno.test("the attempts are bounded, since an empty reading is given back", async () => {
  const under = await world(REPORT, { attempts: MAX_ATTEMPTS_PER_DAY - 1 }).call({ review: true });
  assertEquals(under.status, 200);
  let since = "";
  const { w, call } = world(REPORT, { countAttempts: (_id, s) => { since = s; return Promise.resolve(MAX_ATTEMPTS_PER_DAY); } });
  const r = await call({ review: true });
  assertEquals([r.status, r.body.code, w.consumed, w.sent.length], [429, "too_many_attempts", 0, 0]);
  assertEquals(since, "2026-12-10T00:00:00.000Z");
});

Deno.test("the daily cap answers with its own status before the model is called, and nothing is given back", async () => {
  const { w, call } = world(REPORT, {
    consumeOcr: () => Promise.resolve({ allowed: false, status: 429, body: { success: false, error: "Mára elérted", code: "ocr_daily_limit" } }),
  });
  const r = await call({ review: true });
  assertEquals([r.status, r.body.code, w.sent.length, w.refunded], [429, "ocr_daily_limit", 0, 0]);
});

Deno.test("who may call it: no token, a bad token, another user's profile, an unknown profile", async () => {
  assertEquals((await world(REPORT).call({}, "")).status, 401);
  assertEquals((await world(REPORT).call({}, "Bearer bad")).status, 401);
  const foreign = world(REPORT, { profile: { ...PROFILE, user_id: "user-2" } });
  assertEquals((await foreign.call({ review: true })).status, 403);
  assertEquals([foreign.w.consumed, foreign.w.sent.length], [0, 0]);
  assertEquals((await world(REPORT, { profile: null }).call()).status, 404);
});

Deno.test("no figure, name or document text reaches the log", async () => {
  for (const answer of [{ ...REPORT, employee_count: 4.5 }, `A cég: MINTA MŰHELY, árbevétel 7341`, { ...REPORT, document_type: "other", net_revenue: "titok 7341" }]) {
    for (const review of [true, false]) {
      const { w, call } = world(answer);
      await call({ review });
      const all = w.lines.join("\n");
      assert(w.lines.length > 0);
      assert(!/7341|5127|MINTA|Minta|12345678|titok/.test(all), all);
    }
  }
});
