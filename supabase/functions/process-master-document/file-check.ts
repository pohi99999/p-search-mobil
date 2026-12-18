// What the uploaded file really is, and why it could not be read (P-Search round 12-10, B3). Until now every failure
// said "try again later", also for a file that will never work.
import { AiUnavailableError } from '../_shared/llm.ts';

export type UploadErrorCode =
  | 'file_damaged'
  | 'pdf_password'
  | 'too_long'
  | 'unreadable'
  | 'not_financial'
  | 'temporary'
  | 'too_many_attempts';

/** Shown to the user as they are: the cause, then what to do. */
export const UPLOAD_ERROR_TEXT: Record<UploadErrorCode, string> = {
  file_damaged: 'Ezt a fájlt nem tudjuk megnyitni: sérült, vagy nem PDF, JPG, PNG vagy WEBP. Mentsd el újra, és azt töltsd fel.',
  pdf_password: 'Ez a PDF jelszóval védett, ezért nem tudjuk elolvasni. Mentsd el jelszó nélkül, és azt töltsd fel.',
  too_long: 'Ez a dokumentum túl hosszú. Elég a mérleg és az eredménykimutatás: csak azokat az oldalakat töltsd fel.',
  unreadable: 'Nem tudtuk kiolvasni belőle a számokat. Tölts fel élesebb fotót, vagy ha megvan, az eredeti PDF-et.',
  not_financial: 'Ebben az iratban nem találtunk pénzügyi adatot. Éves beszámolót, mérleget, eredménykimutatást vagy főkönyvi kivonatot tölts fel.',
  temporary: 'A feldolgozás most nem sikerült, a hiba nálunk van, nem a fájlban. Próbáld újra néhány perc múlva.',
  too_many_attempts: 'Ma már sokszor próbáltad a feltöltést. Holnap újra megpróbálhatod.',
};

/** 4xx for what the user can fix, 503 for what is ours. */
export const UPLOAD_ERROR_STATUS: Record<UploadErrorCode, number> = {
  file_damaged: 422,
  pdf_password: 422,
  too_long: 422,
  unreadable: 422,
  not_financial: 422,
  temporary: 503,
  too_many_attempts: 429,
};

/**
 * The bare base64. In a browser expo-document-picker gives a whole data URL ("data:application/pdf;base64,JVBE..."),
 * and the app sent it on as it was: the models refused every upload made on the web.
 */
export function bareBase64(value: string): string {
  return value.replace(/^data:[^,]{0,200},/, '');
}

/** The decoded file as a byte string (one character per byte), or null when the base64 is broken. */
export function decodeBytes(base64: string): string | null {
  try {
    return atob(base64);
  } catch {
    return null;
  }
}

/**
 * The type by the file's own first bytes. The name and the phone's guess can be wrong (a PNG saved as .jpg), and the
 * model refuses an image whose declared type differs from its content.
 */
export function sniffMime(bytes: string): string | null {
  if (bytes.slice(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (bytes.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (bytes.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** The trailer (or the cross-reference stream's dictionary, never compressed) of an encrypted PDF names /Encrypt. */
export function isEncryptedPdf(bytes: string): boolean {
  return /\/Encrypt\b/.test(bytes);
}

/** The page count from the page tree, or null when it sits in a compressed object stream. */
export function pdfPageCount(bytes: string): number | null {
  let max = 0;
  for (const m of bytes.matchAll(/\/Count\s+(\d{1,6})\b/g)) max = Math.max(max, Number(m[1]));
  return max > 0 ? max : null;
}

/** Above this the readers start to refuse or to time out; only used to explain a failure, not to refuse a file. */
export const LONG_PDF_PAGES = 100;

/**
 * Why the model gave nothing, from the error and the file. Only a refused request (400) is a verdict on the file; an
 * encrypted PDF is still tried first, because one locked only against editing opens without a password.
 */
export function readFailure(err: unknown, mime: string, bytes: string): UploadErrorCode {
  const ai = err instanceof AiUnavailableError ? err : null;
  // It answered twice, but not with figures: the file was readable for it, the content was not.
  if (ai?.reason === 'claude_bad_json') return 'unreadable';
  // A missing credit comes as a 400 too, and that is ours, like a limit, an outage or a problem with our key.
  const refused = ai?.reason === 'claude_error' && ai.status === 400;
  if (!refused && ai?.reason !== 'claude_timeout') return 'temporary';
  const pdf = mime === 'application/pdf';
  if (pdf && refused && isEncryptedPdf(bytes)) return 'pdf_password';
  if (pdf && (pdfPageCount(bytes) ?? 0) > LONG_PDF_PAGES) return 'too_long';
  return refused ? 'file_damaged' : 'temporary';
}
