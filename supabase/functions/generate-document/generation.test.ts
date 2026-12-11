import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { AiUnavailableError, type LlmDeps } from "../_shared/llm.ts";
import { documentErrorResponse, generateSections } from "./generation.ts";

function scripted(...answers: [text: string, stop?: string][]) {
  const bodies: Record<string, unknown>[] = [];
  const deps: LlmDeps = {
    fetch: ((_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      const [text, stop = "end_turn"] = answers.shift()!;
      return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: stop })));
    }) as unknown as typeof fetch,
    sleep: () => Promise.resolve(),
    env: (n) => (n === "ANTHROPIC_API_KEY" ? "k" : undefined),
    log: () => {},
  };
  return { deps, bodies };
}
const FULL = { executive_summary: "Vezetői összefoglaló.", market_analysis: "Piacelemzés.", financial_plan: "Pénzügyi terv." };

// 2026-10-07 (card 6c7049fa #12): the JSON was cut off at character 124 and a bare JSON.parse gave a raw 500.
Deno.test("the three sections come back, also when the first answer is cut off", async () => {
  const s = scripted(['{"executive_summary": "A cég cél', "max_tokens"], [JSON.stringify(FULL)]);
  assertEquals(await generateSections("kérés", "rendszer", s.deps), FULL);
  assertEquals(s.bodies.length, 2);
  assertEquals(String(s.bodies[0].system).startsWith("rendszer\n\n"), true);
});

Deno.test("no answer from the model: 503, the code the app looks for (gemini_) and the Hungarian text", async () => {
  const res = documentErrorResponse(new AiUnavailableError("claude_truncated", 200), {});
  assertEquals([res.status, await res.json()], [503, { code: "gemini_truncated", error: "Az AI válasza félbeszakadt. Próbáld újra." }]);
});

Deno.test("any other error stays the generic 500 (no internal detail to the client)", async () => {
  const res = documentErrorResponse(new SyntaxError("Unterminated string in JSON at position 124"), {});
  assertEquals(res.status, 500);
  assertEquals((await res.json()).error, "Nem sikerült legenerálni a dokumentumot.");
});
