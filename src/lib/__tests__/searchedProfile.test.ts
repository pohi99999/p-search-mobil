import { readFileSync } from 'fs';
import { join } from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BusinessProfile } from '../../types/database';
import { fetchScoredKey, readSearched, resultsOutdated, SCORED_COLUMNS, scoredKey, searchedKeyOf, storeSearched } from '../searchedProfile';

const mockRow = jest.fn();
jest.mock('../supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => mockRow() }) }) }) } }));

const SCAN = '2026-12-20T10:00:00Z';
const AFTER = '2026-12-31T10:00:00Z';
const company = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  id: 'b1', user_id: 'u1', company_name: 'Példa Kft.', tax_number: '12345678-2-20', industry_code: '2562', employee_count: 12, yearly_revenue: 180000000,
  net_revenue: null, ebitda: null, equity: null, goals: 'CNC gép', created_at: SCAN, updated_at: SCAN, ...over,
});

describe('scoredKey', () => {
  it.each<[string, Partial<BusinessProfile>]>([
    ['name', { company_name: 'Más Kft.' }], ['TEÁOR', { industry_code: '3109' }], ['headcount', { employee_count: 13 }], ['revenue', { yearly_revenue: 1 }],
    ['EBITDA', { ebitda: 5 }], ['equity', { equity: 5 }], ['goals', { goals: 'Elektromos kisteherautó' }],
  ])('another %s is another key', (_name, over) => {
    expect(scoredKey(company(over))).not.toBe(scoredKey(company()));
  });

  it('what the scoring does not read is the same key: the quick check\'s answers, the tax number', () => {
    expect(scoredKey(company({ project_county: 'Zala', closed_years: 3, legal_form: 'kft' as never, tax_number: null, updated_at: AFTER }))).toBe(scoredKey(company()));
  });

  it('an empty text is "not given", and the one revenue counts whichever column holds it', () => {
    expect(scoredKey(company({ goals: '' }))).toBe(scoredKey(company({ goals: null })));
    expect(scoredKey(company({ yearly_revenue: null, net_revenue: 180000000 }))).toBe(scoredKey(company()));
  });

  it('holds nothing readable of the company', () => {
    expect(scoredKey(company())).toMatch(/^[0-9a-f]{1,8}$/);
  });

  it('reads the columns the server\'s scoring reads', () => {
    const server = readFileSync(join(__dirname, '../../../supabase/functions/_shared/matching.ts'), 'utf8');
    expect(server).toContain(`'id, ${SCORED_COLUMNS}'`);
    const text = server.slice(server.indexOf('export function buildProfileText'), server.indexOf("].join('\\n')"));
    expect([...text.matchAll(/profile\.(\w+)/g)].map((m) => m[1]).filter((v, i, all) => all.indexOf(v) === i).sort())
      .toEqual(SCORED_COLUMNS.split(', ').filter((c) => !/revenue/.test(c)).sort());
    expect(text).toContain('companyRevenue(profile)');
  });
});

describe('resultsOutdated', () => {
  const note = { scanAt: SCAN, key: scoredKey(company()) };
  it('with the search\'s own note: only what it read counts, not the time of the row', () => {
    expect(resultsOutdated(company({ updated_at: AFTER, project_county: 'Zala' }), SCAN, note)).toBe(false);
    expect(resultsOutdated(company({ updated_at: AFTER, goals: 'más' }), SCAN, note)).toBe(true);
    // Saved while the search ran: the row is older than the search's end, and still not what it read.
    expect(resultsOutdated(company({ updated_at: '2026-12-20T09:59:50Z', goals: 'más' }), SCAN, note)).toBe(true);
  });

  it('without it, or with an older search\'s, the two times decide', () => {
    for (const other of [null, { scanAt: '2026-12-01T00:00:00Z', key: 'x' }]) {
      expect(resultsOutdated(company({ updated_at: AFTER }), SCAN, other)).toBe(true);
      expect(resultsOutdated(company(), SCAN, other)).toBe(false);
    }
  });

  it('claims nothing before the note was read, without a company or without a search', () => {
    expect(resultsOutdated(company({ updated_at: AFTER }), SCAN, undefined)).toBe(false);
    expect(resultsOutdated(null, SCAN, null)).toBe(false);
    expect(resultsOutdated(company({ updated_at: AFTER }), null, null)).toBe(false);
  });
});

describe('the note on the device', () => {
  beforeEach(() => AsyncStorage.clear());
  it('comes back for its own company only; a broken one is none', async () => {
    await storeSearched('b1', { scanAt: SCAN, key: 'k' });
    expect(await readSearched('b1')).toEqual({ scanAt: SCAN, key: 'k' });
    expect(await readSearched('b2')).toBeNull();
    for (const raw of ['nope', '{"scanAt":1}', '[]']) {
      await AsyncStorage.setItem(searchedKeyOf('b1'), raw);
      expect(await readSearched('b1')).toBeNull();
    }
  });
});

it('the row a search reads gives the same key as the screen\'s; a failed read gives none', async () => {
  mockRow.mockResolvedValueOnce({ data: company(), error: null });
  expect(await fetchScoredKey('b1')).toBe(scoredKey(company()));
  mockRow.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
  expect(await fetchScoredKey('b1')).toBeNull();
  mockRow.mockRejectedValueOnce(new Error('offline'));
  expect(await fetchScoredKey('b1')).toBeNull();
});
