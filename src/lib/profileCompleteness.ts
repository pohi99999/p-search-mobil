import type { BusinessProfile } from '../types/database';

// Card 431a496e (common test 2026-10-07): Péter's profile had only the company name, and the generated
// PDF said "a cég TEÁOR kódja nincs megadva, feltételezzük...". Before a plan or a PDF is generated, the
// app asks for these fields once (skippable).
export type ProfileFieldKey = 'industry_code' | 'employee_count' | 'yearly_revenue' | 'goals';

export const PROFILE_FIELDS: { key: ProfileFieldKey; label: string; numeric: boolean; placeholder: string }[] = [
  { key: 'industry_code', label: 'TEÁOR kód (iparág)', numeric: false, placeholder: 'pl. 62.01' },
  { key: 'yearly_revenue', label: 'Éves árbevétel (Ft)', numeric: true, placeholder: 'pl. 50000000' },
  { key: 'employee_count', label: 'Alkalmazottak száma', numeric: true, placeholder: 'pl. 8' },
  { key: 'goals', label: 'A cég céljai', numeric: false, placeholder: 'pl. új gyártósor, digitalizáció' },
];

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
 * The company form's (OnboardingScreen) rule for a number field, in one place for its Save and its profile bar
 * (Ellenőr #273: the bar followed profileUpdateFromForm below, which also takes dots, while the Save refuses them).
 * Spaces are thousands separators and are removed ("50 000 000"); after that only digits are accepted, so "1.5",
 * "50.000.000", "-5" and "abc" are refused, and so is a number over its field's limit. Returns the digits, or null
 * for a refused value.
 */
export function companyFormNumber(raw: string, field: ProfileNumberKey): string | null {
  return companyNumberProblem(raw, field) === null ? raw.replace(/\s/g, '') : null;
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

/** What is wrong with a number field of the company form, if anything: the reason, so that the form can say which. */
export function companyNumberProblem(raw: string, field: ProfileNumberKey): 'notNumber' | 'tooLarge' | null {
  const digits = raw.replace(/\s/g, '');
  if (!/^\d+$/.test(digits)) return 'notNumber';
  return overLimit(digits, field) ? 'tooLarge' : null;
}

/** The limit of a number field in words, for the end of a sentence about it. */
const LIMIT_SAID: Record<ProfileNumberKey, string> = { employee_count: 'legfeljebb 1 000 000', yearly_revenue: `legfeljebb ${MAX_FORINT_DIGITS} számjegy` };

/** A whole number written with dots between its thousands: "1.000", "50.000.000". Not "0.500": that reads as a fraction. */
const DOTTED_THOUSANDS = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

/**
 * The form -> the business_profiles update. Only the filled fields go in; numbers may carry spaces or dots
 * as thousands separators ("50 000 000", "50.000.000"). A dot is one only with three digits after each ("1.000"), so
 * "1.5" is not read as 15. Anything else that is not a whole number is an error, and so is a number over its limit.
 */
export function profileUpdateFromForm(form: ProfileForm): { ok: true; update: Partial<ProfileLike> } | { ok: false; error: string } {
  const update: Partial<ProfileLike> = {};
  for (const f of PROFILE_FIELDS) {
    const raw = (form[f.key] ?? '').trim();
    if (!raw) continue;
    if (isProfileNumberKey(f.key)) {
      const spaceless = raw.replace(/\s/g, ''); // \s covers the no-break space too
      const digits = DOTTED_THOUSANDS.test(spaceless) ? spaceless.replace(/\./g, '') : spaceless;
      if (!/^\d+$/.test(digits)) return { ok: false, error: `${f.label}: egész számot adj meg.` };
      if (overLimit(digits, f.key)) return { ok: false, error: `${f.label}: ${LIMIT_SAID[f.key]}.` };
      (update as Record<string, unknown>)[f.key] = Number(digits);
    } else {
      (update as Record<string, unknown>)[f.key] = raw;
    }
  }
  return { ok: true, update };
}
