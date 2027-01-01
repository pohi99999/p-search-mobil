// Round 12-10, C3: a grant whose call surely rules the company out takes no scoring place, is not sent to the model, and
// is stored with its reason and 0 points. Run on the real entry (runMatchingForProfile), over a fake PostgREST that
// returns only the columns a select asks for; the rules are the rows the migration inserts (callTexts.json).
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { REASON_WITHOUT_CONDITIONS, runMatchingForProfile } from "./matching.ts";
import { isVisibleMatch } from "./digest.ts";
import { loadEligibilityCheck } from "./exclusion-check.ts";

type Row = Record<string, unknown>;
const CALLS = JSON.parse(await Deno.readTextFile(new URL("../../../src/lib/__tests__/fixtures/callTexts.json", import.meta.url))) as Row[];
const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${encodeURIComponent(code)}`;

interface World {
  profile?: Row;
  grants: Row[];
  matches?: Row[];
  chunks?: string[];
  windows?: Row[];
  /** The columns or tables of the migration are missing. */
  old?: "profile" | "calls" | "throws";
  /** The read of the applied matches fails. */
  statusFails?: boolean;
  /** Every rule is switched on, the ones that wait for their check too. */
  allRules?: boolean;
  /** What the model gives; null = the call fails. */
  score?: number | null;
  /** The reason the model writes for every grant. */
  reason?: string;
}

const NEW_COLUMNS = /avg_headcount|project_county|operating_result/;

/** Splits a select list at its top-level commas. */
function columnsOf(select: string): string[] {
  const out: string[] = [];
  let depth = 0, word = "";
  for (const ch of select) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(word.trim()); word = ""; } else word += ch;
  }
  return [...out, word.trim()];
}

/** The row as PostgREST gives it for this select: the asked columns only, inside an embedded list too. */
function pick(row: Row, select: string): Row {
  return Object.fromEntries(columnsOf(select).map((c) => {
    const [, name, nested] = c.match(/^(\w+)(?::\w+\((.*)\))?$/)!;
    const value = row[name] ?? null;
    return [name, nested && Array.isArray(value) ? value.map((v) => pick(v as Row, nested)) : value];
  }));
}

async function search(w: World) {
  const tables: Record<string, Row[]> = {
    business_profiles: [{ id: "b0", project_county: "Heves", yearly_revenue: 1 }, { id: "b1", company_name: "Minta Kft.", employee_count: null, yearly_revenue: null, net_revenue: null, ...w.profile }],
    grants: w.grants,
    grant_call_texts: w.allRules ? CALLS.map((c) => ({ ...c, rules: (c.rules as Row[]).map((r) => ({ ...r, active: true })) })) : CALLS,
    grant_windows: w.windows ?? [],
    grant_matches: (w.matches ?? []).map((m) => ({ business_id: "b1", status: "new", feedback: null, ...m })),
  };
  const prompts: string[] = [];
  const embedded: string[] = [];
  const supabase = {
    rpc: () => Promise.resolve({ data: (w.chunks ?? []).map((grant_id) => ({ grant_id })), error: null }),
    from(table: string) {
      if (w.old === "throws" && table === "grant_call_texts") throw new TypeError("no such table");
      const tests: ((r: Row) => boolean)[] = [];
      let select = "", patch: Row | null = null, max = Infinity, byApplied = false;
      const answer = () => {
        if (w.statusFails && byApplied) return { data: null, error: { code: "57014" } };
        if (w.old === "calls" && table === "grant_call_texts") return { data: null, error: { code: "PGRST205" } };
        if (w.old === "profile" && table === "business_profiles" && NEW_COLUMNS.test(select)) return { data: null, error: { code: "42703" } };
        const rows = tables[table].filter((r) => tests.every((t) => t(r))).slice(0, max);
        if (patch) rows.forEach((r) => Object.assign(r, patch));
        return { data: rows.map((r) => pick(r, select)), error: null };
      };
      const b = {
        select(c: string) { select = c; return b; },
        update(p: Row) { patch = p; return b; },
        eq(c: string, v: unknown) { byApplied ||= v === "applied"; tests.push((r) => r[c] === v); return b; },
        in(c: string, ids: unknown[]) { tests.push((r) => ids.includes(r[c])); return b; },
        is(c: string, v: null) { tests.push((r) => (r[c] ?? null) === v); return b; },
        not(c: string, _op: string, list: string) { tests.push((r) => !list.includes(`"${r[c]}"`)); return b; },
        gt(c: string, v: string) { tests.push((r) => String(r[c] ?? "") > v); return b; },
        or: () => b,
        order: () => b,
        limit(n: number) { max = n; return b; },
        single() { const a = answer(); return Promise.resolve(a.data ? { data: a.data[0] ?? null, error: null } : a); },
        upsert(rows: Row[]) {
          for (const row of rows) {
            const had = tables[table].find((r) => r.business_id === row.business_id && r.grant_id === row.grant_id);
            if (had) Object.assign(had, row);
            else tables[table].push({ status: "new", feedback: null, ...row });
          }
          return Promise.resolve({ error: null });
        },
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve().then(answer).then(ok, ko),
      };
      return b;
    },
  };
  const realFetch = globalThis.fetch;
  const realGet = Deno.env.get;
  Deno.env.get = (name) => (name === "ANTHROPIC_API_KEY" ? "k" : undefined);
  globalThis.fetch = ((url: unknown, init?: RequestInit) => {
    const body = String(init?.body ?? "");
    if (String(url).includes("embedContent")) {
      embedded.push(JSON.parse(body).content.parts[0].text);
      return Promise.resolve(new Response(JSON.stringify({ embedding: { values: Array(768).fill(0.1) } }), { status: 200 }));
    }
    const prompt = JSON.parse(body).messages[0].content as string;
    prompts.push(prompt);
    if (w.score === null) return Promise.resolve(new Response("{}", { status: 400 }));
    const scored = [...prompt.matchAll(/^id: (.+)$/gm)].map((m) => ({ grant_id: m[1], match_score: w.score ?? 70, match_reasoning: w.reason ?? "Illik." }));
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(scored) }], stop_reason: "end_turn" }), { status: 200 }));
  }) as typeof fetch;
  try {
    // deno-lint-ignore no-explicit-any
    const summary = await runMatchingForProfile(supabase as any, "b1", "key");
    return { summary, stored: tables.grant_matches, prompts, embedded, sent: prompts.flatMap((p) => [...p.matchAll(/^id: (.+)$/gm)].map((m) => m[1])) };
  } finally {
    globalThis.fetch = realFetch;
    Deno.env.get = realGet;
  }
}

const grant = (id: string, code?: string): Row => ({ id, title: `GINOP ${id}`, deadline: null, eligibility_criteria: "Mikrovállalkozás", source_url: code ? link(code) : null });
const others = (n: number) => Array.from({ length: n }, (_, i) => grant(`g${i}`));
const G213 = grant("g213", "GINOP_PLUSZ-2.1.3-24");
const K510 = grant("k510", "KEHOP_PLUSZ-5.1.0-26");
/** Surely out of 2.1.3 (revenue) and 5.1.0 (county). */
const SMALL = { yearly_revenue: 5000000, project_county: "Vas" };
const row = (rows: Row[], id: string) => rows.find((r) => r.grant_id === id);

Deno.test("a surely excluded grant takes none of the 12 places, is not scored, and is stored with its reason and 0 points", async () => {
  const r = await search({ profile: SMALL, grants: [...others(14), G213], chunks: ["g5", "g213"] });
  assertEquals(r.sent, ["g5", "g0", "g1", "g2", "g3", "g4", "g6", "g7", "g8", "g9", "g10", "g11"], "the model gets 12 others");
  assertEquals(r.summary, { candidates: 12, scored: 12, inserted: 12, skippedLowScore: 0, excluded: 1 });
  const out = row(r.stored, "g213")!;
  assertEquals(out.match_score, 0);
  assertEquals(String(out.match_reasoning).startsWith("Kizáró ok: éves árbevétel (a kiírásban: legalább 42 857 143 Ft, a profilodban: 5"), true, String(out.match_reasoning));
  assertEquals(out.status, "new");
});

Deno.test("the match stored earlier with a high score is overwritten and stays among the current ones", async () => {
  const before = [{ grant_id: "g213", match_score: 60, match_reasoning: "Jó.", status: "stale" }, { grant_id: "regi", match_score: 80 }];
  const r = await search({ profile: SMALL, grants: [G213, ...others(2)], matches: before, chunks: ["g213"] });
  assertEquals([row(r.stored, "g213")!.match_score, row(r.stored, "g213")!.status], [0, "new"]);
  assertEquals(row(r.stored, "regi")!.status, "stale");
});

Deno.test("an unknown value excludes nothing: the grant is scored as before", async () => {
  for (const profile of [{}, { yearly_revenue: null, employee_count: 3 }]) {
    const r = await search({ profile, grants: [G213, K510, ...others(2)] });
    assertEquals(r.sent, ["g213", "k510", "g0", "g1"]);
    assertEquals(r.summary.excluded, 0);
  }
});

Deno.test("a rejected grant stays out even when it is excluded too", async () => {
  const r = await search({ profile: SMALL, grants: [G213, K510, ...others(1)], matches: [{ grant_id: "g213", match_score: 60, feedback: "not_relevant" }] });
  assertEquals(r.sent, ["g0"]);
  assertEquals(r.summary.excluded, 1);
  assertEquals(row(r.stored, "g213")!.match_score, 60);
});

Deno.test("a grant already applied for keeps its score and reasoning, whatever rules it out now", async () => {
  const matches = [{ grant_id: "g213", match_score: 82, match_reasoning: "Jó.", status: "applied" }, { grant_id: "k510", match_score: 60, match_reasoning: "Régi.", status: "ignored" }];
  const r = await search({ profile: SMALL, grants: [G213, K510, ...others(1)], matches });
  assertEquals([row(r.stored, "g213")!.match_score, row(r.stored, "g213")!.match_reasoning, row(r.stored, "g213")!.status], [82, "Jó.", "applied"]);
  assertEquals([row(r.stored, "k510")!.match_score, row(r.stored, "k510")!.status], [0, "ignored"]);
  assertEquals([r.sent, r.summary.excluded], [["g0"], 1]);
  const alone = await search({ profile: SMALL, grants: [G213], matches, score: null });
  assertEquals([alone.summary.excluded, row(alone.stored, "g213")!.match_score], [0, 82]);
});

Deno.test("another company's application does not count", async () => {
  const r = await search({ profile: SMALL, grants: [G213, ...others(1)], matches: [{ business_id: "b0", grant_id: "g213", match_score: 82, status: "applied" }] });
  assertEquals(r.stored.filter((m) => m.grant_id === "g213").map((m) => [m.business_id, m.match_score]), [["b0", 82], ["b1", 0]]);
});

Deno.test("when the applied ones cannot be read, no score is overwritten and the search goes on", async () => {
  const r = await search({ profile: SMALL, grants: [G213, ...others(2)], matches: [{ grant_id: "g213", match_score: 82, status: "applied" }], statusFails: true });
  assertEquals([row(r.stored, "g213")!.match_score, r.sent, r.summary.excluded], [82, ["g0", "g1"], 0]);
});

// Ellenőr 11416: each of these fields could fall out of the select list without a test noticing.
Deno.test("every profile field the conditions read is asked for", async () => {
  const BAY = grant("bay", "2025-1.1.1-BAY_VOUCHER");
  const G145 = grant("g145", "GINOP_PLUSZ-1.4.5-25");
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(new Date()).slice(0, 4));
  const cases: [string, Row, Row, string | null][] = [
    ["net_revenue", { net_revenue: 5000000 }, G213, "éves árbevétel (a kiírásban: legalább 42 857 143 Ft, a profilodban: 5"],
    ["avg_headcount", { avg_headcount: 1 }, BAY, "létszám (a kiírásban: legalább 2 fő, a profilodban: 1 fő)"],
    ["employee_count", { employee_count: 1 }, BAY, "létszám (a kiírásban: legalább 2 fő, a profilodban: 1 fő)"],
    ["company_size", { company_size: "large" }, BAY, "a profilodban: nagyvállalat)"],
    ["equity", { equity: -1 }, BAY, "saját tőke (a kiírásban: nem lehet negatív, a profilodban: -1 Ft)"],
    ["operating_result", { operating_result: 5 }, G145, "üzemi eredmény (a kiírásban: legalább 10 000 000 Ft, a profilodban: 5 Ft)"],
    ["legal_form", { legal_form: "sole_trader" }, BAY, "a profilodban: egyéni vállalkozó)"],
    ["closed_years", { closed_years: 2, closed_years_on: `${year}-01-01` }, G145, "a profilodban: 2 év)"],
    // Answered a year ago: one more year has closed since, so it may be enough by now.
    ["closed_years_on", { closed_years: 2, closed_years_on: `${year - 1}-12-01` }, G145, null],
  ];
  for (const [name, profile, g, reason] of cases) {
    const r = await search({ profile, grants: [g, ...others(1)], allRules: true });
    assertEquals(r.summary.excluded, reason === null ? 0 : 1, name);
    if (reason !== null) assertStringIncludes(String(row(r.stored, g.id as string)!.match_reasoning), reason, name);
  }
});

Deno.test("only excluded grants: stored without a scoring call", async () => {
  const r = await search({ profile: SMALL, grants: [G213, K510], score: null });
  assertEquals(r.prompts.length, 0);
  assertEquals(r.summary, { candidates: 0, scored: 0, inserted: 0, skippedLowScore: 0, excluded: 2 });
  assertEquals(r.stored.map((m) => m.grant_id), ["g213", "k510"]);
});

Deno.test("behind the 12th place nobody is looked at, so no far-off exclusion lands in the list", async () => {
  const r = await search({ profile: SMALL, grants: [...others(13), G213] });
  assertEquals(r.summary.excluded, 0);
  assertEquals(row(r.stored, "g213"), undefined);
});

Deno.test("a database older than the migration, or any failed read: the search runs as before", async () => {
  for (const old of ["profile", "calls", "throws"] as const) {
    const r = await search({ profile: SMALL, grants: [G213, ...others(2)], old });
    assertEquals(r.sent, ["g213", "g0", "g1"], old);
    assertEquals(r.summary, { candidates: 3, scored: 3, inserted: 3, skippedLowScore: 0, excluded: 0 }, old);
  }
});

Deno.test("the weekly e-mail leaves the excluded grant out", async () => {
  const r = await search({ profile: SMALL, grants: [G213, ...others(1)] });
  const visible = r.stored.map((m) => [m.grant_id, isVisibleMatch({ ...m, id: "m", created_at: "2026-12-10T10:00:00Z", grants: { id: m.grant_id, title: "GINOP" } } as unknown as Parameters<typeof isVisibleMatch>[0], new Date())]);
  assertEquals(visible, [["g0", true], ["g213", false]]);
});

Deno.test("the model is told not to call the company eligible", async () => {
  const r = await search({ grants: others(1) });
  assertStringIncludes(r.prompts[0], 'a "jogosult" szót se használd');
});

// Ellenőr, #356: the select of the search could lose net_revenue without any test noticing.
Deno.test("the search describes the company with the revenue of the statement, and a headcount of 0", async () => {
  const r = await search({ profile: { net_revenue: 9000000, employee_count: 0 }, grants: others(1) });
  for (const text of [r.embedded[0], r.prompts[0]]) {
    assert(/Éves árbevétel: 9\s000\s000 Ft/.test(text), text.slice(0, 600));
    assertStringIncludes(text, "Alkalmazottak száma: 0");
  }
});

Deno.test("the New Year of the closed-years answer is the one in Budapest", async () => {
  const answer = (data: unknown) => ({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data, error: null }) }), then: (ok: (v: unknown) => unknown) => ok({ data, error: null }) }) });
  const supabase = { from: (t: string) => answer(t === "business_profiles" ? { closed_years: 2, closed_years_on: "2026-12-10" } : CALLS) };
  const reasonAt = async (now: string) => (await loadEligibilityCheck(supabase, "b1", new Date(now))).exclusion({ source_url: link("GINOP_PLUSZ-1.4.5-25") });
  assertStringIncludes(await reasonAt("2026-12-31T22:59:00Z") ?? "", "lezárt üzleti évek (a kiírásban: legalább 3 teljes év, a profilodban: 2 év)");
  assertEquals(await reasonAt("2026-12-31T23:01:00Z"), null);
});

Deno.test("the model gets the closing of the window that counts now, unless the deadline moved after it was read", async () => {
  const far = { ...G213, deadline: "2099-05-03T22:00:00Z" };
  const windows = [{ call_code: "GINOP_PLUSZ-2.1.3-24", label: "4", opens_at: null, closes_at: "2098-02-02T11:00:00Z", amount_min: 30000000, amount_max: 100000000, checked_on: "2026-12-10" }];
  const line = async (grant: Row) => (await search({ grants: [grant], windows })).prompts[0].match(/^Határidő: .*$/m)![0];
  assertEquals(await line(far), "Határidő: 2098. 02. 02. 12:00");
  assertEquals(await line({ ...far, deadline_changed_at: "2026-12-11T08:00:00Z" }), "Határidő: 2099. 05. 04.");
});

// Card addebf0b: the quick check had the sixteen closed years, the reason beside it said they were not proved.
Deno.test("the reason says nothing about the conditions of a call the quick check answers; of any other call it stays whole", async () => {
  const fit = "A digitalizációs cél illik a kiíráshoz.";
  const doubt = "A lezárt üzleti évek száma nincs igazolva.";
  const reasons = async (w: Partial<World>) => {
    const r = await search({ profile: { closed_years: 16, closed_years_on: "2026-12-10" }, grants: [G213, ...others(1)], reason: `${fit} ${doubt}`, ...w });
    return ["g213", "g0"].map((id) => row(r.stored, id)!.match_reasoning);
  };
  assertEquals(await reasons({}), [fit, `${fit} ${doubt}`]);
  assertEquals(await reasons({ reason: doubt }), [REASON_WITHOUT_CONDITIONS, doubt]);
  assertEquals(await reasons({ reason: " " }), [REASON_WITHOUT_CONDITIONS, "Nincs részletes indoklás."]);
  assertEquals(await reasons({ old: "calls" }), [`${fit} ${doubt}`, `${fit} ${doubt}`], "no conditions read: as before");
});

Deno.test("only a call the quick check answers is marked for the model, and the amount goes by the name of the money", async () => {
  const r = await search({
    grants: [{ ...G213, grant_type: "Pénzügyi eszköz– hitel", amount_min: 3000000, amount_max: 20000000 }, { ...grant("both"), grant_type: "Vissza nem térítendő és hitel", amount_max: 5000000 }, { ...grant("vc"), grant_type: "Pénzügyi eszköz – kockázati tőke", amount_max: 5000000 }, grant("none")],
  });
  const blocks = r.prompts[0].split("=== ELÉRHETŐ PÁLYÁZATOK ===")[1].split("Értékeld MINDEGYIK")[0].split("--- PÁLYÁZAT ").slice(1);
  assertEquals(blocks.map((b) => b.includes("Ennél a feltételeket külön ellenőrizzük.")), [true, false, false, false]);
  assertEquals(blocks.map((b) => b.match(/^(.+) összege: /m)![1]), ["Hitel", "Támogatás és hitel", "Befektetés", "Támogatás"]);
  assertStringIncludes(r.prompts[0], 'Ahol a pályázatnál ez áll: "Ennél a feltételeket külön ellenőrizzük."');
  assertStringIncludes(r.prompts[0], "ne írd, hogy hiányzik vagy nincs igazolva");
});
