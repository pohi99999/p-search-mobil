// The app's side of the quick check (round 12-10, C3): the questions as they have to be asked, and the rules from the
// database. What the answers mean is in eligibility.ts, which the search on the server shares.
import { COMPANY_SIZE_LABELS, COUNTIES, LEGAL_FORM_LABELS, type CallText, type EligibilityProfile } from './eligibility';
import type { BusinessProfile } from '../types/database';
import { parseWhole } from './statementReview';
import { supabase } from './supabase';

type QuestionField = 'avg_headcount' | 'closed_years' | 'project_county' | 'company_size' | 'legal_form' | 'operating_result';

export interface EligibilityQuestion {
  field: QuestionField & keyof EligibilityProfile;
  question: string;
  /** Always shown with the question: without it the answer may be about something else. */
  hint: string;
  /** What a number may be; null = one of the options. `decimals`: the average headcount is often not whole. */
  number: { decimals: boolean; negative: boolean } | null;
  options: { value: string; label: string }[];
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label: capital(label) }));

/** The wording matters (Ellenőr, 12-10): the calls ask for the closed year's average, and count linked companies in. */
export const ELIGIBILITY_QUESTIONS: EligibilityQuestion[] = [
  {
    field: 'avg_headcount',
    question: 'Mennyi volt a cég átlagos statisztikai létszáma az utolsó lezárt üzleti évben?',
    hint: 'A beszámolóban szereplő szám, nem a mai létszám. Lehet 0 is.',
    number: { decimals: true, negative: false },
    options: [],
  },
  {
    field: 'closed_years',
    question: 'Hány teljes, lezárt üzleti éve van a cégnek?',
    hint: 'Csak a teljes, 365 napos év számít, amelyről elfogadott beszámoló van.',
    number: { decimals: false, negative: false },
    options: [],
  },
  {
    field: 'project_county',
    question: 'Hol valósulna meg a fejlesztés?',
    hint: 'A fejlesztés helye számít, nem a székhely. Budapest és Pest vármegye külön válasz.',
    number: null,
    options: COUNTIES.map((c) => ({ value: c, label: c === 'Budapest' ? c : `${c} vármegye` })),
  },
  {
    field: 'company_size',
    question: 'Mekkora a cég a kapcsolt és partnervállalkozásaival együtt?',
    hint: 'Ha van anyacég vagy közös tulajdonú másik cég, azt is bele kell számítani. Ha nem tudod, kérdezd meg a könyvelődet.',
    number: null,
    options: optionsOf(COMPANY_SIZE_LABELS),
  },
  {
    field: 'legal_form',
    question: 'Milyen formában működik a vállalkozás?',
    hint: 'Az egyéni cég és az egyéni vállalkozó két külön forma.',
    number: null,
    options: optionsOf(LEGAL_FORM_LABELS),
  },
  {
    field: 'operating_result',
    question: 'Mennyi volt az üzemi eredmény az utolsó lezárt üzleti évben?',
    hint: 'A beszámoló „Üzemi (üzleti) tevékenység eredménye” sora, forintban. Nem az EBITDA. Veszteségnél negatív szám.',
    number: { decimals: false, negative: true },
    options: [],
  },
];

/** What the user typed for a number question: the number, null for an empty field, undefined when it cannot be one. */
export function parseAnswer(q: EligibilityQuestion, text: string): number | null | undefined {
  if (!q.number) return undefined;
  const t = text.replace(/\s*év\.?\s*$/i, '');
  const decimal = q.number.decimals ? t.replace(/\s|fő\.?\s*$/gi, '').match(/^(\d{1,6})[.,](\d{1,2})$/) : null;
  const n = decimal ? Number(`${decimal[1]}.${decimal[2]}`) : parseWhole(t);
  return typeof n === 'number' && n < 0 && !q.number.negative ? undefined : n;
}

export type EligibilityAnswers = Partial<Pick<BusinessProfile, QuestionField>>;

/**
 * Saves the given answers only (null takes one back) and gives the profile as it is after that; null when it failed.
 * The day of the closed-years answer is stamped by the database, so the returned row has to replace the old one.
 */
export async function saveEligibilityAnswers(profileId: string, answers: EligibilityAnswers): Promise<BusinessProfile | null> {
  try {
    const { data, error } = await supabase.from('business_profiles').update(answers).eq('id', profileId).select('*').single();
    return error ? null : (data as BusinessProfile);
  } catch {
    return null;
  }
}

/** "a felhívás 2026. 12. 02-i szövege alapján": the rules are as old as the text they were read from. */
export function callTextSource(call: Pick<CallText, 'document_date'>): string {
  const [y, m, d] = call.document_date.split('-');
  return `A felhívás ${y}. ${m}. ${d}-i szövege alapján`;
}

/** The calls we have read, with their rules; null when the read fails: then nothing can be checked, and the screens say so. */
export async function fetchCallTexts(): Promise<CallText[] | null> {
  try {
    const { data, error } = await supabase
      .from('grant_call_texts')
      .select(
        'call_code, document_url, document_date, ' +
          'rules:grant_call_rules(condition, active, applies, min_value, accepted, refused, requirement, derived_note, undecided_note, quote, quote_page), ' +
          'checks:grant_call_checks(position, sentence, condition)',
      );
    return error || !data ? null : (data as unknown as CallText[]);
  } catch {
    return null;
  }
}

/** The grant's link of each given match, by match id: what the check needs to find the call. {} when the read fails. */
export async function fetchMatchGrants(matchIds: string[]): Promise<Record<string, { source_url: string | null }>> {
  const out: Record<string, { source_url: string | null }> = {};
  try {
    // RLS: only the user's own matches come back.
    const { data, error } = await supabase.from('grant_matches').select('id, grants(source_url)').in('id', matchIds);
    if (error || !data) return {};
    for (const row of data as unknown as { id: string; grants: { source_url: string | null } | null }[]) {
      const grant = row.grants;
      if (grant) out[row.id] = grant;
    }
  } catch {
    return {};
  }
  return out;
}
