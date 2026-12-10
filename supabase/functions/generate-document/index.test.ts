// index.ts run as it is: std's serve over a fake listener, supabase-js over a fake PostgREST. Marveen 11386: a document
// for a call that rules the company out says so; and its deadline is the closing that counts now (11336).
import { assert, assertEquals, assertMatch, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import CALLS from "../../../src/lib/__tests__/fixtures/callTexts.json" with { type: "json" };

const USER = "00000000-0000-4000-8000-000000000001";
const ENV: Record<string, string> = { SUPABASE_URL: "http://db.test", SUPABASE_ANON_KEY: "anon", GEMINI_API_KEY: "g" };
const CODE = "GINOP_PLUSZ-2.1.3-24";
const GRANT = {
  id: "g1", title: "GINOP Plusz 2.1.3", grant_type: "VNT", deadline: "2099-05-03T22:00:00Z",
  source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${CODE}`,
};
const WINDOWS = [{ call_code: CODE, label: "4", opens_at: null, closes_at: "2098-02-02T11:00:00Z", amount_min: null, amount_max: null, checked_on: "2026-12-10" }];
const SECTIONS = { executive_summary: "Összefoglaló.", market_analysis: "Piac.", financial_plan: "Terv." };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handled = { request: Request; respondWith: (r: Response | Promise<Response>) => Promise<void> };
/** The requests index.ts gets: each call of ask() is one connection. */
const waiting: Handled[] = [];
let wake = () => {};
const listener = {
  addr: { transport: "tcp", hostname: "x", port: 1 },
  accept: async () => {
    while (waiting.length === 0) await new Promise<void>((resolve) => (wake = resolve));
    const events: (Handled | null)[] = [waiting.shift()!, null];
    return { close() {}, events };
  },
  close() {},
};
// deno-lint-ignore no-explicit-any
const deno = Deno as any;
deno.listen = () => listener;
deno.serveHttp = (conn: { events: (Handled | null)[] }) => ({ nextRequest: () => Promise.resolve(conn.events.shift() ?? null), close() {} });
Deno.env.get = (name) => ENV[name];
await import("./index.ts");

async function ask(profile: Record<string, unknown>, tables: Record<string, unknown>) {
  let prompt = "";
  const saved: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== "db.test") {
      prompt = String(init!.body);
      return Promise.resolve(json({ candidates: [{ content: { parts: [{ text: JSON.stringify(SECTIONS) }] }, finishReason: "STOP" }] }));
    }
    const table = url.pathname.split("/").pop()!;
    if (table === "user") return Promise.resolve(json({ id: USER, aud: "authenticated" }));
    if (init?.method === "PATCH") {
      saved.push(JSON.parse(String(init.body)).ai_context.generated_document_html);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    const one: Record<string, unknown> = {
      profiles: { subscription_tier: "pro", trial_ends_at: null },
      business_profiles: { id: "b1", user_id: USER, company_name: "Minta <Kft.>", ...profile },
      grant_matches: { id: "m1", business_id: "b1", grants: GRANT },
      action_plans: { id: "p1", ai_context: {} },
      grants: [],
      ...tables,
    };
    return Promise.resolve(table in one ? json(one[table]) : json({ code: "PGRST205", message: "x" }, 404));
  }) as typeof fetch;
  try {
    const answered = Promise.withResolvers<Response>();
    waiting.push({
      request: new Request("http://x/", {
        method: "POST",
        headers: { Authorization: "Bearer jwt", "Content-Type": "application/json" },
        body: JSON.stringify({ business_profile_id: "b1", match_id: "m1" }),
      }),
      respondWith: async (r) => answered.resolve(await r),
    });
    wake();
    const res = await answered.promise;
    assertEquals(res.status, 200);
    const html = (await res.json()).html as string;
    assertEquals(saved, [html], "the stored document is the same one");
    return { prompt, html };
  } finally {
    globalThis.fetch = real;
  }
}
const READ = { grant_call_texts: CALLS, grant_windows: WINDOWS };
const noticeOf = (html: string) => html.match(/<p class="notice">(.*?)<\/p>/)?.[1] ?? null;

Deno.test("an excluded company's document says the reason and the date of the call text, above the first section", async () => {
  const { html } = await ask({ yearly_revenue: 5000000 }, READ);
  assertMatch(noticeOf(html)!, /^Figyelem! Kizáró ok: éves árbevétel \(a kiírásban: legalább 42.857.143 Ft, a profilodban: 5.000.000 Ft\) \(a felhívás 2026\. 11\. 13-i szövege alapján\)\.$/);
  assert(html.indexOf('<p class="notice">') < html.indexOf("<h2>"));
  assertStringIncludes(html, "Minta &lt;Kft.&gt;");
});

Deno.test("no notice without a sure reason: unknown values, a call we have not read, a database before the migration", async () => {
  for (const [profile, tables] of [[{}, READ], [{ yearly_revenue: 5000000 }, { ...READ, grant_call_texts: [] }], [{ yearly_revenue: 5000000 }, {}]]) {
    assertEquals(noticeOf((await ask(profile, tables)).html), null);
  }
});

Deno.test("the model gets the closing that counts now", async () => {
  assertStringIncludes((await ask({}, READ)).prompt, "2098. 02. 02. 12:00");
  assertStringIncludes((await ask({}, {})).prompt, "2099. 05. 04.");
});
