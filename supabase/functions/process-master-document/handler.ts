// The process-master-document Edge Function's logic, with its I/O passed in so it is tested without a network or a
// database (P-Search round 12-10, B1 + B3). index.ts wires the real Supabase and model calls.
//
// Two kinds of caller:
// - `review: true` (the app from build 27): the figures only go back to the caller, with what is worth a second look
//   (`warnings`). Nothing is written to the company profile; the app does that when the user presses Save.
// - without it (build 26 and older): the profile is written here, as before. Those apps have no Save button.
//
// No figure, name or document text leaves this function except to the caller who uploaded it (kör 2, Kenshin P1-4).
// An error's own text is never logged, stored or returned either: Gemini's 400 quotes the whole file it refused
// (measured 2026-12-10: 211 661 characters in error_message), and Postgres quotes the value it could not read.
import type { OcrGate } from '../_shared/daily-ocr.ts';
import { documentSizeError } from '../_shared/input-limits.ts';
import {
  bareBase64,
  decodeBytes,
  isEncryptedPdf,
  readFailure,
  sniffMime,
  UPLOAD_ERROR_STATUS,
  UPLOAD_ERROR_TEXT,
  type UploadErrorCode,
} from './file-check.ts';
import { extractedLog, ocrAnswerLog, parseOcrJson } from './ocr.ts';
import { companyMatch, EXTRACTION_PROMPT, hasFigures, normaliseStatement, overLimits, statementWarnings } from './statement.ts';

export const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * A reading that gave nothing is not counted against the daily cap (3), so this bounds the paid calls instead: tries
 * per company per day, good and bad together.
 */
export const MAX_ATTEMPTS_PER_DAY = 10;

export interface ProfileRow {
  id: string;
  user_id: string;
  company_name: string | null;
  tax_number: string | null;
  yearly_revenue: number | null;
  net_revenue: number | null;
  ebitda: number | null;
  equity: number | null;
  employee_count: number | null;
  raw_ocr_json: Record<string, unknown> | null;
}

export interface DocumentDeps {
  corsOrigin: string;
  now: () => Date;
  getUser: (authHeader: string) => Promise<{ id: string } | null>;
  getProfile: (id: string) => Promise<ProfileRow | null>;
  countAttempts: (profileId: string, since: string) => Promise<number>;
  consumeOcr: (userId: string) => Promise<OcrGate>;
  refundOcr: (userId: string) => Promise<void>;
  /** The upload's row, or null when it could not be written (the reading goes on without it). */
  insertDocument: (row: Record<string, unknown>) => Promise<string | null>;
  updateDocument: (id: string, patch: Record<string, unknown>) => Promise<void>;
  /** Throws when the write failed. */
  updateProfile: (id: string, patch: Record<string, unknown>) => Promise<void>;
  /** The model's answer as text; throws when no model answered. */
  extract: (prompt: string, file: { mimeType: string; base64: string }) => Promise<string>;
  log?: (line: string) => void;
  warn?: (line: string) => void;
}

class UploadError extends Error {
  readonly code: UploadErrorCode;
  readonly source: unknown;
  constructor(code: UploadErrorCode, source?: unknown) {
    super(code);
    this.code = code;
    this.source = source;
  }
}

/** What may be written down about an error: its class and its HTTP or Postgres code. Never its message (see above). */
export function errorLabel(err: unknown): string {
  if (err instanceof UploadError) return err.source === undefined ? err.code : `${err.code} (${errorLabel(err.source)})`;
  const e = err as { name?: unknown; status?: unknown; code?: unknown } | null;
  const word = (v: unknown): string => (/^[\w-]{1,40}$/.test(String(v ?? '')) ? String(v) : '');
  return [word(e?.name) || 'ismeretlen', word(e?.status), word(e?.code)].filter(Boolean).join(' ');
}

export async function handleDocument(req: Request, deps: DocumentDeps): Promise<Response> {
  const log = deps.log ?? ((l: string) => console.log(l));
  const warn = deps.warn ?? ((l: string) => console.warn(l));
  const cors = {
    'Access-Control-Allow-Origin': deps.corsOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  const uploadError = (code: UploadErrorCode): Response =>
    json(UPLOAD_ERROR_STATUS[code], { success: false, error: UPLOAD_ERROR_TEXT[code], code });

  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: cors });

  // The upload's row is a record, not the result: a failed update must not turn a good reading into an error.
  const finish = (id: string, patch: Record<string, unknown>): Promise<void> =>
    deps.updateDocument(id, { ...patch, updated_at: deps.now().toISOString() })
      .catch((err) => warn(`Dokumentum státusz frissítési hiba (non-fatal): ${errorLabel(err)}`));

  let userId: string | null = null;
  let docId: string | null = null;
  // The day's reading was consumed: give it back if the flow ends in an error.
  let owed = false;

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json(401, { error: 'Hiányzó Authorization fejléc' });
    const user = await deps.getUser(authHeader);
    if (!user) return json(401, { error: 'Érvénytelen vagy lejárt token' });
    userId = user.id;

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const { business_profile_id: profileId, file_base64: rawBase64, mime_type: declaredMime, file_name: fileName } = body ?? {};
    if (typeof profileId !== 'string' || typeof rawBase64 !== 'string' || typeof declaredMime !== 'string' || !profileId || !rawBase64 || !declaredMime) {
      return json(400, { error: 'Hiányzó kötelező mezők: business_profile_id, file_base64, mime_type' });
    }
    const review = body?.review === true;
    if (!ALLOWED_MIME_TYPES.includes(declaredMime)) {
      return json(400, { error: `Nem támogatott fájltípus: ${declaredMime}. Engedélyezettek: ${ALLOWED_MIME_TYPES.join(', ')}` });
    }
    const base64 = bareBase64(rawBase64);
    // Size cap before the paid vision call (SECURITY_AUDIT.md H1).
    const sizeError = documentSizeError(base64);
    if (sizeError) return json(413, { error: sizeError });

    const profile = await deps.getProfile(profileId);
    if (!profile) return json(404, { error: 'Cégprofil nem található' });
    if (profile.user_id !== user.id) {
      warn(`Jogosulatlan hozzáférés! Kérelmező: ${user.id}, Profil tulajdonos: ${profile.user_id}`);
      return json(403, { error: 'Hozzáférés megtagadva, ez a profil nem a tied' });
    }

    // Before anything is counted or paid: is it a file we can send on at all?
    const bytes = decodeBytes(base64);
    const mimeType = bytes === null ? null : sniffMime(bytes);
    if (bytes === null || mimeType === null) {
      warn(`Feltöltés elutasítva: file_damaged (megadott típus: ${declaredMime})`);
      return uploadError('file_damaged');
    }

    const now = deps.now();
    if (await deps.countAttempts(profile.id, `${now.toISOString().slice(0, 10)}T00:00:00.000Z`) >= MAX_ATTEMPTS_PER_DAY) {
      return uploadError('too_many_attempts');
    }

    // Kenshin P1-5 (Péter 12036): at most DAILY_OCR_CAP readings a day per user, consumed before the paid vision call.
    const gate = await deps.consumeOcr(user.id);
    if (!gate.allowed) return json(gate.status, gate.body);
    owed = true;

    docId = await deps.insertDocument({
      business_profile_id: profile.id,
      file_name: typeof fileName === 'string' && fileName ? fileName : 'feltoltott_dokumentum',
      document_type: 'other',
      processing_status: 'processing',
    });

    let answer: string;
    try {
      answer = await deps.extract(EXTRACTION_PROMPT, { mimeType, base64 });
    } catch (err) {
      throw new UploadError(readFailure(err, mimeType, bytes), err);
    }
    log(ocrAnswerLog(answer));
    let raw: Record<string, unknown>;
    try {
      raw = parseOcrJson(answer);
    } catch (err) {
      throw new UploadError('unreadable', err);
    }
    log(extractedLog(raw));

    const statement = normaliseStatement(raw, now);
    // Figures that were read and refused for the limits of the company's forms are not an unreadable document: the app with the review
    // screen gets its form, empty, to fill in by hand (Marveen 14720). The reading is used, as any reading that came back.
    const refusedOnly = review && statement.document_type !== 'other' && overLimits(raw).length > 0;
    if (!hasFigures(statement) && !refusedOnly) {
      const code = mimeType === 'application/pdf' && isEncryptedPdf(bytes)
        ? 'pdf_password'
        : statement.document_type === 'other' ? 'not_financial' : 'unreadable';
      // Build 26 and older shows its own "tölts fel olvashatóbbat" banner for a low-confidence answer, and "try again
      // later" for an error: it keeps getting the former. The profile is left alone, the reading is given back.
      if (!review && code === 'unreadable') {
        await deps.refundOcr(user.id);
        if (docId) await finish(docId, { processing_status: 'failed', error_message: `${code}: ${UPLOAD_ERROR_TEXT[code]}` });
        return json(200, {
          success: true, saved: false, document_id: docId, message: UPLOAD_ERROR_TEXT.unreadable,
          extracted_data: { ...statement, extraction_confidence: 'low' }, warnings: [],
        });
      }
      throw new UploadError(code);
    }

    const match = companyMatch(raw, profile);
    const warnings = statementWarnings(statement, match, {
      company_name: profile.company_name,
      tax_number: profile.tax_number,
      yearly_revenue: profile.yearly_revenue,
      net_revenue: profile.net_revenue,
      saved: profile.raw_ocr_json,
    });

    // A ledger is a working state: next to the saved annual report of the same (or a later) year it may only fill in
    // what that report left empty. Build 26 and older has no screen to ask on; the newer app shows both figures.
    const keepReport = warnings.includes('ledger_over_statement');
    if (!review) {
      const patch: Record<string, unknown> = { updated_at: now.toISOString() };
      if (!keepReport) patch.raw_ocr_json = statement;
      for (const field of ['net_revenue', 'ebitda', 'equity', 'employee_count'] as const) {
        const known = field === 'net_revenue' ? profile.yearly_revenue ?? profile.net_revenue : profile[field];
        if (statement[field] !== null && !(keepReport && known !== null)) patch[field] = statement[field];
      }
      await deps.updateProfile(profile.id, patch);
      log(`Cégprofil frissítve a következő mezőkkel: ${Object.keys(patch).join(', ')}`);
    }

    if (docId) {
      // The other company's name or tax number is not stored, only that it differed.
      await finish(docId, {
        processing_status: 'completed',
        document_type: statement.document_type,
        ocr_result: { ...statement, company_match: match },
      });
    }

    return json(200, {
      success: true,
      saved: !review,
      document_id: docId,
      message: review
        ? 'A dokumentumot elolvastuk. Nézd át a számokat, és mentsd el.'
        : keepReport
        ? 'A főkönyvi kivonatot elolvastuk. A mentett éves beszámolód számait megtartottuk, mert az a pontosabb.'
        : `${profile.company_name ?? 'A cég'} pénzügyi adatai sikeresen feldolgozva és frissítve.`,
      extracted_data: statement,
      // As printed on the document, so the user can see whose statement it is. Not stored.
      document_company: typeof raw.company_name === 'string' ? raw.company_name.slice(0, 200) : null,
      warnings,
    });
  } catch (err: unknown) {
    const code = err instanceof UploadError ? err.code : 'temporary';
    warn(`process-master-document hiba: ${errorLabel(err)}`);
    // The user got nothing for it: the reading is given back (the attempt itself still counts, see above).
    if (owed && userId) await deps.refundOcr(userId);
    if (docId) await finish(docId, { processing_status: 'failed', error_message: `${code}: ${UPLOAD_ERROR_TEXT[code]}` });
    return uploadError(code);
  }
}
