import { formFromStatement, parseWhole, reviewUpdates, statementTitle, warningText, type ReviewForm, type Statement } from '../statementReview';
import type { BusinessProfile } from '../../types/database';

// Round 12-10, B1. Made-up figures.
const NOW = new Date('2026-12-10T12:00:00Z');
const STATEMENT: Statement = {
  net_revenue: 7341000, ebitda: 905000, equity: -5127000, employee_count: 5, document_year: 2025,
  extraction_confidence: 'high', notes: null, document_type: 'balance_sheet', unit_factor: 1000, employee_count_printed: 4.5,
};
const PROFILE = { company_name: 'Minta Kft.', yearly_revenue: 7000000, raw_ocr_json: { document_year: 2025 } } as BusinessProfile;
const form = (over: Partial<ReviewForm> = {}): ReviewForm => ({ ...formFromStatement(STATEMENT), ...over });
const updatesOf = (f: ReviewForm) => {
  const r = reviewUpdates(f, STATEMENT, NOW);
  if ('errors' in r) throw new Error(JSON.stringify(r.errors));
  return r.updates;
};
const errorsOf = (f: ReviewForm) => {
  const r = reviewUpdates(f, STATEMENT, NOW);
  return 'errors' in r ? r.errors : null;
};

describe('parseWhole', () => {
  it.each([
    ['45 000 000', 45000000], ['45 000 000 Ft', 45000000], ['45.000.000', 45000000], ['-300', -300], ['−300', -300],
    ['5 fő', 5], ['0', 0], ['', null], ['   ', null], ['4,5', undefined], ['1.5', undefined], ['abc', undefined], ['12-15', undefined], ['Ft', null],
  ])('%j -> %p', (text, expected) => {
    expect(parseWhole(text)).toBe(expected);
  });
});

describe('reviewUpdates', () => {
  it('an untouched review saves exactly what was read', () => {
    expect(updatesOf(form())).toEqual({
      yearly_revenue: 7341000, net_revenue: null, ebitda: 905000, equity: -5127000, employee_count: 5,
      raw_ocr_json: STATEMENT,
    });
  });

  it('a correction is what gets saved, also in the stored statement', () => {
    const u = updatesOf(form({ revenue: '8 000 000', year: '2024' }));
    expect(u.yearly_revenue).toBe(8000000);
    expect(u.raw_ocr_json).toMatchObject({ net_revenue: 8000000, document_year: 2024, document_type: 'balance_sheet' });
  });

  it('an empty field changes nothing in the profile, and a zero is a value', () => {
    const u = updatesOf(form({ revenue: '', equity: ' ', employees: '', ebitda: '0' }));
    expect(Object.keys(u).sort()).toEqual(['ebitda', 'raw_ocr_json']);
    expect(u.ebitda).toBe(0);
    expect(updatesOf(form({ revenue: '0' })).yearly_revenue).toBe(0);
  });

  it('an empty EBITDA is not written either, and a headcount of zero is', () => {
    const u = updatesOf(form({ ebitda: '', employees: '0' }));
    expect(u).not.toHaveProperty('ebitda');
    expect(u.employee_count).toBe(0);
    expect(updatesOf(form({ revenue: '', ebitda: '', equity: '', employees: '0' }))).toMatchObject({ employee_count: 0 });
  });

  it('the limits: a headcount up to a million, a year from 1990', () => {
    expect(errorsOf(form({ employees: '1 000 000', year: '1990' }))).toBeNull();
    expect(Object.keys(errorsOf(form({ employees: '1 000 001' }))!)).toEqual(['employees']);
    expect(Object.keys(errorsOf(form({ year: '1989' }))!)).toEqual(['year']);
  });

  it('wrong fields are named and nothing is saved', () => {
    expect(Object.keys(errorsOf(form({ revenue: '-5', ebitda: 'sok', employees: '4,5', year: '25' }))!).sort()).toEqual(['ebitda', 'employees', 'revenue', 'year']);
    expect(Object.keys(errorsOf(form({ employees: '-1' }))!)).toEqual(['employees']);
    expect(Object.keys(errorsOf(form({ year: '2028' }))!)).toEqual(['year']);
    expect(errorsOf(form({ year: '2027' }))).toBeNull();
    expect(errorsOf(form({ year: '' }))).toBeNull();
  });

  it('a form with only the year has nothing to save', () => {
    expect(errorsOf(form({ revenue: '', ebitda: '', equity: '', employees: '' }))).toHaveProperty('form');
  });
});

describe('texts', () => {
  it('names the document', () => {
    expect(statementTitle(STATEMENT, 'Minta Kft.')).toBe('Éves beszámoló, 2025, Minta Kft.');
    expect(statementTitle({ ...STATEMENT, document_type: undefined, document_year: null }, null)).toBe('Feltöltött irat');
  });

  it('says the two companies, the two years, the unit and the printed headcount', () => {
    expect(warningText('other_company', STATEMENT, 'Másik Zrt.', PROFILE)!.text).toContain('szerepel: „Másik Zrt.”. A te céged: „Minta Kft.”. Csak');
    expect(warningText('older_year', { ...STATEMENT, document_year: 2023 }, null, PROFILE)!.text).toContain('(2023), mint amit korábban mentettél (2025)');
    expect(warningText('unit_converted', STATEMENT, null, PROFILE)!.text).toContain('ezer forintban');
    expect(warningText('unit_converted', { ...STATEMENT, unit_factor: 1000000 }, null, PROFILE)!.text).toContain('millió forintban');
    expect(warningText('headcount_rounded', STATEMENT, null, PROFILE)!.text).toContain((4.5).toLocaleString('hu-HU'));
  });

  it('only what we did ourselves is not serious; a code from a newer server is skipped', () => {
    const codes = ['other_company', 'older_year', 'ledger_over_statement', 'magnitude', 'unit_unknown', 'low_confidence', 'unit_converted', 'headcount_rounded'] as const;
    expect(codes.filter((c) => !warningText(c, STATEMENT, null, PROFILE)!.serious)).toEqual(['unit_converted', 'headcount_rounded']);
    expect(warningText('new_code' as never, STATEMENT, null, PROFILE)).toBeNull();
  });
});
