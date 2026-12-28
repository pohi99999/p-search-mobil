/**
 * Text generation for the Edge Functions: Claude, and nothing behind it.
 *
 * Until 2026-12-11 Gemini answered whenever Claude did not (card d8ff4f1b). Péter's decision of that day (card 63a125ae)
 * took it out: P-Search data goes to one text model. In the 24 hours before, the fallback had run once, and that was our
 * own fault (a web upload sent as a whole data URL, fixed in #348), not an outage.
 *
 * So what used to be handed over is tried once more here: 429, 5xx, a lost connection, an empty, cut-off or unparsable
 * answer. Not tried again: a timeout (the user has waited long enough), a refused request and a missing credit (the
 * second call would get the same answer). After that the caller gets an AiUnavailableError with a Hungarian text.
 *
 * Embeddings are not here: generateEmbedding stays in gemini.ts until the word search takes over.
 *
 * Not sent on purpose: temperature, an assistant prefill, thinking / budget_tokens (the owner's instruction, 3344: the
 * 5.x models answer them with a 400).
 *
 * Env: ANTHROPIC_API_KEY, ANTHROPIC_MODEL.
 */

import { parseJsonFromModel } from './gemini.ts';

const CLAUDE_BASE = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';
/** The live name comes from ANTHROPIC_MODEL; this default was checked against GET /v1/models on
 *  2026-10-12 (claude-haiku-5-5 and claude-sonnet-5-5 listed). */
export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';
/** Haiku 5.5 thinks adaptively and its thinking counts against max_tokens (measured 2026-10-12:
 *  736 of 1142 output tokens were thinking on a short task). A call site's own cap can be too small for that, so Claude
 *  gets at least this much; it is only a ceiling, output is billed as used. */
export const MIN_CLAUDE_MAX_TOKENS = 8000;
/**
 * 30 s while Gemini stood behind it. Two of these and the wait between them still fit in the 150 s a request may take.
 * That is one generation: the plan and the chat may ask for a second one, and two very slow ones would not fit.
 */
export const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_RETRY_WAIT_MS = 2_000;
/** A longer wait than this is not worth it inside a request: the user is told at once. */
export const MAX_RETRY_WAIT_MS = 15_000;

const JSON_ONLY =
  'A válaszod KIZÁRÓLAG egyetlen érvényes JSON érték legyen (objektum vagy tömb, ahogy a feladat kéri), kódblokk és más szöveg nélkül.';

export type ClaudeFailure = 'claude_no_key' | 'claude_quota' | 'claude_busy' | 'claude_credit' | 'claude_error' | 'claude_timeout' | 'claude_empty' | 'claude_truncated' | 'claude_bad_json';

/** One failed call, for the log and the retry. It never leaves this file. */
class ClaudeCallError extends Error {
  readonly status: number;
  readonly code: ClaudeFailure;
  readonly waitMs: number;
  constructor(status: number, code: ClaudeFailure, waitMs = DEFAULT_RETRY_WAIT_MS) {
    super(code);
    this.status = status;
    this.code = code;
    this.waitMs = waitMs;
  }
}

/** The codes the installed apps know (useHomeData, ActionPlanCard): the names stay, whoever the provider is. */
export type AiErrorCode = 'gemini_busy' | 'gemini_truncated' | 'gemini_bad_output';

const LATER = 'Az AI-szolgáltatás most nem elérhető, a hiba nálunk van. Próbáld újra később.';
const BUSY = 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.';
const UNUSABLE = 'Az AI most nem adott használható választ. Próbáld újra.';
const AI_ERRORS: Record<ClaudeFailure, { code: AiErrorCode; text: string }> = {
  claude_no_key: { code: 'gemini_busy', text: LATER },
  claude_credit: { code: 'gemini_busy', text: LATER },
  claude_error: { code: 'gemini_busy', text: LATER },
  claude_quota: { code: 'gemini_busy', text: BUSY },
  claude_busy: { code: 'gemini_busy', text: BUSY },
  claude_timeout: { code: 'gemini_busy', text: 'Az AI most nem válaszolt időben. Próbáld újra egy perc múlva.' },
  claude_truncated: { code: 'gemini_truncated', text: 'Az AI válasza félbeszakadt. Próbáld újra.' },
  claude_empty: { code: 'gemini_bad_output', text: UNUSABLE },
  claude_bad_json: { code: 'gemini_bad_output', text: UNUSABLE },
};

/** What a call site gets when there is no answer: `message` may be shown to the user as it is. */
export class AiUnavailableError extends Error {
  readonly code: AiErrorCode;
  readonly reason: ClaudeFailure;
  /** Claude's own HTTP status (0 = none arrived); the upload's readFailure needs it, the user never sees it. */
  readonly status: number;
  constructor(reason: ClaudeFailure, status = 0) {
    super(AI_ERRORS[reason].text);
    this.name = 'AiUnavailableError';
    this.code = AI_ERRORS[reason].code;
    this.reason = reason;
    this.status = status;
  }
}

/** The HTTP answer: always 503, the status with which every app version shows the text we send. */
export function aiUnavailableResponse(err: AiUnavailableError, headers: Record<string, string>, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ code: err.code, error: err.message, ...extra }), {
    status: 503,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

export interface GenerateOptions {
  responseMimeType?: string;
  maxOutputTokens?: number;
  systemInstruction?: string;
}

export interface LlmDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  /** Env lookup; the default never throws (the _shared tests run without --allow-env). */
  env?: (name: string) => string | undefined;
  log?: (line: string) => void;
}

const safeEnv = (name: string): string | undefined => {
  try {
    return Deno.env.get(name);
  } catch {
    return undefined;
  }
};

export const llmDeps: LlmDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * The money has run out, in any of its forms: no credit left, or the monthly limit we set ourselves (both a 400, like a
 * file Claude cannot read), a billing problem (402), the monthly cap of our usage tier (a 429, like a busy minute).
 * Waiting does not help with any of them, and the user's file is not to blame (Ellenőr 11868).
 */
const OUT_OF_MONEY = /credit balance|API usage limits|enforced_spend_limit_reached/i;

/** HTTP status + body -> why Claude did not answer. */
export function classifyFailure(status: number, body: string): ClaudeFailure {
  if (status === 402 || (status < 500 && OUT_OF_MONEY.test(body))) return 'claude_credit';
  if (status === 429) return 'claude_quota';
  if (status >= 500) return 'claude_busy';
  return 'claude_error';
}

export type Turn = { role: 'user' | 'assistant'; text: string };
export type Attachment = { mimeType: string; base64: string };

/** A PDF goes as a document, anything else as an image (the upload lets through PDF, JPG, PNG and WEBP: file-check.ts). */
function attachmentBlock(a: Attachment) {
  const source = { type: 'base64', media_type: a.mimeType, data: a.base64 };
  return a.mimeType === 'application/pdf' ? { type: 'document', source } : { type: 'image', source };
}

/** The server's own Retry-After in ms, else our default. */
function retryWaitMs(res: Response): number {
  const h = res.headers.get('retry-after')?.trim() ?? '';
  return /^\d+(\.\d+)?$/.test(h) ? Math.ceil(Number(h) * 1000) : DEFAULT_RETRY_WAIT_MS;
}

type ClaudeRequest = { system?: string; turns: Turn[]; attachment?: Attachment; maxTokens?: number };

/** Cuts any long base64 run: a provider may quote the refused file in its 400 (seen on 2026-12-10). */
export const withoutFileData = (text: string): string => text.replace(/[A-Za-z0-9+/=_-]{48,}/g, '[...]');

const connectionFailure = (err: unknown) =>
  new ClaudeCallError(0, err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'claude_timeout' : 'claude_busy');

/**
 * What one answer brought: its text, the cap it was asked with, and the output tokens Claude counted for it (thinking
 * included), or null when the answer did not say. The count goes to the log only: card 123a687a, nothing told how
 * close a plan comes to its cap.
 */
type ClaudeAnswer = { text: string; cap: number; outputTokens: number | null };

/** One Messages call. Throws ClaudeCallError on every failure; no retry here. */
async function claudeCall(req: ClaudeRequest, key: string, model: string, deps: LlmDeps, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ClaudeAnswer> {
  const cap = Math.max(req.maxTokens ?? 0, MIN_CLAUDE_MAX_TOKENS);
  const messages = req.turns.map((t, i) => {
    const last = i === req.turns.length - 1;
    if (last && req.attachment && t.role === 'user') {
      return { role: 'user', content: [attachmentBlock(req.attachment), { type: 'text', text: t.text }] };
    }
    return { role: t.role, content: t.text };
  });
  let res: Response;
  try {
    res = await deps.fetch(`${CLAUDE_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION },
      body: JSON.stringify({
        model,
        max_tokens: cap,
        ...(req.system ? { system: req.system } : {}),
        messages,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw connectionFailure(err);
  }
  if (!res.ok) {
    const body = await res.text();
    // the body goes to the function log only; it can echo request metadata, but never a piece of the sent file
    console.error(`Claude ${model} hiba (${res.status}):`, withoutFileData(body.slice(0, 500)));
    throw new ClaudeCallError(res.status, classifyFailure(res.status, body), retryWaitMs(res));
  }
  // The time limit covers the body too, and a connection can break in the middle of it.
  const json = await res.json().catch((err) => {
    throw connectionFailure(err);
  });
  const text = (Array.isArray(json?.content) ? json.content : [])
    .filter((b: { type?: string }) => b?.type === 'text')
    .map((b: { text?: string }) => b.text ?? '')
    .join('');
  if (json?.stop_reason === 'max_tokens') throw new ClaudeCallError(200, 'claude_truncated');
  if (!text.trim()) throw new ClaudeCallError(200, 'claude_empty');
  const counted: unknown = json?.usage?.output_tokens;
  return { text, cap, outputTokens: typeof counted === 'number' && Number.isSafeInteger(counted) && counted >= 0 ? counted : null };
}

const RETRIED: readonly ClaudeFailure[] = ['claude_quota', 'claude_busy', 'claude_empty', 'claude_truncated', 'claude_bad_json'];

/** Claude's answer through `parse` (which may throw on an unusable one), with one more try where it can help. */
async function ask<T>(label: string, req: ClaudeRequest, deps: LlmDeps, parse: (text: string) => T): Promise<T> {
  const log = deps.log ?? ((l: string) => console.log(l));
  const env = deps.env ?? safeEnv;
  const key = env('ANTHROPIC_API_KEY');
  if (!key) {
    log(`llm ${label} failed reason=claude_no_key`);
    throw new AiUnavailableError('claude_no_key');
  }
  const model = env('ANTHROPIC_MODEL') || DEFAULT_CLAUDE_MODEL;
  for (let attempt = 1; ; attempt++) {
    try {
      const { text, cap, outputTokens } = await claudeCall(req, key, model, deps);
      let out: T;
      try {
        out = parse(text);
      } catch {
        throw new ClaudeCallError(200, 'claude_bad_json', 0);
      }
      log(`llm ${label} provider=claude model=${model} ok${attempt > 1 ? ' second try' : ''}${outputTokens === null ? '' : ` out=${outputTokens}/${cap}`}`);
      return out;
    } catch (err) {
      const e = err instanceof ClaudeCallError ? err : new ClaudeCallError(0, 'claude_error');
      const again = attempt === 1 && RETRIED.includes(e.code) && e.waitMs <= MAX_RETRY_WAIT_MS;
      log(`llm ${label} ${again ? 'retry' : 'failed'} reason=${e.code} ${e.status}`);
      if (!again) throw new AiUnavailableError(e.code, e.status);
      await deps.sleep(e.waitMs);
    }
  }
}

const isJson = (o: GenerateOptions) => o.responseMimeType === 'application/json';
const systemFor = (o: GenerateOptions) =>
  [o.systemInstruction, isJson(o) ? JSON_ONLY : null].filter(Boolean).join('\n\n') || undefined;

/** Plain text, or JSON text when the options ask for it (then it is checked to parse). */
export function generateText(prompt: string, options: GenerateOptions = {}, deps: LlmDeps = llmDeps): Promise<string> {
  return ask(
    'text',
    { system: systemFor(options), turns: [{ role: 'user', text: prompt }], maxTokens: options.maxOutputTokens },
    deps,
    (text) => (isJson(options) ? JSON.stringify(parseJsonFromModel(text)) : text),
  );
}

/** A parsed JSON answer. */
export function generateJson<T>(prompt: string, options: GenerateOptions = {}, deps: LlmDeps = llmDeps): Promise<T> {
  const opts = { responseMimeType: 'application/json', ...options };
  return ask<T>('json', { system: systemFor(opts), turns: [{ role: 'user', text: prompt }], maxTokens: opts.maxOutputTokens }, deps, (text) =>
    parseJsonFromModel<T>(text),
  );
}

/** The Messages API wants the conversation to open with the user and the roles to alternate; the
 *  stored chat history guarantees neither (a welcome bubble first, two user lines in a row). */
export function normalizeTurns(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  for (const t of turns) {
    if (!t.text.trim()) continue;
    if (out.length === 0 && t.role !== 'user') continue;
    const prev = out[out.length - 1];
    if (prev && prev.role === t.role) prev.text = `${prev.text}\n\n${t.text}`;
    else out.push({ ...t });
  }
  return out;
}

/** The chat: a multi-turn JSON answer, as JSON text without a code fence. */
export function chatJson(system: string, turns: Turn[], deps: LlmDeps = llmDeps): Promise<string> {
  return ask('chat', { system: `${system}\n\n${JSON_ONLY}`, turns: normalizeTurns(turns) }, deps, (text) => JSON.stringify(parseJsonFromModel(text)));
}

/** The uploaded statement: one file + an extraction prompt, a JSON answer as text. */
export function extractJson(prompt: string, file: Attachment, deps: LlmDeps = llmDeps): Promise<string> {
  return ask('ocr', { system: JSON_ONLY, turns: [{ role: 'user', text: prompt }], attachment: file }, deps, (text) =>
    JSON.stringify(parseJsonFromModel(text)),
  );
}
