import { MAX_EMPLOYEES, MAX_FORINT_DIGITS, PROFILE_EXAMPLES, PROFILE_FIELDS, profileFieldLabel, companyFormNumber, companyNumberProblem, isProfileNumberKey, missingProfileFields, profileRevenue, profileUpdateFromForm } from '../profileCompleteness';
import { parseWhole, reviewUpdates, type ReviewForm, type Statement } from '../statementReview';

describe('profileCompleteness (card 431a496e)', () => {
  // Round 2026-12-29 (P5): the company form and the dialog before a plan asked the same fields under two names.
  it('one label and one example a field, and every example is a value its own field takes', () => {
    expect(PROFILE_FIELDS.map((f) => [f.key, f.label, f.placeholder])).toEqual([
      ['industry_code', 'Főtevékenység (TEÁOR)', 'pl. 62.01'],
      ['yearly_revenue', 'Éves árbevétel (Ft)', 'pl. 120\u00a0000\u00a0000'],
      ['employee_count', 'Alkalmazottak száma', 'pl. 8'],
      ['goals', 'Fejlesztési célok', 'pl. gépbeszerzés, zöldítés'],
    ]);
    for (const f of PROFILE_FIELDS) expect(profileFieldLabel(f.key)).toBe(f.label);
    // the number's groups are held together, so a narrow line does not break it in two
    expect(PROFILE_EXAMPLES.yearly_revenue).not.toMatch(/ /);
    expect(profileUpdateFromForm({ yearly_revenue: '120 000 000' })).toEqual({ ok: true, update: { yearly_revenue: 120000000 } });
    expect(profileUpdateFromForm(PROFILE_EXAMPLES)).toEqual({
      ok: true,
      update: { industry_code: '62.01', yearly_revenue: 120000000, employee_count: 8, goals: 'gépbeszerzés, zöldítés' },
    });
  });

  it("Péter's 2026-10-07 profile (only the name) misses all four key fields", () => {
    expect(missingProfileFields({ industry_code: '', employee_count: null, yearly_revenue: null, goals: '' }))
      .toEqual(['industry_code', 'yearly_revenue', 'employee_count', 'goals']);
  });

  it('a filled profile misses nothing; a zero is an answer, a negative number is not', () => {
    expect(missingProfileFields({ industry_code: '62.01', employee_count: 8, yearly_revenue: 50000000, goals: 'Digitalizáció' })).toEqual([]);
    expect(missingProfileFields({ industry_code: '62.01', employee_count: 0, yearly_revenue: 0, goals: 'x' })).toEqual([]);
    expect(missingProfileFields({ industry_code: '62.01', employee_count: -1, yearly_revenue: 50000000, goals: 'x' })).toEqual(['employee_count']);
    expect(profileUpdateFromForm({ employee_count: '0' })).toEqual({ ok: true, update: { employee_count: 0 } });
  });

  it('one revenue: the typed one first, the one read from a statement only when that is empty (round 12-10, B2)', () => {
    expect(profileRevenue({ yearly_revenue: 7, net_revenue: 9 })).toBe(7);
    expect(profileRevenue({ yearly_revenue: 0, net_revenue: 9 })).toBe(0);
    expect(profileRevenue({ yearly_revenue: null, net_revenue: 9 })).toBe(9);
    expect(profileRevenue({ yearly_revenue: null })).toBeNull();
    const p = { industry_code: '62.01', employee_count: 8, yearly_revenue: null, goals: 'x' };
    expect(missingProfileFields({ ...p, net_revenue: 9 })).toEqual([]);
    expect(missingProfileFields(p)).toEqual(['yearly_revenue']);
  });

  it('the form becomes an update with only the filled fields; thousands separators are accepted', () => {
    expect(profileUpdateFromForm({ industry_code: ' 62.01 ', yearly_revenue: '50 000 000', employee_count: '', goals: 'Új gyártósor' }))
      .toEqual({ ok: true, update: { industry_code: '62.01', yearly_revenue: 50000000, goals: 'Új gyártósor' } });
    expect(profileUpdateFromForm({ yearly_revenue: '50.000.000' })).toEqual({ ok: true, update: { yearly_revenue: 50000000 } });
  });

  it('a non-number in a number field is an error, nothing is saved', () => {
    const r = profileUpdateFromForm({ employee_count: 'nyolc' });
    expect(r.ok).toBe(false);
  });
});

// Card 7a7cfa69: 99999999999999999999 went through both forms and the save stopped at the database with a general
// error (the headcount is an integer column). The limits are the ones the statement review already had.
describe('the upper limits of the company numbers (card 7a7cfa69)', () => {
  const top = '9'.repeat(MAX_FORINT_DIGITS);

  it.each([
    ['employee_count', '0'], ['employee_count', '1000000'], ['employee_count', '1 000 000'], ['employee_count', '0001000000'],
    ['yearly_revenue', '0'], ['yearly_revenue', top], ['yearly_revenue', '999 999 999 999 999'], ['yearly_revenue', `000${top}`],
  ] as const)('%s %p is kept', (field, raw) => {
    expect(companyNumberProblem(raw, field)).toBeNull();
    expect(companyFormNumber(raw, field)).toBe(raw.replace(/\s/g, ''));
  });

  it.each([
    ['employee_count', '1000001'], ['employee_count', '1 000 001'], ['employee_count', '2147483648'], ['employee_count', '99999999999999999999'],
    ['yearly_revenue', `1${'0'.repeat(MAX_FORINT_DIGITS)}`], ['yearly_revenue', '9007199254740993'], ['yearly_revenue', '99999999999999999999'],
  ] as const)('%s %p is too large', (field, raw) => {
    expect(companyNumberProblem(raw, field)).toBe('tooLarge');
    expect(companyFormNumber(raw, field)).toBeNull();
  });

  it.each([['abc'], ['-5'], ['1,5'], ['1.5'], ['']])('%p is not a number, in either field', (raw) => {
    expect(companyNumberProblem(raw, 'employee_count')).toBe('notNumber');
    expect(companyNumberProblem(raw, 'yearly_revenue')).toBe('notNumber');
  });

  it('the number fields are the ones marked as numbers', () => {
    for (const f of PROFILE_FIELDS) expect(isProfileNumberKey(f.key)).toBe(f.numeric);
  });

  it('every number that is kept is one the app can hold exactly', () => {
    expect(MAX_EMPLOYEES).toBe(1000000);
    expect(Number.isSafeInteger(Number(top))).toBe(true);
    expect(MAX_EMPLOYEES).toBeLessThanOrEqual(2147483647);
  });

  it('the dialog before a plan refuses the same numbers and names the limit; at the limit it saves', () => {
    expect(profileUpdateFromForm({ employee_count: '1 000 001' })).toEqual({ ok: false, error: 'Alkalmazottak száma: legfeljebb 1 000 000.' });
    expect(profileUpdateFromForm({ employee_count: '99999999999999999999' })).toEqual({ ok: false, error: 'Alkalmazottak száma: legfeljebb 1 000 000.' });
    expect(profileUpdateFromForm({ yearly_revenue: '1.000.000.000.000.000' })).toEqual({ ok: false, error: 'Éves árbevétel (Ft): legfeljebb 15 számjegy.' });
    expect(profileUpdateFromForm({ employee_count: '1.000.000', yearly_revenue: '999.999.999.999.999' }))
      .toEqual({ ok: true, update: { employee_count: 1000000, yearly_revenue: 999999999999999 } });
  });

  it('the statement review keeps the same limits', () => {
    expect(parseWhole(top)).toBe(Number(top));
    expect(parseWhole(`1${'0'.repeat(MAX_FORINT_DIGITS)}`)).toBeUndefined();
    const form: ReviewForm = { revenue: '', operating: '', ebitda: '', equity: '', employees: String(MAX_EMPLOYEES), year: '' };
    expect('updates' in reviewUpdates(form, {} as Statement, new Date('2026-12-28'))).toBe(true);
    expect(reviewUpdates({ ...form, employees: String(MAX_EMPLOYEES + 1) }, {} as Statement, new Date('2026-12-28'))).toEqual({ errors: { employees: 'Csak egész számot írj, például 8.' } });
  });
});

// Card be9a29ea: people write the unit and the dots too. One rule for both forms, and nothing is guessed.
describe('a number as people write it, in both forms', () => {
  it.each([
    ['employee_count', '8 fő', 8], ['employee_count', '8fő', 8], ['employee_count', ' 12 FŐ ', 12], ['employee_count', '1.000 fő', 1000], ['employee_count', '8 fo\u030b', 8],
    ['yearly_revenue', '120.000.000', 120000000], ['yearly_revenue', '120000000 Ft', 120000000], ['yearly_revenue', '120 000 000 ft', 120000000],
    ['yearly_revenue', '120.000.000 HUF', 120000000], ['yearly_revenue', '120\u00a0000\u00a0000\u00a0forint', 120000000], ['yearly_revenue', '0 Ft', 0],
  ] as const)('%s %p is kept as %p', (field, raw, n) => {
    expect(Number(companyFormNumber(raw, field))).toBe(n);
    expect(profileUpdateFromForm({ [field]: raw })).toEqual({ ok: true, update: { [field]: n } });
  });

  it.each([
    ['120 M'], ['120 millió'], ['120 millió Ft'], ['120 M Ft'], ['120 mFt'], ['1.5'], ['1.5 fő'], ['1,5 Ft'], ['120.000 000 Ft'], ['fő'], ['Ft'], ['8 fő fő'], ['120 Ft Ft'],
    ['Ft 120'], ['8 fő 2'], ['5-8 fő'], ['nyolc'], ['~8'], ['1e6'],
  ])('%p is refused in both fields', (raw) => {
    for (const field of ['employee_count', 'yearly_revenue'] as const) {
      expect(companyNumberProblem(raw, field)).toBe('notNumber');
      expect(companyFormNumber(raw, field)).toBeNull();
      expect(profileUpdateFromForm({ [field]: raw }).ok).toBe(false);
    }
  });

  it('the unit of the other field is a number in the wrong field, not a unit', () => {
    expect(companyNumberProblem('120000 Ft', 'employee_count')).toBe('notNumber');
    expect(companyNumberProblem('8 fő', 'yearly_revenue')).toBe('notNumber');
  });
});

// Review of PR #437, note 1: the completion dialog removed every dot, so a headcount of "1.5" was saved as 15.
describe('a dot in a number of the completion dialog separates thousands, or the number is refused', () => {
  it.each([
    ['1.000', 1000], ['50.000', 50000], ['1.000.000', 1000000], ['12 000', 12000], ['12\u00a0000', 12000], ['007', 7], ['0', 0], ['999.999', 999999],
  ])('%p is kept as %p', (raw, n) => {
    expect(profileUpdateFromForm({ employee_count: raw })).toEqual({ ok: true, update: { employee_count: n } });
    expect(profileUpdateFromForm({ yearly_revenue: raw })).toEqual({ ok: true, update: { yearly_revenue: n } });
  });

  it.each([
    ['1.5'], ['1.50'], ['1.5000'], ['.5'], ['5.'], ['.'], ['1..000'], ['1.000.00'], ['1000.000'], ['1 000.000'], ['1.000 000'], ['1.000.'], ['.000'], ['1,5'], ['1.000,5'], ['-1.000'], ['0.500'], ['0.000'], ['00.500'], ['012.000'],
  ])('%p is refused, nothing is saved', (raw) => {
    expect(profileUpdateFromForm({ employee_count: raw })).toEqual({ ok: false, error: 'Alkalmazottak száma: egész számot adj meg.' });
    expect(profileUpdateFromForm({ yearly_revenue: raw, goals: 'x' })).toEqual({ ok: false, error: 'Éves árbevétel (Ft): egész számot adj meg.' });
  });

  it('the limits count the number, not its dots', () => {
    expect(profileUpdateFromForm({ employee_count: '1.000.001' })).toEqual({ ok: false, error: 'Alkalmazottak száma: legfeljebb 1 000 000.' });
    expect(profileUpdateFromForm({ yearly_revenue: '1.000.000.000.000.000' })).toEqual({ ok: false, error: `Éves árbevétel (Ft): legfeljebb ${MAX_FORINT_DIGITS} számjegy.` });
    expect(profileUpdateFromForm({ yearly_revenue: '999.999.999.999.999' })).toEqual({ ok: true, update: { yearly_revenue: 999999999999999 } });
    expect(profileUpdateFromForm({ yearly_revenue: '50.000.000' })).toEqual({ ok: true, update: { yearly_revenue: 50000000 } });
  });
});
