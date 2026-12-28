// Péter's decision of 2026-12-11 (card 63a125ae): Claude answers, and nothing stands behind it. What can pass by itself is
// tried once more, everything else becomes an AiUnavailableError with a Hungarian text; no other host is ever called.
// Runs under the CI's `deno test --allow-read supabase/functions/_shared/`: no env permission, so the env is injected.
import { assert, assertEquals, assertMatch, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { AiUnavailableError, aiUnavailableResponse, chatJson, classifyFailure, extractJson, generateJson, generateText, type LlmDeps, MAX_RETRY_WAIT_MS, normalizeTurns } from './llm.ts';

const ok = (text: string, stop = 'end_turn') => () => new Response(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: stop }));
const fails = (status: number, body = '', headers = {}) => () => new Response(body, { status, headers });
const breaks = (name: string) => () => { throw Object.assign(new Error('x'), { name }); };

/** The answers in order; one more call than answers is an error of the test itself. */
function setup(answers: (() => Response)[], env: Record<string, string> = { ANTHROPIC_API_KEY: 'k' }) {
  const seen: Record<string, unknown>[] = [];
  const hosts = new Set<string>();
  const waits: number[] = [];
  const lines: string[] = [];
  const left = [...answers];
  const deps: LlmDeps = {
    fetch: ((url: string | URL | Request, init?: RequestInit) => {
      hosts.add(new URL(String(url)).hostname);
      seen.push(JSON.parse(String(init?.body)));
      const next = left.shift();
      if (!next) throw new Deno.errors.NotSupported('one call too many');
      return Promise.resolve().then(next);
    }) as typeof fetch,
    sleep: (ms) => { waits.push(ms); return Promise.resolve(); },
    env: (n) => env[n],
    log: (l) => lines.push(l),
  };
  return { seen, hosts, waits, lines, deps };
}

const quiet = async <T>(fn: () => Promise<T>): Promise<T> => {
  const e = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = e;
  }
};
const failure = (fn: () => Promise<unknown>) => quiet(() => assertRejects(fn, AiUnavailableError)) as Promise<AiUnavailableError>;

Deno.test('a good answer: one call, to Claude, with the default model', async () => {
  const s = setup([ok('válasz')]);
  assertEquals(await generateText('p', {}, s.deps), 'válasz');
  assertEquals([s.seen.length, [...s.hosts], s.waits], [1, ['api.anthropic.com'], []]);
  assertEquals(s.seen[0].model, 'claude-haiku-5-5');
  assertMatch(s.lines[0], /^llm text provider=claude model=claude-haiku-5-5 ok$/);
});

// Card 123a687a: nothing told how close an answer came to its cap. The success line now carries what Claude counted.
const used = (text: string, usage: unknown, stop = 'end_turn') => () => new Response(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: stop, usage }));

Deno.test('the success line says how many output tokens the answer took, next to its cap', async () => {
  const s = setup([used('válasz', { input_tokens: 900, output_tokens: 1234 })]);
  assertEquals(await generateText('p', {}, s.deps), 'válasz');
  assertEquals(s.lines, ['llm text provider=claude model=claude-haiku-5-5 ok out=1234/8000']);

  const big = setup([used('{"a":1}', { output_tokens: 15000 })]);
  await generateJson('p', { maxOutputTokens: 20000 }, big.deps);
  assertEquals(big.lines, ['llm json provider=claude model=claude-haiku-5-5 ok out=15000/20000']);

  const zero = setup([used('x', { output_tokens: 0 })]);
  await generateText('p', {}, zero.deps);
  assertEquals(zero.lines, ['llm text provider=claude model=claude-haiku-5-5 ok out=0/8000']);
});

Deno.test('the count is of the try that answered, after the note of the second try', async () => {
  const s = setup([used('fél', { output_tokens: 8000 }, 'max_tokens'), used('egész', { output_tokens: 4321 })]);
  assertEquals(await quiet(() => generateText('p', {}, s.deps)), 'egész');
  assertEquals(s.lines, ['llm text retry reason=claude_truncated 200', 'llm text provider=claude model=claude-haiku-5-5 ok second try out=4321/8000']);
});

Deno.test('a count that is missing or is not a whole number is not written, and the answer is not held back for it', async () => {
  for (const usage of [undefined, null, {}, { output_tokens: '1234' }, { output_tokens: 12.5 }, { output_tokens: -1 }, { output_tokens: null }, 'x', { output_tokens: 1e21 }]) {
    const s = setup([used('válasz', usage)]);
    assertEquals(await generateText('p', {}, s.deps), 'válasz', JSON.stringify(usage));
    assertEquals(s.lines, ['llm text provider=claude model=claude-haiku-5-5 ok'], JSON.stringify(usage));
  }
});

Deno.test('the line carries numbers only: nothing of the prompt or of the answer', async () => {
  const s = setup([used('TITKOS-VALASZ', { output_tokens: 7, input_tokens: 5 })]);
  await generateText('TITKOS-KERDES', { systemInstruction: 'TITKOS-RENDSZER' }, s.deps);
  assertEquals(s.lines.length, 1);
  assert(!/TITKOS/.test(s.lines[0]), s.lines[0]);
  assertMatch(s.lines[0], /^llm text provider=claude model=[a-z0-9.-]+ ok out=7\/8000$/);
});

Deno.test('the request carries no temperature, thinking or prefill; the model comes from the env; the cap leaves room to think', async () => {
  const s = setup([ok('x'), ok('x')], { ANTHROPIC_API_KEY: 'k', ANTHROPIC_MODEL: 'm' });
  await generateText('p', { systemInstruction: 'rendszer', maxOutputTokens: 1000 }, s.deps);
  assertEquals(s.seen[0], { model: 'm', max_tokens: 8000, system: 'rendszer', messages: [{ role: 'user', content: 'p' }] });
  await generateText('p', { maxOutputTokens: 9000 }, s.deps);
  assertEquals(s.seen[1].max_tokens, 9000);
});

for (const [name, first, wait, reason] of [
  ['429', fails(429), 2000, 'claude_quota 429'],
  ['429 with its own wait', fails(429, '', { 'retry-after': '7' }), 7000, 'claude_quota 429'],
  ['529 overloaded', fails(529), 2000, 'claude_busy 529'],
  ['500', fails(500), 2000, 'claude_busy 500'],
  ['a lost connection', breaks('TypeError'), 2000, 'claude_busy 0'],
  ['an answer that breaks off on the way', () => new Response('{"content":[{"ty'), 2000, 'claude_busy 0'],
  ['an empty answer', ok('  '), 2000, 'claude_empty 200'],
  ['an answer cut off at the cap', ok('fél', 'max_tokens'), 2000, 'claude_truncated 200'],
] as const) {
  Deno.test(`tried once more: ${name}`, async () => {
    const s = setup([first, ok('másodszorra')]);
    assertEquals(await quiet(() => generateText('p', {}, s.deps)), 'másodszorra');
    assertEquals([s.seen.length, s.waits], [2, [wait]]);
    assertEquals(s.seen[1], s.seen[0], 'the same request again');
    assertEquals(s.lines, [`llm text retry reason=${reason}`, 'llm text provider=claude model=claude-haiku-5-5 ok second try']);
  });
}

Deno.test('it fails twice: no third call, and a Hungarian text by the cause, under a code the installed apps know', async () => {
  const BUSY = 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.';
  for (const [answer, code, text] of [
    [fails(429), 'gemini_busy', BUSY],
    [fails(529), 'gemini_busy', BUSY],
    [ok('fél', 'max_tokens'), 'gemini_truncated', 'Az AI válasza félbeszakadt. Próbáld újra.'],
    [ok(' '), 'gemini_bad_output', 'Az AI most nem adott használható választ. Próbáld újra.'],
  ] as const) {
    const s = setup([answer, answer]);
    const err = await failure(() => generateText('p', {}, s.deps));
    assertEquals([s.seen.length, err.code, err.message], [2, code, text]);
  }
});

// Claude's documented answers when a monthly limit is reached: the one we set ourselves, and the usage tier's own.
const LIMIT = '{"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."}}';
const TIER_CAP = `{"type":"error","error":{"type":"rate_limit_error","message":"${'x'.repeat(600)}","details":{"error_code":"enforced_spend_limit_reached"}}}`;

Deno.test('asking again would not help: one call only', async () => {
  for (const [answer, reason, text] of [
    [breaks('TimeoutError'), 'claude_timeout', /nem válaszolt időben/],
    [fails(400, '{"error":{"message":"Your credit balance is too low"}}'), 'claude_credit', /most nem elérhető, a hiba nálunk van/],
    [fails(400, LIMIT), 'claude_credit', /most nem elérhető, a hiba nálunk van/],
    [fails(429, TIER_CAP), 'claude_credit', /most nem elérhető, a hiba nálunk van/],
    [fails(400, 'bad request'), 'claude_error', /most nem elérhető/],
    [fails(401), 'claude_error', /most nem elérhető/],
    [fails(429, '', { 'retry-after': String(MAX_RETRY_WAIT_MS / 1000 + 1) }), 'claude_quota', /túlterhelt/],
  ] as const) {
    const s = setup([answer]);
    const err = await failure(() => generateText('p', {}, s.deps));
    assertEquals([s.seen.length, s.waits, err.reason], [1, [], reason]);
    assertMatch(err.message, text);
    assertMatch(s.lines[0], new RegExp(`^llm text failed reason=${reason} `));
  }
});

Deno.test('no key (also when the env may not be read at all): an error at once, no call', async () => {
  const s = setup([], {});
  assertEquals((await failure(() => generateText('p', {}, s.deps))).reason, 'claude_no_key');
  const { env: _, ...noEnv } = s.deps;
  assertEquals((await failure(() => generateText('p', {}, noEnv))).reason, 'claude_no_key');
  assertEquals(s.seen.length, 0);
});

Deno.test('the old switch to Gemini does nothing any more', async () => {
  const s = setup([ok('x')], { ANTHROPIC_API_KEY: 'k', LLM_PROVIDER: 'gemini' });
  assertEquals(await generateText('p', {}, s.deps), 'x');
  assertEquals([...s.hosts], ['api.anthropic.com']);
});

Deno.test('JSON answers: a code fence is tolerated, a broken one is asked for once more, then it is an error', async () => {
  const s = setup([ok('```json\n{"a":1}\n```'), ok('[{"grant_id":"a"}]')]);
  assertEquals(await generateJson<{ a: number }>('p', {}, s.deps), { a: 1 });
  assertMatch(String(s.seen[0].system), /KIZÁRÓLAG egyetlen érvényes JSON/);
  assertEquals(JSON.parse(await generateText('p', { responseMimeType: 'application/json' }, s.deps)), [{ grant_id: 'a' }]);
  const second = setup([ok('bocs, nem tudom'), ok('{"a":2}')]);
  assertEquals(await generateJson<{ a: number }>('p', {}, second.deps), { a: 2 });
  const never = setup([ok('nem json'), ok('{"a":')]);
  const err = await failure(() => generateText('p', { responseMimeType: 'application/json' }, never.deps));
  assertEquals([err.reason, err.code, never.seen.length], ['claude_bad_json', 'gemini_bad_output', 2]);
});

Deno.test('the chat: the history is put in order, the answer is clean JSON text', async () => {
  const s = setup([ok('```json\n{"reply":"szia"}\n```')]);
  const turns = [{ role: 'assistant' as const, text: 'Üdv!' }, { role: 'user' as const, text: 'a' }, { role: 'user' as const, text: 'b' }];
  assertEquals(await chatJson('rendszer', turns, s.deps), '{"reply":"szia"}');
  assertEquals(s.seen[0].messages, [{ role: 'user', content: 'a\n\nb' }]);
});

Deno.test('normalizeTurns: opens with the user, merges same-role runs, drops empty lines', () => {
  assertEquals(normalizeTurns([
    { role: 'assistant', text: 'welcome' },
    { role: 'user', text: 'x' },
    { role: 'assistant', text: ' ' },
    { role: 'assistant', text: 'y' },
    { role: 'assistant', text: 'z' },
    { role: 'user', text: 'w' },
  ]), [{ role: 'user', text: 'x' }, { role: 'assistant', text: 'y\n\nz' }, { role: 'user', text: 'w' }]);
});

Deno.test('the upload: a PDF goes as a document, an image as an image, before the question', async () => {
  for (const [mimeType, type] of [['application/pdf', 'document'], ['image/jpeg', 'image'], ['image/png', 'image'], ['image/webp', 'image']]) {
    const s = setup([ok('{"net_revenue":1}')]);
    assertEquals(await extractJson('kinyerés', { mimeType, base64: 'QUJD' }, s.deps), '{"net_revenue":1}');
    const [message] = s.seen[0].messages as { content: unknown[] }[];
    assertEquals(message.content, [{ type, source: { type: 'base64', media_type: mimeType, data: 'QUJD' } }, { type: 'text', text: 'kinyerés' }]);
  }
});

Deno.test('classifyFailure: a missing credit is told apart from a refused request', () => {
  assertEquals([429, 500, 503, 529, 401].map((c) => classifyFailure(c, '')), ['claude_quota', 'claude_busy', 'claude_busy', 'claude_busy', 'claude_error']);
  assertEquals(classifyFailure(400, 'Your credit balance is too low to access the Anthropic API.'), 'claude_credit');
  for (const [status, body] of [[400, LIMIT], [400, LIMIT.replace('API usage', 'workspace API usage')], [429, TIER_CAP], [402, '']] as const) {
    assertEquals(classifyFailure(status, body), 'claude_credit', `${status} ${body.slice(0, 120)}`);
  }
  assertEquals(classifyFailure(400, 'temperature: unsupported'), 'claude_error');
  assertEquals(classifyFailure(429, '{"error":{"type":"rate_limit_error","message":"This request would exceed your rate limit"}}'), 'claude_quota');
  assertEquals(classifyFailure(529, 'API usage limits'), 'claude_busy');
});

Deno.test('an error that quotes the sent file is logged without it, and the caller gets its status, not its text', async () => {
  const file = btoa('%PDF-1.7 ' + 'titkos adat '.repeat(20));
  const s = setup([fails(400, `{"message":"Invalid base64 data: ${file}"}`)]);
  const lines: string[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => { lines.push(a.join(' ')); };
  let err: AiUnavailableError;
  try {
    err = await assertRejects(() => extractJson('p', { mimeType: 'application/pdf', base64: file }, s.deps), AiUnavailableError) as AiUnavailableError;
  } finally {
    console.error = original;
  }
  assertEquals([err.reason, err.status], ['claude_error', 400]);
  const all = [...lines, ...s.lines, err.message].join('\n');
  assert(all.includes('Invalid base64 data: [...]') && !all.includes(file.slice(0, 48)), all);
});

Deno.test('the HTTP answer: 503 with our code and text, whatever Claude said, and the extra fields', async () => {
  const res = aiUnavailableResponse(new AiUnavailableError('claude_credit', 400), { 'Access-Control-Allow-Origin': 'https://app' }, { search_refunded: true });
  assertEquals([res.status, res.headers.get('Content-Type'), res.headers.get('Access-Control-Allow-Origin')], [503, 'application/json', 'https://app']);
  assertEquals(await res.json(), { code: 'gemini_busy', error: 'Az AI-szolgáltatás most nem elérhető, a hiba nálunk van. Próbáld újra később.', search_refunded: true });
});
