// Quick check of the hard conditions of a call against the company profile (round 12-10, C3). It only looks for what
// surely rules the company out: the calls have more conditions than these, so there is no "you may apply" answer, and a
// missing value is "we do not know", never a reason against the company.
//
// One source, two copies: supabase/functions/_shared/eligibility.ts is byte for byte this file (eligibility.test.ts
// compares them), so the list in the app and the search on the server answer the same. Hence no imports here.

export type EligibilityCondition = 'headcount' | 'closed_years' | 'location' | 'size' | 'legal_form' | 'revenue' | 'operating_result' | 'equity';
export type EligibilityAnswer = 'meets' | 'fails' | 'unknown' | 'no_condition';
export type CompanySize = 'micro' | 'small' | 'medium' | 'large';
export type LegalForm = 'company' | 'sole_company' | 'sole_trader' | 'nonprofit_company' | 'other';

/** The profile fields the check reads (business_profiles). Absent and null both mean: not given. */
export interface EligibilityProfile {
  /** Average statistical headcount of the last closed business year: what the calls ask for. 0 is a real value. */
  avg_headcount?: number | null;
  /** The older field, today's headcount or the average, nobody knows which. Used only when avg_headcount is missing. */
  employee_count?: number | null;
  closed_years?: number | null;
  /** "YYYY-MM-DD", the day closed_years was given; the database fills it. */
  closed_years_on?: string | null;
  /** Where the project would be carried out, not the seat. One of COUNTIES. */
  project_county?: string | null;
  /** The company's own statement, together with its linked and partner enterprises. We do not compute it. */
  company_size?: CompanySize | null;
  legal_form?: LegalForm | null;
  yearly_revenue?: number | null;
  net_revenue?: number | null;
  /** Üzemi eredmény of the last closed year. Never worked out from EBITDA: empty means we do not know. */
  operating_result?: number | null;
  equity?: number | null;
}

/** A row of public.grant_call_rules. */
export interface CallRule {
  condition: EligibilityCondition;
  /** false = not verified yet: the rule is not used. */
  active: boolean;
  /** false = the text was read and has no such condition. Not the same as a met one. */
  applies: boolean;
  /** headcount, closed_years and the Ft values: at least this. */
  min_value: number | null;
  /** location, size, legal_form: what is accepted / refused. null = everything the other list does not name. */
  accepted: string[] | null;
  refused: string[] | null;
  /** The condition in words: "legalább 5 fő". */
  requirement: string | null;
  /** How a value the text does not state was worked out. */
  derived_note: string | null;
  /** What has to be known when the value is on neither list. */
  undecided_note: string | null;
  quote: string;
  quote_page: number;
}

/** A row of public.grant_call_checks: a condition of the call this check does not look at. */
export interface CallCheck {
  position: number;
  sentence: string;
  /** The rule that says the same; while it is active the sentence is not shown. */
  condition: EligibilityCondition | null;
}

/** A row of public.grant_call_texts with its rules: one call as it was read on a given day. */
export interface CallText {
  call_code: string;
  document_url: string;
  /** "YYYY-MM-DD", the date of the text the rules come from. */
  document_date: string;
  checks: CallCheck[];
  rules: CallRule[];
}

export interface ConditionResult {
  condition: EligibilityCondition;
  label: string;
  answer: EligibilityAnswer;
  requirement: string | null;
  derivedNote: string | null;
  /** The company's own value in words, when there is one. */
  ownValue: string | null;
  /** For 'unknown': what is missing, in words. */
  missing: string | null;
  /** For 'unknown': the profile field that would decide it; null when no field can. */
  missingField: keyof EligibilityProfile | null;
  quote: string;
  page: number;
  sourceUrl: string;
}

export type EligibilityVerdict = 'excluded' | 'nothing_found' | 'unknown';

export const CONDITION_LABELS: Record<EligibilityCondition, string> = {
  headcount: 'létszám',
  closed_years: 'lezárt üzleti évek',
  location: 'a megvalósítás helye',
  size: 'cégméret',
  legal_form: 'vállalkozási forma',
  revenue: 'éves árbevétel',
  operating_result: 'üzemi eredmény',
  equity: 'saját tőke',
};
const CONDITION_ORDER = Object.keys(CONDITION_LABELS) as EligibilityCondition[];

export const COUNTIES = [
  'Budapest', 'Bács-Kiskun', 'Baranya', 'Békés', 'Borsod-Abaúj-Zemplén', 'Csongrád-Csanád', 'Fejér', 'Győr-Moson-Sopron',
  'Hajdú-Bihar', 'Heves', 'Jász-Nagykun-Szolnok', 'Komárom-Esztergom', 'Nógrád', 'Pest', 'Somogy', 'Szabolcs-Szatmár-Bereg',
  'Tolna', 'Vas', 'Veszprém', 'Zala',
] as const;

export const COMPANY_SIZE_LABELS: Record<CompanySize, string> = {
  micro: 'mikrovállalkozás',
  small: 'kisvállalkozás',
  medium: 'középvállalkozás',
  large: 'nagyvállalat',
};

export const LEGAL_FORM_LABELS: Record<LegalForm, string> = {
  company: 'gazdasági társaság (Kft., Bt., Kkt., Zrt., Nyrt.)',
  sole_company: 'egyéni cég',
  sole_trader: 'egyéni vállalkozó',
  nonprofit_company: 'nonprofit gazdasági társaság',
  other: 'egyéb forma',
};

/** The call code in a palyazat.gov.hu link ("…redirect?program=…&op=…&code=DIMOP_PLUSZ-1.2.3%2FA-24"), or null. */
export function callCodeOf(sourceUrl: string | null | undefined): string | null {
  const raw = sourceUrl?.match(/^https:\/\/www\.palyazat\.gov\.hu\/palyazatok\/redirect\?(?:.*&)?code=([^&#]+)/)?.[1];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

type Outcome = Pick<ConditionResult, 'answer' | 'ownValue' | 'missing' | 'missingField'>;

const decided = (ok: boolean, ownValue: string): Outcome => ({ answer: ok ? 'meets' : 'fails', ownValue, missing: null, missingField: null });
const open = (missing: string, missingField: Outcome['missingField'], ownValue: string | null = null): Outcome => ({ answer: 'unknown', ownValue, missing, missingField });

/** A number from the row: PostgREST may send a numeric column as a string. null when it is not a number. */
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** Digits in threes with a no-break space, and a decimal comma; toLocaleString leaves four digits together. */
const digits = (n: number): string => {
  const [whole, part] = String(n).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ' ') + (part ? `,${part}` : '');
};

function headcount(min: number, p: EligibilityProfile): Outcome {
  const MISSING = 'az utolsó lezárt üzleti év átlagos statisztikai létszáma';
  const average = num(p.avg_headcount);
  if (average !== null) return decided(average >= min, `${digits(average)} fő`);
  const older = num(p.employee_count);
  if (older === null) return open(MISSING, 'avg_headcount');
  // On the threshold the older field does not decide: it may be today's headcount, or a rounded average.
  return older === min ? open(MISSING, 'avg_headcount', `${digits(older)} fő`) : decided(older > min, `${digits(older)} fő`);
}

function closedYears(min: number, p: EligibilityProfile, today: string): Outcome {
  const years = num(p.closed_years);
  if (years === null) return open('a teljes, lezárt üzleti évek száma', 'closed_years');
  // Every New Year since the answer may have closed one more year. Between the two counts we do not know.
  const answered = p.closed_years_on ? Number(p.closed_years_on.slice(0, 4)) : Number(today.slice(0, 4));
  const most = years + Math.max(0, Number(today.slice(0, 4)) - answered);
  if (years < min && most >= min) return open('a teljes, lezárt üzleti évek mai száma', 'closed_years', `${years} év`);
  return decided(years >= min, `${years} év`);
}

function forint(rule: CallRule, value: number | null, missing: string, field: Outcome['missingField']): Outcome {
  return value === null ? open(missing, field) : decided(value >= (rule.min_value ?? 0), `${digits(value)} Ft`);
}

function listed(rule: CallRule, value: string | null | undefined, words: string, missing: string, field: Outcome['missingField']): Outcome {
  if (!value) return open(missing, field);
  if (rule.refused?.includes(value)) return decided(false, words);
  if (rule.accepted?.includes(value)) return decided(true, words);
  if (rule.accepted === null && rule.refused !== null) return decided(true, words);
  if (rule.refused === null && rule.accepted !== null) return decided(false, words);
  return open(rule.undecided_note ?? missing, null, words);
}

function evaluate(rule: CallRule, p: EligibilityProfile, today: string): Outcome {
  switch (rule.condition) {
    case 'headcount':
      return headcount(rule.min_value ?? 0, p);
    case 'closed_years':
      return closedYears(rule.min_value ?? 0, p, today);
    case 'revenue':
      return forint(rule, num(p.yearly_revenue) ?? num(p.net_revenue), 'az éves nettó árbevétel', 'yearly_revenue');
    case 'operating_result':
      return forint(rule, num(p.operating_result), 'az utolsó lezárt üzleti év üzemi eredménye', 'operating_result');
    case 'equity':
      return forint(rule, num(p.equity), 'az utolsó lezárt üzleti év saját tőkéje', 'equity');
    case 'location':
      return listed(rule, p.project_county, p.project_county ?? '', 'hol valósulna meg a fejlesztés', 'project_county');
    case 'size':
      return listed(rule, p.company_size, p.company_size ? COMPANY_SIZE_LABELS[p.company_size] : '', 'a cégméret', 'company_size');
    case 'legal_form':
      return listed(rule, p.legal_form, p.legal_form ? LEGAL_FORM_LABELS[p.legal_form] : '', 'a vállalkozási forma', 'legal_form');
  }
}

/** Every condition of the call with its answer, in one fixed order. `today` is "YYYY-MM-DD". */
export function evaluateEligibility(call: CallText, profile: EligibilityProfile, today: string): ConditionResult[] {
  return call.rules
    .filter((rule) => rule.active)
    .sort((a, b) => CONDITION_ORDER.indexOf(a.condition) - CONDITION_ORDER.indexOf(b.condition))
    .map((rule) => ({
      condition: rule.condition,
      label: CONDITION_LABELS[rule.condition],
      requirement: rule.requirement,
      derivedNote: rule.derived_note,
      quote: rule.quote,
      page: rule.quote_page,
      sourceUrl: call.document_url,
      ...(rule.applies ? evaluate(rule, profile, today) : { answer: 'no_condition' as const, ownValue: null, missing: null, missingField: null }),
    }));
}

/** "Ezt még nézd meg": what the check does not look at, without the sentences an active rule already answers. */
export function callChecks(call: CallText): string[] {
  const checked = new Set(call.rules.filter((r) => r.active && r.applies).map((r) => r.condition));
  return [...call.checks]
    .sort((a, b) => a.position - b.position)
    .filter((c) => c.condition === null || !checked.has(c.condition))
    .map((c) => c.sentence);
}

/** One answer for the call. A sure exclusion stands whatever else is missing. */
export function eligibilityVerdict(results: readonly ConditionResult[]): EligibilityVerdict {
  if (results.some((r) => r.answer === 'fails')) return 'excluded';
  return results.some((r) => r.answer === 'unknown') ? 'unknown' : 'nothing_found';
}

/** The answer in words; these three forms are the only ones the app may use. */
export function eligibilityText(results: readonly ConditionResult[]): string {
  const verdict = eligibilityVerdict(results);
  if (verdict === 'excluded') {
    const reasons = results.filter((r) => r.answer === 'fails').map((r) => `${r.label} (a kiírásban: ${r.requirement}, a profilodban: ${r.ownValue})`);
    return `Kizáró ok: ${reasons.join('; ')}`;
  }
  if (verdict === 'unknown') {
    return `Nem tudjuk, hiányzik: ${results.filter((r) => r.answer === 'unknown').map((r) => r.missing).join('; ')}`;
  }
  return 'Ezekben a feltételekben nem találtunk kizáró okot';
}

/** The call text behind a grant, or null when we have not read that call. */
export function callTextOf(grant: { source_url?: string | null }, calls: readonly CallText[]): CallText | null {
  const code = callCodeOf(grant.source_url);
  return code === null ? null : calls.find((c) => c.call_code === code) ?? null;
}

/** The reason that surely rules the company out of the grant, in words; null when there is none or we cannot tell. */
export function exclusionReason(grant: { source_url?: string | null }, calls: readonly CallText[], profile: EligibilityProfile, today: string): string | null {
  const call = callTextOf(grant, calls);
  if (!call) return null;
  const results = evaluateEligibility(call, profile, today);
  return eligibilityVerdict(results) === 'excluded' ? eligibilityText(results) : null;
}
