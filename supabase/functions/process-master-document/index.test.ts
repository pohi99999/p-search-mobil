// The wiring of index.ts, run as it is: std's serve over a fake listener, supabase-js over a fake PostgREST that gives
// only the columns a select asks for. Without the figures in getProfile's list a known value would look missing, and a
// ledger would overwrite it (Ellenőr 11364).
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const USER = "00000000-0000-4000-8000-000000000001";
const ENV: Record<string, string> = { SUPABASE_URL: "http://db.test", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service", GEMINI_API_KEY: "g" };
const PROFILE: Record<string, unknown> = {
  id: "b1", user_id: USER, company_name: "Minta Kft.", tax_number: null, yearly_revenue: null, net_revenue: 7341000, ebitda: 905000,
  equity: null, employee_count: 3, raw_ocr_json: { document_type: "balance_sheet", document_year: 2025 },
};
const LEDGER = {
  document_type: "general_ledger", company_name: "Minta Kft.", tax_number: null, unit: "Ft", net_revenue: 7340518, operating_result: 800000, depreciation: 93210,
  ebitda: null, equity: 4315000, employee_count: 2, document_year: 2025, extraction_confidence: "high", notes: null,
};

const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

Deno.test("index.ts: a ledger of the same year fills only what the profile does not have", async () => {
  const patches: Record<string, unknown>[] = [];
  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.hostname !== "db.test") return json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(LEDGER) }] }, finishReason: "STOP" }] });
    if (url.pathname === "/auth/v1/user") return json({ id: USER, aud: "authenticated" });
    if (url.pathname.includes("/rpc/")) return json([{ allowed: true }]);
    if (url.pathname.endsWith("/financial_documents")) return method === "POST" ? json({ id: "d1" }, 201) : method === "PATCH" ? new Response(null, { status: 204 }) : new Response(null, { headers: { "Content-Range": "*/0" } });
    if (method === "PATCH") {
      patches.push(JSON.parse(String(init!.body)));
      return new Response(null, { status: 204 });
    }
    const asked = url.searchParams.get("select")!.split(",");
    return json(Object.fromEntries(Object.entries(PROFILE).filter(([k]) => asked.includes(k))));
  };

  const request = new Request("http://x/", {
    method: "POST",
    headers: { Authorization: "Bearer jwt", "Content-Type": "application/json" },
    body: JSON.stringify({ business_profile_id: "b1", file_base64: btoa("%PDF-1.7\n1 0 obj <</Type /Pages /Count 1>> endobj"), mime_type: "application/pdf", file_name: "a.pdf" }),
  });
  // One connection with one request; then the listener waits for ever.
  const answered = Promise.withResolvers<Response>();
  const events = [{ request, respondWith: async (r: Response | Promise<Response>) => answered.resolve(await r) }, null];
  let open = true;
  const listener = {
    addr: { transport: "tcp", hostname: "x", port: 1 },
    accept: () => (open ? ((open = false), Promise.resolve({ close() {} })) : new Promise(() => {})),
    close() {},
  };
  // deno-lint-ignore no-explicit-any
  const deno = Deno as any;
  const real = { fetch: globalThis.fetch, listen: deno.listen, serveHttp: deno.serveHttp, get: Deno.env.get };
  globalThis.fetch = fakeFetch as typeof fetch;
  deno.listen = () => listener;
  deno.serveHttp = () => ({ nextRequest: () => Promise.resolve(events.shift() ?? null), close() {} });
  Deno.env.get = (name) => ENV[name];
  try {
    await import("./index.ts");
    const res = await answered.promise;
    assertEquals([res.status, (await res.json()).success], [200, true]);
  } finally {
    Object.assign(deno, { listen: real.listen, serveHttp: real.serveHttp });
    Deno.env.get = real.get;
    globalThis.fetch = real.fetch;
  }
  const { updated_at: _, ...written } = patches[0];
  assertEquals([patches.length, written], [1, { equity: 4315000 }]);
});
