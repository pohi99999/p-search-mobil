import { formFromStatement, hasOperatingRow, parseWhole, reviewUpdates, statementFromProfile, statementTitle, warningText, type ReviewForm, type Statement } from '../statementReview';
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

describe('the operating result', () => {
  const read: Statement = { ...STATEMENT, operating_result: -1200000 };
  const save = (text: string, options: { operating?: boolean; clearEmpty?: boolean }) => {
    const r = reviewUpdates({ ...formFromStatement(read), operating: text }, read, NOW, options);
    return 'errors' in r ? r.errors : r.updates;
  };

  it('is a row only when there is one and the profile has the column', () => {
    expect(hasOperatingRow(read, { ...PROFILE, operating_result: null })).toBe(true);
    expect(hasOperatingRow(read, PROFILE)).toBe(false);
    expect(hasOperatingRow(STATEMENT, { ...PROFILE, operating_result: 5 })).toBe(false);
    expect(hasOperatingRow({ ...read, operating_result: null }, { ...PROFILE, operating_result: 5 })).toBe(false);
  });

  it('saves the corrected figure, a loss too, and nothing when the row is not there', () => {
    expect(save('-1 300 000', { operating: true })).toMatchObject({ operating_result: -1300000, raw_ocr_json: { operating_result: -1300000 } });
    expect(save('-1 300 000', {})).not.toHaveProperty('operating_result');
    expect(save('', { operating: true })).not.toHaveProperty('operating_result');
    expect(save('', { operating: true, clearEmpty: true })).toHaveProperty('operating_result', null);
    expect(save('sok', { operating: true })).toHaveProperty('operating');
  });

  it('alone it is something to save, but only when it is on the form', () => {
    const alone = { revenue: '', ebitda: '', equity: '', employees: '', year: '', operating: '5' };
    expect(reviewUpdates(alone, read, NOW, { operating: true })).toHaveProperty('updates.operating_result', 5);
    expect(reviewUpdates(alone, read, NOW)).toHaveProperty('errors.form');
  });

  it('the profile\'s own value is edited, not the last document\'s', () => {
    expect(statementFromProfile({ ...PROFILE, raw_ocr_json: read, operating_result: 7 } as BusinessProfile).operating_result).toBe(7);
    expect(statementFromProfile({ ...PROFILE, raw_ocr_json: read } as BusinessProfile).operating_result).toBeNull();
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
