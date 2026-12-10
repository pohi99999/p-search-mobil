// What the search sends of the company, on its real entry: the profile's select list decides what the search can know
// (Ellenőr, the surviving mutant of #356: without net_revenue in the list nothing failed).
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runMatchingForProfile } from "./matching.ts";

const PROFILE: Record<string, unknown> = { id: "b1", company_name: "Minta Kft.", industry_code: "62", employee_count: 0, yearly_revenue: null, net_revenue: 9000000, ebitda: null, equity: null, goals: "gép" };

/** The text of the first request (the embedding of the profile); the search is stopped there. */
async function sentText(profile: Record<string, unknown>): Promise<string> {
  let columns: string[] = [];
  const query = {
    select: (list: string) => { columns = list.split(",").map((c) => c.trim()); return query; },
    eq: () => query,
    single: () => Promise.resolve({ data: Object.fromEntries(Object.entries(profile).filter(([k]) => columns.includes(k))), error: null }),
  };
  // deno-lint-ignore no-explicit-any
  const empty: any = new Proxy(() => {}, { get: (_t, p) => (p === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null }) : empty), apply: () => empty });
  let sent = "";
  const real = globalThis.fetch;
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    sent ||= JSON.parse(String(init?.body)).content.parts[0].text;
    return Promise.reject(new TypeError("stop"));
  }) as typeof fetch;
  try {
    // deno-lint-ignore no-explicit-any
    await runMatchingForProfile({ rpc: () => empty, from: (t: string) => (t === "business_profiles" ? query : empty) } as any, "b1", "key");
  } finally {
    globalThis.fetch = real;
  }
  return sent;
}
const revenueLines = (text: string) => text.replaceAll("\u00a0", " ").split("\n").filter((l) => /árbevétel/i.test(l));

Deno.test("the revenue of a statement is sent when the profile's own is empty, and only one revenue ever", async () => {
  const fromStatement = await sentText(PROFILE);
  assertEquals(revenueLines(fromStatement), ["Éves árbevétel: 9 000 000 Ft"]);
  assertStringIncludes(fromStatement, "\nAlkalmazottak száma: 0\n");
  assertEquals(revenueLines(await sentText({ ...PROFILE, yearly_revenue: 7000000 })), ["Éves árbevétel: 7 000 000 Ft"]);
});
