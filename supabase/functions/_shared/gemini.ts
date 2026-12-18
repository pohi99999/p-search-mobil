/**
 * The embedding call (Gemini), all that is left of Gemini here: text comes from Claude (llm.ts).
 *
 * It calls the v1beta REST endpoint directly, not `@google/generative-ai`: the SDK's `embedContent` typings have no
 * `outputDimensionality`. `grant_chunks.embedding` is `vector(768)`, an embedding of any other length makes Postgres
 * refuse the insert, so the length is asked for and checked.
 */

export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSIONS = 768;

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export class EmbeddingError extends Error {}

// 429 (daily free-tier quota, 20 requests/day/model) and 503 ("high demand") are the two Gemini
// answers a user meets in practice (measured 2026-09-25). They get ONE retry, then a typed error
// the edge functions turn into a Hungarian message; the raw Google text never reaches the client.
export type GeminiUnavailableCode = 'gemini_quota' | 'gemini_busy';

export const GEMINI_USER_MESSAGES: Record<GeminiUnavailableCode, string> = {
  gemini_quota: 'A napi AI-keret elfogyott, holnap 09:00 után próbáld újra.',
  gemini_busy: 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.',
};

export class GeminiUnavailableError extends Error {
  readonly code: GeminiUnavailableCode;
  readonly status: 429 | 503;
  /**
   * Google's quotaId from the 429 body, when it names one (e.g. "EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier").
   * It tells a per-minute limit from a daily one; our user text says "napi" for every lasting 429 (Brunella 4908).
   */
  readonly quotaId: string | null;
  constructor(status: 429 | 503, quotaId: string | null = null) {
    const code: GeminiUnavailableCode = status === 429 ? 'gemini_quota' : 'gemini_busy';
    super(GEMINI_USER_MESSAGES[code]);
    this.code = code;
    this.status = status;
    this.quotaId = quotaId;
  }
}

/** The first quotaId in a Google error body (QuotaFailure violations), or null. */
export function quotaIdOf(bodyText: string): string | null {
  const m = bodyText.match(/"quotaId"\s*:\s*"([^"]+)"/);
  return m ? m[1] : null;
}

export interface GeminiDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
}

const defaultDeps: GeminiDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** The longest wait an edge function spends on the single retry. */
export const MAX_RETRY_WAIT_MS = 30_000;
const DEFAULT_RETRY_WAIT_MS = 2_000;

/**
 * How long to wait before the one retry, from Google's RetryInfo ("retryDelay": "12s") or the
 * Retry-After header; null when the wait would exceed MAX_RETRY_WAIT_MS (an exhausted daily
 * quota), because then a retry inside the request cannot succeed.
 */
export function retryWaitMs(res: Response, bodyText: string): number | null {
  let seconds: number | null = null;
  const m = bodyText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (m) seconds = Number(m[1]);
  else {
    const h = res.headers.get('retry-after');
    if (h && /^\d+(\.\d+)?$/.test(h.trim())) seconds = Number(h.trim());
  }
  const ms = seconds === null ? DEFAULT_RETRY_WAIT_MS : Math.ceil(seconds * 1000);
  return ms > MAX_RETRY_WAIT_MS ? null : ms;
}

/**
 * fetch with ONE retry on 429/503. Returns the response when it is ok or a different error; throws
 * GeminiUnavailableError when 429/503 persists (or the retry wait would be too long).
 */
async function fetchWithGeminiRetry(url: string, init: RequestInit, deps: GeminiDeps, label: string): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await deps.fetch(url, init);
    if (res.status !== 429 && res.status !== 503) return res;
    const detail = await res.text();
    console.error(`Gemini ${label} hiba (${res.status}, próbálkozás ${attempt + 1}/2):`, detail);
    const wait = retryWaitMs(res, detail);
    if (attempt === 1 || wait === null) throw new GeminiUnavailableError(res.status as 429 | 503, quotaIdOf(detail));
    await deps.sleep(wait);
  }
  throw new Error('unreachable');
}

/**
 * Generates a 768-dimensional embedding for `text`.
 *
 * @throws {EmbeddingError} if the API call fails or returns a vector whose
 * arity does not match the `vector(768)` column, which would otherwise
 * surface much later as an opaque Postgres insert failure.
 */
export async function generateEmbedding(text: string, apiKey: string, deps: GeminiDeps = defaultDeps): Promise<number[]> {
  const res = await fetchWithGeminiRetry(
    `${GEMINI_BASE}/models/${EMBEDDING_MODEL}:embedContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: `models/${EMBEDDING_MODEL}`,
        content: { parts: [{ text }] },
        outputDimensionality: EMBEDDING_DIMENSIONS,
      }),
    },
    deps,
    'embedding',
  );

  if (!res.ok) {
    // Body is read for the server log only; callers must not forward it to
    // end users because it can echo request metadata.
    const detail = await res.text();
    console.error(`Gemini embedding hiba (${res.status}):`, detail);
    throw new EmbeddingError(`Embedding generálás sikertelen (${res.status})`);
  }

  const json = await res.json();
  const values = json?.embedding?.values;

  if (!Array.isArray(values)) {
    throw new EmbeddingError('A Gemini embedding válasz nem tartalmazott vektort.');
  }
  if (values.length !== EMBEDDING_DIMENSIONS) {
    throw new EmbeddingError(
      `Váratlan embedding dimenzió: ${values.length} (elvárt: ${EMBEDDING_DIMENSIONS})`,
    );
  }

  return values;
}

/**
 * Extracts a JSON value from a model response, tolerating the fenced code
 * blocks that models emit even when JSON output is requested.
 */
export function parseJsonFromModel<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fall back to the outermost JSON object/array in the response.
    const match = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (!match) {
      throw new Error('A modell válaszából nem sikerült JSON-t kinyerni.');
    }
    return JSON.parse(match[0]) as T;
  }
}
