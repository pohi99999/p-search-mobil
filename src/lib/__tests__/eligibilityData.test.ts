import { readFileSync } from 'fs';
import { join } from 'path';
import { COMPANY_SIZE_LABELS, COUNTIES, LEGAL_FORM_LABELS } from '../eligibility';
import { callTextSource, ELIGIBILITY_QUESTIONS, fetchCallTexts, parseAnswer, saveEligibilityAnswers } from '../eligibilityData';

const mockSelect = jest.fn();
const mockSaved = jest.fn();
/** Like PostgREST: the row comes back with the asked columns only. */
const mockAsked = (columns: string | undefined, { data, error }: { data: Record<string, unknown> | null; error: unknown }) => ({
  data: !data || !columns || columns === '*' ? data : Object.fromEntries(Object.entries(data).filter(([k]) => columns.split(/, ?/).includes(k))),
  error,
});
const mockUpdate = jest.fn((_values: object) => ({
  eq: (column: string, id: string) => ({ select: (columns?: string) => ({ single: async () => mockAsked(columns, await mockSaved(column, id)) }) }),
}));
const mockFrom = jest.fn((_table: string) => ({ select: mockSelect, update: mockUpdate }));
jest.mock('../supabase', () => ({ supabase: { from: (table: string) => mockFrom(table) } }));

const MIGRATION = readFileSync(join(__dirname, '..', '..', '..', 'supabase', 'migrations', '20261210180000_eligibility.sql'), 'utf8');
const question = (field: string) => ELIGIBILITY_QUESTIONS.find((q) => q.field === field)!;
/** The values a CHECK of the new profile column accepts. */
const accepted = (column: string) => [...MIGRATION.match(new RegExp(`${column} IN \\(([^)]*)\\)`))![1].matchAll(/'([^']*)'/g)].map((m) => m[1]);

describe('the questions', () => {
  it('ask for what the calls ask for', () => {
    expect(question('avg_headcount').question).toMatch(/átlagos statisztikai létszáma az utolsó lezárt üzleti évben/);
    expect(question('company_size').question).toMatch(/kapcsolt és partnervállalkozásaival együtt/);
    expect(question('project_county').question).toMatch(/Hol valósulna meg/);
    expect(question('operating_result').hint).toMatch(/Nem az EBITDA/);
    expect(question('operating_result').number).toEqual({ decimals: false, negative: true });
  });

  it('offer exactly the answers the database accepts', () => {
    const values = (field: string) => question(field).options.map((o) => o.value);
    expect(values('project_county')).toEqual([...COUNTIES]);
    expect(COUNTIES).toHaveLength(20);
    expect(accepted('project_county').sort()).toEqual([...COUNTIES].sort());
    expect(values('company_size')).toEqual(Object.keys(COMPANY_SIZE_LABELS));
    expect(accepted('company_size').sort()).toEqual(Object.keys(COMPANY_SIZE_LABELS).sort());
    expect(values('legal_form')).toEqual(Object.keys(LEGAL_FORM_LABELS));
    expect(accepted('legal_form').sort()).toEqual(Object.keys(LEGAL_FORM_LABELS).sort());
    expect(question('project_county').options.find((o) => o.value === 'Pest')?.label).toBe('Pest vármegye');
    expect(question('project_county').options[0]).toEqual({ value: 'Budapest', label: 'Budapest' });
    for (const q of ELIGIBILITY_QUESTIONS) expect(q.number === null).toBe(q.options.length > 0);
  });
});

describe('a typed answer', () => {
  const parsed = (field: string, texts: string[]) => texts.map((t) => parseAnswer(question(field), t));

  it('the average headcount may be a fraction, with a comma or a dot', () => {
    expect(parsed('avg_headcount', ['4,5', '4.5 fő', '0', '12 fő', '1.500', '1 500', ''])).toEqual([4.5, 4.5, 0, 12, 1500, 1500, null]);
    expect(parsed('avg_headcount', ['-1', '-1,5', 'sok', '4,5,6'])).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('closed years are whole, the operating result may be a loss', () => {
    expect(parsed('closed_years', ['3', '3 év', '0', ' '])).toEqual([3, 3, 0, null]);
    expect(parsed('closed_years', ['2,5', '-1'])).toEqual([undefined, undefined]);
    expect(parsed('operating_result', ['-1 200 000 Ft', '\u22125.000.000', '12 000 000', '1,5'])).toEqual([-1200000, -5000000, 12000000, undefined]);
  });

  it('a question with options has no number', () => {
    expect(parsed('company_size', ['3'])).toEqual([undefined]);
  });
});

describe('saving', () => {
  it('writes the given answers only, on the own profile, and gives the whole row back', async () => {
    mockSaved.mockResolvedValueOnce({ data: { id: 'b1', closed_years: 2, closed_years_on: '2026-12-10' }, error: null });
    expect(await saveEligibilityAnswers('b1', { closed_years: 2, company_size: null })).toEqual({ id: 'b1', closed_years: 2, closed_years_on: '2026-12-10' });
    expect(mockFrom).toHaveBeenLastCalledWith('business_profiles');
    expect(mockUpdate).toHaveBeenLastCalledWith({ closed_years: 2, company_size: null });
    expect(mockSaved).toHaveBeenLastCalledWith('id', 'b1');
  });

  it('a refused or lost write is null, never a success', async () => {
    mockSaved.mockResolvedValueOnce({ data: null, error: { code: 'PGRST204' } });
    expect(await saveEligibilityAnswers('b1', { closed_years: 2 })).toBeNull();
    mockSaved.mockRejectedValueOnce(new Error('offline'));
    expect(await saveEligibilityAnswers('b1', { closed_years: 2 })).toBeNull();
  });
});

it('says how old the text is', () => {
  expect(callTextSource({ document_date: '2026-12-02' })).toBe('A felhívás 2026. 12. 02-i szövege alapján');
});

describe('reading the rules', () => {
  it('gives the calls with their rules and sentences', async () => {
    mockSelect.mockResolvedValueOnce({ data: [{ call_code: 'X' }], error: null });
    expect(await fetchCallTexts()).toEqual([{ call_code: 'X' }]);
    expect(mockFrom).toHaveBeenCalledWith('grant_call_texts');
    const columns = mockSelect.mock.calls[0][0] as string;
    expect(columns).toMatch(/rules:grant_call_rules\([^)]*active, applies, min_value, accepted, refused, requirement, derived_note, undecided_note, quote, quote_page\)/);
    expect(columns).toMatch(/checks:grant_call_checks\(position, sentence, condition\)/);
  });

  it('a failed read is null, not "no rules"', async () => {
    mockSelect.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } });
    expect(await fetchCallTexts()).toBeNull();
    mockSelect.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchCallTexts()).toBeNull();
    mockSelect.mockResolvedValueOnce({ data: [], error: null });
    expect(await fetchCallTexts()).toEqual([]);
  });
});
