// Round 12-09, proposal 7 (Péter 20014 via Marveen 10522): the accounting office code. The server does everything
// (20261205180000_office_codes.sql: redeem_office_code links the user and starts or extends the trial); this module
// only calls it and turns its answer into something a screen can say. The registration form and the Settings card
// are the UI's side (Lumen); the code typed at sign-up travels in the user metadata (OFFICE_CODE_META) and is
// redeemed after the first sign-in, because at sign-up there is no session yet (e-mail confirmation).
import { supabase } from './supabase';

/** The user-metadata key the sign-up form puts the code under (supabase.auth.signUp options.data). */
export const OFFICE_CODE_META = 'office_code';

export type RedeemStatus = 'ok' | 'invalid_code' | 'office_already_set' | 'too_many_attempts' | 'signed_out' | 'failed';

export interface RedeemResult {
  status: RedeemStatus;
  officeName?: string;
  /** The trial's end after redeeming (ISO), when there is a trial. */
  trialEndsAt?: string | null;
}

/** What the screen says for each answer (Hungarian; a DRAFT for Lumen/Péter to adjust). */
export const OFFICE_CODE_COPY: Record<Exclude<RedeemStatus, 'ok'>, string> = {
  invalid_code: 'Ezt az irodakódot nem találjuk. Nézd meg, pontosan így kaptad-e a könyvelődtől.',
  office_already_set: 'A fiókod már egy másik irodához tartozik.',
  too_many_attempts: 'Ma már túl sok hibás kódot írtál be. Holnap újra megpróbálhatod.',
  signed_out: 'Az irodakódot bejelentkezés után tudod beváltani.',
  failed: 'Most nem sikerült beváltani a kódot. Próbáld újra kicsit később.',
};

/** A–Z and 0–9 only, upper case: what the server compares. Empty when nothing is left. */
export function normaliseOfficeCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** A code worth sending: 4–32 letters or digits once normalised (the server's own check). */
export function isPlausibleOfficeCode(input: string): boolean {
  return /^[A-Z0-9]{4,32}$/.test(normaliseOfficeCode(input));
}

const KNOWN: ReadonlySet<string> = new Set(['ok', 'invalid_code', 'office_already_set', 'too_many_attempts']);

/** Redeems the code for the signed-in user. Never throws: every outcome is a status. */
export async function redeemOfficeCode(code: string): Promise<RedeemResult> {
  try {
    const { data, error } = await supabase.rpc('redeem_office_code', { p_code: normaliseOfficeCode(code) });
    if (error) return { status: /not_signed_in/.test(error.message ?? '') ? 'signed_out' : 'failed' };
    const answer = (data ?? {}) as { status?: string; office_name?: string; trial_ends_at?: string | null };
    if (!answer.status || !KNOWN.has(answer.status)) return { status: 'failed' };
    return answer.status === 'ok'
      ? { status: 'ok', officeName: answer.office_name, trialEndsAt: answer.trial_ends_at ?? null }
      : { status: answer.status as RedeemStatus };
  } catch {
    return { status: 'failed' };
  }
}

/** The signed-in user's office (name and when they joined), or null; throws when it cannot be read. */
export async function loadMyOffice(): Promise<{ name: string; joinedAt: string | null } | null> {
  const { data, error } = await supabase.rpc('get_my_office');
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as { name?: string; joined_at?: string | null } | undefined;
  return row?.name ? { name: row.name, joinedAt: row.joined_at ?? null } : null;
}

/** The code typed at sign-up, from the session user's metadata; null when there is none. */
export function signUpOfficeCode(meta: Record<string, unknown> | null | undefined): string | null {
  const v = meta?.[OFFICE_CODE_META];
  return typeof v === 'string' && isPlausibleOfficeCode(v) ? normaliseOfficeCode(v) : null;
}
