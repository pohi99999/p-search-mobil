import type { BusinessProfile } from '../types/database';

// Card 431a496e (common test 2026-10-07): Péter's profile had only the company name, and the generated
// PDF said "a cég TEÁOR kódja nincs megadva, feltételezzük...". Before a plan or a PDF is generated, the
// app asks for these fields once (skippable).
export type ProfileFieldKey = 'industry_code' | 'employee_count' | 'yearly_revenue' | 'goals';

/**
 * The example of each field, the same wherever the field is asked or refused (round 2026-12-29: the company form said
 * "például 120 000 000" under the revenue and "például 50000000" in its error, "például 8" and "például 5" for the heads).
 */
export const PROFILE_EXAMPLES: Record<ProfileFieldKey, string> = {
  industry_code: '62.01',
  // No-break spaces: on a 360 px screen the error line broke the number in two ("120 000" and "000."). Typed with
  // either kind of space it is the same number (digitsOf).
  yearly_revenue: '120\u00a0000\u00a0000',
  employee_count: '8',
  goals: 'gépbeszerzés, zöldítés',
};

/**
 * The company's four key fields, with the ONE label each has in the app: the company form (OnboardingScreen) and the
 * dialog before a plan (ProfileCompletionDialog) both read it from here. They used to differ: "Főtevékenység (TEÁOR)"
 * and "TEÁOR kód (iparág)", "Fejlesztési célok" and "A cég céljai" (Stratéga 12-28, item 9).
 */
export const PROFILE_FIELDS: { key: ProfileFieldKey; label: string; numeric: boolean; placeholder: string }[] = [
  { key: 'industry_code', label: 'Főtevékenység (TEÁOR)', numeric: false, placeholder: `pl. ${PROFILE_EXAMPLES.industry_code}` },
  { key: 'yearly_revenue', label: 'Éves árbevétel (Ft)', numeric: true, placeholder: `pl. ${PROFILE_EXAMPLES.yearly_revenue}` },
  { key: 'employee_count', label: 'Alkalmazottak száma', numeric: true, placeholder: `pl. ${PROFILE_EXAMPLES.employee_count}` },
  { key: 'goals', label: 'Fejlesztési célok', numeric: false, placeholder: `pl. ${PROFILE_EXAMPLES.goals}` },
];

/** The label of a key field. */
export const profileFieldLabel = (key: ProfileFieldKey): string => PROFILE_FIELDS.find((f) => f.key === key)!.label;

type ProfileLike = Pick<BusinessProfile, ProfileFieldKey>;

/**
 * The company's ONE revenue (the server's rule: _shared/company-context.ts companyRevenue). net_revenue, read from a
 * statement by an app before build 27, only fills in when yearly_revenue is empty.
 */
export const profileRevenue = (p: Pick<BusinessProfile, 'yearly_revenue' | 'net_revenue'>): number | null =>
  p.yearly_revenue ?? p.net_revenue ?? null;

const isEmpty = (v: unknown): boolean => v === null || v === undefined || String(v).trim() === '' || (typeof v === 'number' && v < 0);

/** The key fields that are empty (an empty string, null, or a negative number); 0 employees is an answer. */
export function missingProfileFields(profile: (ProfileLike & Pick<BusinessProfile, 'net_revenue'>) | null | undefined): ProfileFieldKey[] {
  if (!profile) return [];
  return PROFILE_FIELDS.filter((f) => isEmpty(f.key === 'yearly_revenue' ? profileRevenue(profile) : profile[f.key])).map((f) => f.key);
}

export type ProfileForm = Partial<Record<ProfileFieldKey, string>>;

/**
 * The one rule for a number field of the company: for the company form (OnboardingScreen: its Save and its profile bar)
 * and for the dialog before a plan. Returns the digits, or null for a refused value (companyNumberProblem says why).
 */
export function companyFormNumber(raw: string, field: ProfileNumberKey): string | null {
  return companyNumberProblem(raw, field) === null ? digitsOf(raw, field) : null;
}

/** The two number fields of the company. */
export type ProfileNumberKey = 'employee_count' | 'yearly_revenue';
export const isProfileNumberKey = (key: ProfileFieldKey): key is ProfileNumberKey => key === 'employee_count' || key === 'yearly_revenue';

/**
 * The largest numbers a company's profile takes (card 7a7cfa69: 99999999999999999999 went through the forms, and the
 * save stopped at the database with a general error, the headcount being an integer column). They are the limits the
 * statement review had already (statementReview.ts), so the app's three forms agree. Fifteen digits is also what a
 * number holds exactly. The Copilot's server function writes these two columns too, and does not go through here.
 */
export const MAX_EMPLOYEES = 1_000_000;
export const MAX_FORINT_DIGITS = 15;

/** Is a run of digits over its field's limit? Leading zeros do not count. */
const overLimit = (digits: string, field: ProfileNumberKey): boolean => {
  const bare = digits.replace(/^0+(?=\d)/, '');
  return field === 'employee_count' ? bare.length > String(MAX_EMPLOYEES).length || Number(bare) > MAX_EMPLOYEES : bare.length > MAX_FORINT_DIGITS;
};

/** A whole number written with dots between its thousands: "1.000", "50.000.000". Not "0.500": that reads as a fraction. */
const DOTTED_THOUSANDS = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

/** The field's own unit after the number, as people write it: "8 fő", "120 000 000 Ft". The other field's unit is a mistake and stays. */
const UNIT: Record<ProfileNumberKey, RegExp> = { employee_count: /fő$/i, yearly_revenue: /(?:ft|huf|forint)$/i };

/**
 * A number as it was typed, without its unit and its thousands separators: spaces (\s covers the no-break space too),
 * or dots with three digits after each. Whatever else is in it stays, so "1.5", "120 M" and "120 millió" are refused
 * and never read as another number.
 */
const digitsOf = (raw: string, field: ProfileNumberKey): string => {
  const bare = raw.normalize('NFC').replace(/\s/g, '').replace(UNIT[field], '');
  return DOTTED_THOUSANDS.test(bare) ? bare.replace(/\./g, '') : bare;
};

/** What is wrong with a number field of the company, if anything: the reason, so that the form can say which. */
export function companyNumberProblem(raw: string, field: ProfileNumberKey): 'notNumber' | 'tooLarge' | null {
  const digits = digitsOf(raw, field);
  if (!/^\d+$/.test(digits)) return 'notNumber';
  return overLimit(digits, field) ? 'tooLarge' : null;
}

/** The limit of a number field in words, for the end of a sentence about it. */
const LIMIT_SAID: Record<ProfileNumberKey, string> = { employee_count: 'legfeljebb 1 000 000', yearly_revenue: `legfeljebb ${MAX_FORINT_DIGITS} számjegy` };

/**
 * The form -> the business_profiles update. Only the filled fields go in; the numbers by the one rule above. Anything
 * that is not a whole number is an error, and so is a number over its limit.
 */
export function profileUpdateFromForm(form: ProfileForm): { ok: true; update: Partial<ProfileLike> } | { ok: false; error: string } {
  const update: Partial<ProfileLike> = {};
  for (const f of PROFILE_FIELDS) {
    const raw = (form[f.key] ?? '').trim();
    if (!raw) continue;
    if (isProfileNumberKey(f.key)) {
      const problem = companyNumberProblem(raw, f.key);
      if (problem === 'notNumber') return { ok: false, error: `${f.label}: egész számot adj meg.` };
      if (problem === 'tooLarge') return { ok: false, error: `${f.label}: ${LIMIT_SAID[f.key]}.` };
      (update as Record<string, unknown>)[f.key] = Number(digitsOf(raw, f.key));
    } else {
      (update as Record<string, unknown>)[f.key] = raw;
    }
  }
  return { ok: true, update };
}
