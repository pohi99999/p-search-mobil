import { differingStatementRevenue, formFromStatement, hasFinancials, hasOperatingRow, parseWhole, reviewUpdates, statementFromProfile, statementTitle, warningText, type ReviewForm, type Statement } from '../statementReview';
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

describe('the operating result', () => {
  const read: Statement = { ...STATEMENT, operating_result: -1200000 };
  const save = (text: string, options: Parameters<typeof reviewUpdates>[3]) => {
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
    expect(save('', { operating: true, edited: PROFILE })).toHaveProperty('operating_result', null);
    expect(save('', { edited: PROFILE })).not.toHaveProperty('operating_result');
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

// Marveen 11382: the typed revenue stood above "Melyik évről szól", as if the statement said it.
describe('differingStatementRevenue', () => {
  const of = (o: object) => differingStatementRevenue({ company_name: 'X', yearly_revenue: 8000000, net_revenue: null, raw_ocr_json: null, ...o } as unknown as BusinessProfile);
  it.each([
    ['read by the older app', { net_revenue: 7650000, raw_ocr_json: { net_revenue: 7650000 } }, { value: 7650000, from: 'A beszámolóból' }],
    ['typed into the company form after the save', { raw_ocr_json: { net_revenue: 7650000 } }, { value: 7650000, from: 'A beszámolóból' }],
    ['only the column', { net_revenue: 7650000 }, { value: 7650000, from: 'A beszámolóból' }],
    ['a ledger', { raw_ocr_json: { net_revenue: 7650000, document_type: 'general_ledger' } }, { value: 7650000, from: 'A főkönyvi kivonatból' }],
    ['an annual report, as the review saves it', { raw_ocr_json: { net_revenue: 7650000, document_type: 'balance_sheet' } }, { value: 7650000, from: 'A beszámolóból' }],
    ['the column of an older save next to the statement: the statement speaks', { net_revenue: 6000000, raw_ocr_json: { net_revenue: 7650000 } }, { value: 7650000, from: 'A beszámolóból' }],
    ['zero in the statement', { raw_ocr_json: { net_revenue: 0 } }, { value: 0, from: 'A beszámolóból' }],
    ['the same', { net_revenue: 8000000, raw_ocr_json: { net_revenue: 8000000 } }, null],
    ['no own revenue: the statement one is shown anyway', { yearly_revenue: null, net_revenue: 7650000, raw_ocr_json: { net_revenue: 7650000 } }, null],
    ['no revenue in the statement', { raw_ocr_json: { net_revenue: null } }, null],
    ['no statement', {}, null],
  ])('%s', (_name, o, expected) => {
    expect(of(o)).toEqual(expected);
  });
});

// From the verifier's own tests of #357 (Ellenőr 11353): mutants Q08-Q10, Q12 and Q17 survived ours.
describe('a profile edited or shown', () => {
  const prof = (o: object = {}) =>
    ({ id: 'b', user_id: 'u', company_name: 'X', employee_count: null, yearly_revenue: null, net_revenue: null, ebitda: null, equity: null, raw_ocr_json: null, ...o }) as unknown as BusinessProfile;
  const stmt = (): Statement => ({ net_revenue: 45000000, ebitda: 5200000, equity: 12800000, employee_count: 5, document_year: 2025, extraction_confidence: 'high', notes: null });

  describe('edit mode: an emptied field removes the figure', () => {
    const edit = (form: Parameters<typeof reviewUpdates>[0], p: BusinessProfile = prof({ raw_ocr_json: stmt() })) => reviewUpdates(form, statementFromProfile(p), NOW, { edited: p });
    it('everything empty is allowed and writes the four nulls and no net_revenue', () => {
      const r = edit({ revenue: '', ebitda: '', equity: '', employees: '', year: '' }) as { updates: Record<string, unknown> };
      expect(r.updates).toMatchObject({ yearly_revenue: null, net_revenue: null, ebitda: null, equity: null, employee_count: null });
      expect(r.updates.raw_ocr_json).toEqual({ ...stmt(), document_year: null });
    });
    it('one emptied field only removes that one; the others are written as typed', () => {
      const r = edit({ revenue: '180 000 000', ebitda: '', equity: '5 127 000', employees: '12', year: '2025' }) as { updates: Record<string, unknown> };
      expect(r.updates).toMatchObject({ yearly_revenue: 180000000, net_revenue: null, ebitda: null, equity: 5127000, employee_count: 12 });
    });
    it('errors still stop an edit', () => {
      expect('errors' in edit({ revenue: 'abc', ebitda: '', equity: '', employees: '', year: '' })).toBe(true);
      expect('errors' in edit({ revenue: '', ebitda: '', equity: '', employees: '', year: '1800' })).toBe(true);
    });
    it('the saved statement keeps its type and notes (so the server keeps protecting an annual report)', () => {
      const p = prof({ yearly_revenue: 5, ebitda: 1, equity: 2, employee_count: 3, raw_ocr_json: { document_type: 'balance_sheet', document_year: 2025, notes: 'x', extraction_confidence: 'high' } });
      const r = edit(formFromStatement(statementFromProfile(p)), p) as { updates: { raw_ocr_json: Record<string, unknown> } };
      expect(r.updates.raw_ocr_json).toEqual({ document_type: 'balance_sheet', document_year: 2025, notes: 'x', extraction_confidence: 'high' });
    });
    // Marveen 11604: the profile's figures were written over the statement's.
    it.each([
      ['every figure the statement held stays, the year is corrected', { yearly_revenue: 8000000, net_revenue: 7650000, ebitda: 9, raw_ocr_json: { net_revenue: 7650000, ebitda: 1, equity: 2, employee_count: 3, operating_result: 4, document_year: 2025 } }, { year: '2024' },
        { net_revenue: 7650000, ebitda: 1, equity: 2, employee_count: 3, operating_result: 4, document_year: 2024 }],
      ['a revenue only the column held is kept, because the save empties the column', { yearly_revenue: 8000000, net_revenue: 7650000 }, {}, { net_revenue: 7650000, document_year: null }],
      ['the statement wins over the column', { yearly_revenue: 8000000, net_revenue: 6000000, raw_ocr_json: { net_revenue: 7650000 } }, {}, { net_revenue: 7650000, document_year: null }],
      ['a zero is a figure', { yearly_revenue: 8000000, net_revenue: 5, raw_ocr_json: { net_revenue: 0 } }, {}, { net_revenue: 0, document_year: null }],
      ['a zero only the column held is a figure too', { yearly_revenue: 8000000, net_revenue: 0 }, {}, { net_revenue: 0, document_year: null }],
      ['a year without a statement is stored, the typed figures are not a statement', { yearly_revenue: 8000000 }, { year: '2025' }, { document_year: 2025 }],
      ['a year taken out of a statement without a revenue is taken out', { yearly_revenue: 8000000, raw_ocr_json: { net_revenue: null, ebitda: 1, document_year: 2025 } }, { year: '' }, { net_revenue: null, ebitda: 1, document_year: null }],
      ['no statement and no year: nothing is made up', { yearly_revenue: 8000000 }, {}, undefined],
    ])('%s', (_name, o, typed, expected) => {
      const p = prof(o);
      const r = edit({ ...formFromStatement(statementFromProfile(p)), ...typed }, p);
      if ('errors' in r) throw new Error(JSON.stringify(r.errors));
      expect(r.updates.raw_ocr_json).toEqual(expected);
      expect(r.updates).toMatchObject({ yearly_revenue: 8000000, net_revenue: null });
      expect('raw_ocr_json' in r.updates).toBe(expected !== undefined);
      expect(differingStatementRevenue({ ...p, ...r.updates } as BusinessProfile)).toEqual(differingStatementRevenue(p));
    });
  });

  describe('the card exists for a financial figure only', () => {
    it('hasFinancials / statementFromProfile', () => {
      expect(hasFinancials(prof({ employee_count: 12 }))).toBe(false);
      expect(hasFinancials(prof({ yearly_revenue: 5 }))).toBe(true);
      expect(hasFinancials(prof({ net_revenue: 5 }))).toBe(true);
      expect(hasFinancials(prof({ ebitda: 0 }))).toBe(true);
      expect(hasFinancials(prof({ equity: -10 }))).toBe(true);
      expect(hasFinancials(prof({ yearly_revenue: 0, ebitda: 0, equity: 0, employee_count: 0 }))).toBe(true);
      const s = statementFromProfile(prof({ yearly_revenue: null, net_revenue: 9, ebitda: 2, equity: 3, employee_count: 4, raw_ocr_json: { document_year: 2024 } }));
      expect([s.net_revenue, s.ebitda, s.equity, s.employee_count, s.document_year]).toEqual([9, 2, 3, 4, 2024]);
      const t = statementFromProfile(prof({ yearly_revenue: 7, net_revenue: 9, raw_ocr_json: { net_revenue: 123456 } }));
      expect(t.net_revenue).toBe(7);
      expect(statementFromProfile(prof()).document_year).toBe(null);
    });
  });
});
