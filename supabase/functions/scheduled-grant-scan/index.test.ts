// The scheduled search had no test at all (Ellenőr 11881). With GRANT_SEARCH=words nothing about a company may go to
// Google, and this function is the only one nobody sees running, so the switch is checked here as well.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Deps, handler } from "./index.ts";

type Profile = { id: string; search_frequency: string; subscription_tier: string; trial_ends_at: string | null };
const PRO: Profile = { id: "u-1", search_frequency: "daily", subscription_tier: "pro", trial_ends_at: null };

function setup(w: { env?: Record<string, string | undefined>; due?: Profile[]; companies?: Record<string, string[]>; rearmFails?: string[]; matchFails?: string[] } = {}) {
  const runs: [string, string, boolean][] = [];
  const log: string[] = [];
  const filters: string[] = [];
  const admin = {
    from: (table: string) => ({
      select: () => {
        const q = {
          neq: (c: string, v: string) => (filters.push(`${c}!=${v}`), q),
          lte: (c: string) => (filters.push(`${c}<=now`), q),
          order: () => q,
          limit: (n: number) => (filters.push(`limit ${n}`), Promise.resolve({ data: w.due ?? [PRO], error: null })),
          eq: (_c: string, id: string) => Promise.resolve({ data: (w.companies?.[id] ?? [`c-${id}`]).map((c) => ({ id: c })), error: null }),
        };
        return q;
      },
      update: (patch: { next_scan_at: string | null }) => ({
        eq: (_c: string, id: string) => {
          const days = Math.round((new Date(patch.next_scan_at ?? 0).getTime() - Date.now()) / 864e5);
          log.push(`${table} ${id} next in ${days} days`);
          return Promise.resolve({ error: w.rearmFails?.includes(id) ? { message: "x" } : null });
        },
      }),
    }),
  };
  const env: Record<string, string | undefined> = { SCHEDULER_SECRET: "s", GEMINI_API_KEY: "g-key", SUPABASE_URL: "http://x", SUPABASE_SERVICE_ROLE_KEY: "service", ...w.env };
  const keys: string[] = [];
  const deps: Deps = {
    // deno-lint-ignore no-explicit-any
    createClient: ((_u: string, key: string) => (keys.push(key), admin)) as any,
    env: (n) => env[n],
    runMatching: (_client, id, key, byWords) => {
      log.push(`match ${id}`);
      runs.push([id, key, byWords ?? false]);
      if (w.matchFails?.includes(id)) return Promise.reject(new Error("x"));
      return Promise.resolve({ candidates: 3, scored: 3, inserted: 2, skippedLowScore: 1, excluded: 0 });
    },
  };
  return { deps, runs, log, filters, keys };
}
const call = (secret = "s") => new Request("http://x/scheduled-grant-scan", { method: "POST", headers: { Authorization: `Bearer ${secret}` } });

Deno.test("GRANT_SEARCH=words reaches the matching, also without a Gemini key; any other value is the old search", async () => {
  const words = setup({ env: { GRANT_SEARCH: "words", GEMINI_API_KEY: undefined } });
  assertEquals((await handler(call(), words.deps)).status, 200);
  assertEquals(words.runs, [["c-u-1", "", true]]);
  for (const GRANT_SEARCH of [undefined, "", "vector", "WORDS"]) {
    const old = setup({ env: { GRANT_SEARCH } });
    await handler(call(), old.deps);
    assertEquals(old.runs, [["c-u-1", "g-key", false]], String(GRANT_SEARCH));
  }
});

Deno.test("only the scheduler may start it, and it does not run half configured", async () => {
  for (const [env, secret, status] of [
    [{}, "wrong", 401],
    [{}, "", 401],
    [{ SCHEDULER_SECRET: undefined }, "", 503],
    [{ GEMINI_API_KEY: undefined }, "s", 503],
  ] as const) {
    const w = setup({ env });
    assertEquals((await handler(call(secret), w.deps)).status, status);
    assertEquals([w.runs, w.keys], [[], []]);
  }
});

Deno.test("each due user is put off first, then each of their companies is matched; one failure stops nobody else", async () => {
  const w = setup({
    due: [PRO, { ...PRO, id: "u-2", subscription_tier: "free" }, { ...PRO, id: "u-3" }],
    companies: { "u-1": ["a", "b"], "u-3": ["c"] },
    rearmFails: ["u-2"],
    matchFails: ["a"],
  });
  const res = await handler(call(), w.deps);
  assertEquals(await res.json(), { success: true, users_processed: 2, matches_created: 4, failures: 2 });
  assertEquals(w.log, ["profiles u-1 next in 1 days", "match a", "match b", "profiles u-2 next in 7 days", "profiles u-3 next in 1 days", "match c"]);
  assertEquals([w.filters, w.keys], [["search_frequency!=manual", "next_scan_at<=now", "limit 25"], ["service"]]);
});
