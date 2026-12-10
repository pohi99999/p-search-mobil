import { readFileSync } from 'fs';
import { join } from 'path';
import { COMPANY_SIZE_LABELS, COUNTIES, LEGAL_FORM_LABELS } from '../eligibility';
import { callTextSource, ELIGIBILITY_QUESTIONS, fetchCallTexts } from '../eligibilityData';

const mockSelect = jest.fn();
const mockFrom = jest.fn((_table: string) => ({ select: mockSelect }));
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

  it('a failed read or an older database means that nothing is checked', async () => {
    mockSelect.mockResolvedValueOnce({ data: null, error: { message: 'relation does not exist' } });
    expect(await fetchCallTexts()).toEqual([]);
    mockSelect.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchCallTexts()).toEqual([]);
  });
});
