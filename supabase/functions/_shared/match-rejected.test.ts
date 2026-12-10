// Round 12-10 (Marveen 11313): a grant the user marked "Nem releváns" takes no scoring place in the next search.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { collectCandidateGrants, rejectedGrantIds, runMatchingForProfile } from "./matching.ts";

type Row = Record<string, unknown>;

// The PostgREST filters this path uses, over plain rows.
function fakeSupabase(tables: Record<string, Row[]>, opts: { chunks?: string[]; failFeedback?: boolean } = {}) {
  return {
    rpc: () => Promise.resolve({ data: (opts.chunks ?? []).map((grant_id) => ({ grant_id })), error: null }),
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const filters: string[] = [];
      const answer = () => (opts.failFeedback && filters.includes("feedback")
        ? { data: null, error: { code: "42703", message: "no such column" } }
        : { data: rows, error: null });
      const b = {
        select: () => b,
        eq(c: string, v: unknown) { filters.push(c); rows = rows.filter((r) => r[c] === v); return b; },
        in(c: string, ids: unknown[]) { rows = rows.filter((r) => ids.includes(r[c])); return b; },
        is(c: string, v: null) { rows = rows.filter((r) => (r[c] ?? null) === v); return b; },
        or: () => b,
        order: () => b,
        limit(n: number) { rows = rows.slice(0, n); return b; },
        single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, ko),
      };
      return b;
    },
  };
}

const grants: Row[] = Array.from({ length: 15 }, (_, i) => ({ id: `g${i}`, title: `GINOP ${i}`, deadline: null, eligibility_criteria: "Mikrovállalkozás" }));
const matches: Row[] = [
  { business_id: "b1", grant_id: "g0", feedback: "not_relevant" },
  { business_id: "b1", grant_id: "g3", feedback: "not_relevant" },
  { business_id: "b1", grant_id: "g1", feedback: "useful" },
  { business_id: "b1", grant_id: "g2", feedback: null },
  { business_id: "b2", grant_id: "g4", feedback: "not_relevant" },
];

Deno.test("only this company's own 'not_relevant' answers count", async () => {
  assertEquals([...await rejectedGrantIds(fakeSupabase({ grant_matches: matches }), "b1")].sort(), ["g0", "g3"]);
  assertEquals([...await rejectedGrantIds(fakeSupabase({ grant_matches: matches }), "b3")], []);
  assertEquals([...await rejectedGrantIds(fakeSupabase({ grant_matches: matches }, { failFeedback: true }), "b1")], [], "a failed read leaves nothing out");
});

Deno.test("a rejected grant gives its place to the next one, a semantic hit too", async () => {
  const pick = async (rejected?: Set<string>) =>
    // deno-lint-ignore no-explicit-any
    (await collectCandidateGrants(fakeSupabase({ grants }, { chunks: ["g3", "g7"] }) as any, "profil", "key", () => Promise.resolve([0.1]), rejected)).candidates.map((g) => g.id);
  assertEquals(await pick(), ["g3", "g7", "g0", "g1", "g2", "g4", "g5", "g6", "g8", "g9", "g10", "g11"]);
  assertEquals(await pick(new Set(["g0", "g3"])), ["g7", "g1", "g2", "g4", "g5", "g6", "g8", "g9", "g10", "g11", "g12", "g13"]);
});

Deno.test("the whole search uses the answers: with every open grant rejected nothing is scored", async () => {
  const run = (rows: Row[], failFeedback = false) => {
    const realFetch = globalThis.fetch;
    // Every model call is refused: reaching the scoring shows as an error, not as a network request.
    globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 400 }))) as typeof fetch;
    const tables = { business_profiles: [{ id: "b1", company_name: "Minta Kft." }], grants: grants.slice(0, 2), grant_matches: rows };
    return runMatchingForProfile(fakeSupabase(tables, { failFeedback }), "b1", "key")
      .then((summary) => summary, () => null)
      .finally(() => { globalThis.fetch = realFetch; });
  };
  const all = ["g0", "g1"].map((grant_id) => ({ business_id: "b1", grant_id, feedback: "not_relevant" }));
  const none = await run(all);
  assertEquals(none, { candidates: 0, scored: 0, inserted: 0, skippedLowScore: 0, excluded: 0 });
  // One answer taken back, or the answers unreadable: the scoring is reached (and refused by the fake model).
  assertEquals(await run([all[0]]), null);
  assertEquals(await run(all, true), null);
});
