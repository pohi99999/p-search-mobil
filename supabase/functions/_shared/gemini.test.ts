import { assertEquals, assertRejects, assert } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  generateEmbedding,
  GeminiUnavailableError,
  retryWaitMs,
  quotaIdOf,
  GEMINI_USER_MESSAGES,
  EMBEDDING_DIMENSIONS,
  type GeminiDeps,
} from "./gemini.ts";

// What Google actually answers on an exhausted free tier (shape measured 2026-09-25).
const RAW_429 = JSON.stringify({
  error: {
    code: 429,
    message: "[GoogleGenerativeAI Error]: You exceeded your current quota. GenerateRequestsPerDayPerProjectPerModel-FreeTier",
    status: "RESOURCE_EXHAUSTED",
    details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "3s" }],
  },
});
const RAW_429_DAILY = RAW_429.replace('"3s"', '"3600s"');
const RAW_503 = JSON.stringify({ error: { code: 503, message: "The model is overloaded. Please try again later.", status: "UNAVAILABLE" } });
const OK_VECTOR = JSON.stringify({ embedding: { values: Array(EMBEDDING_DIMENSIONS).fill(0.1) } });

function scripted(responses: Array<[number, string, Record<string, string>?]>) {
  const calls: string[] = [];
  const waits: number[] = [];
  const deps: GeminiDeps = {
    fetch: (async (url: string) => {
      calls.push(String(url));
      const next = responses.shift();
      if (!next) throw new Error("no more scripted responses");
      return new Response(next[1], { status: next[0], headers: next[2] ?? {} });
    }) as unknown as typeof fetch,
    sleep: async (ms: number) => { waits.push(ms); },
  };
  return { deps, calls, waits };
}

Deno.test("429 then 200: one retry after Google's retryDelay, then success", async () => {
  const s = scripted([[429, RAW_429], [200, OK_VECTOR]]);
  assertEquals((await generateEmbedding("t", "key", s.deps)).length, EMBEDDING_DIMENSIONS);
  assertEquals(s.calls.length, 2);
  assertEquals(s.waits, [3000]);
});

Deno.test("429 twice: typed gemini_quota error with the Hungarian text, no third call", async () => {
  const s = scripted([[429, RAW_429], [429, RAW_429]]);
  const err = await assertRejects(() => generateEmbedding("t", "key", s.deps), GeminiUnavailableError);
  assertEquals(err.code, "gemini_quota");
  assertEquals(err.status, 429);
  assertEquals(err.message, GEMINI_USER_MESSAGES.gemini_quota);
  assert(!err.message.includes("GoogleGenerativeAI"), "the raw Google text must not reach the user");
  assertEquals(s.calls.length, 2);
});

Deno.test("503 twice: typed gemini_busy error", async () => {
  const s = scripted([[503, RAW_503], [503, RAW_503]]);
  const err = await assertRejects(() => generateEmbedding("t", "key", s.deps), GeminiUnavailableError);
  assertEquals(err.code, "gemini_busy");
  assertEquals(err.status, 503);
  assertEquals(s.waits, [2000]); // no retryDelay in the body: the default wait
});

Deno.test("exhausted daily quota (retryDelay 3600s): no pointless retry inside the request", async () => {
  const s = scripted([[429, RAW_429_DAILY]]);
  const err = await assertRejects(() => generateEmbedding("t", "key", s.deps), GeminiUnavailableError);
  assertEquals(err.code, "gemini_quota");
  assertEquals(s.calls.length, 1);
  assertEquals(s.waits, []);
});

Deno.test("a healthy call is untouched: one request, no wait", async () => {
  const s = scripted([[200, OK_VECTOR]]);
  assertEquals((await generateEmbedding("t", "key", s.deps)).length, EMBEDDING_DIMENSIONS);
  assertEquals(s.calls.length, 1);
  assertEquals(s.waits, []);
});

Deno.test("other errors (500) are not retried and not typed as quota/busy", async () => {
  const s = scripted([[500, "boom"]]);
  const err = await assertRejects(() => generateEmbedding("t", "key", s.deps), Error);
  assert(!(err instanceof GeminiUnavailableError));
  assertEquals(s.calls.length, 1);
});

Deno.test("retryWaitMs: RetryInfo, Retry-After header, default, and too long", () => {
  assertEquals(retryWaitMs(new Response(""), RAW_429), 3000);
  assertEquals(retryWaitMs(new Response("", { headers: { "retry-after": "5" } }), "{}"), 5000);
  assertEquals(retryWaitMs(new Response(""), "{}"), 2000);
  assertEquals(retryWaitMs(new Response(""), RAW_429_DAILY), null);
});

// Brunella 4908: the 2026-10-25 embedding 429 named a per-minute quota; the error carries it.
const RAW_429_PER_MINUTE = JSON.stringify({
  error: {
    code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota.",
    details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/embed_content_free_tier_requests", quotaId: "EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier", quotaValue: "100" }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "0.2s" },
    ],
  },
});

Deno.test("a 429 that names its quota: the error carries the quotaId; without one it is null", async () => {
  const s = scripted([[429, RAW_429_PER_MINUTE], [429, RAW_429_PER_MINUTE]]);
  const err = await assertRejects(() => generateEmbedding("t", "key", s.deps), GeminiUnavailableError);
  assertEquals(err.quotaId, "EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier");
  assertEquals(quotaIdOf(RAW_429), null);
  assertEquals(new GeminiUnavailableError(503).quotaId, null);
});
