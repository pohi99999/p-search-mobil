import { readFileSync } from 'fs';
import { join } from 'path';
import { resetCallTextsForTest } from '../callTexts';
import { exclusionReasonOfMatch } from '../matchExclusionReason';
import { supabase } from '../supabase';
import type { BusinessProfile } from '../../types/database';

jest.mock('../supabase', () => ({ supabase: { from: jest.fn() } }));
const CALLS = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'callTexts.json'), 'utf8'));
const STORED = 'Kizáró ok: a megvalósítás helye (…)';
const row = (over: object = {}) => ({
  match_score: 80, match_reasoning: 'Illik.',
  grants: { source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=KEHOP_PLUSZ-5.1.0-26' }, ...over,
});
const company = (project_county: string) => ({ id: 'b', company_name: 'Minta', employee_count: 3, yearly_revenue: 1, project_county }) as BusinessProfile;

const eq = jest.fn();
function database(match: object, calls: object) {
  eq.mockReset().mockReturnValue({ maybeSingle: async () => match });
  (supabase.from as jest.Mock).mockImplementation((t: string) => ({ select: () => (t === 'grant_call_texts' ? Promise.resolve(calls) : { eq }) }));
}
const RULES = { data: CALLS, error: null };
const NO_TABLE = { data: null, error: { message: 'no such table' } };

describe('why a match is ruled out, from its id alone', () => {
  beforeEach(() => resetCallTextsForTest());

  it('the reason with the day of its source, from the profile as it is now', async () => {
    database({ data: row(), error: null }, RULES);
    const reason = await exclusionReasonOfMatch('m1', company('Zala'));
    expect(reason).toMatch(/^Kizáró ok: a megvalósítás helye .+Zala\)\. A felhívás 2026\. 10\. 27-i szövege alapján\.$/);
    expect(eq).toHaveBeenCalledWith('id', 'm1');
  });

  it('corrected since the last search: nothing to say, whatever was stored', async () => {
    database({ data: row({ match_score: 0, match_reasoning: STORED }), error: null }, RULES);
    expect(await exclusionReasonOfMatch('m1', company('Heves'))).toBeNull();
  });

  it('without the rules the stored reason stands; a stored AI text is not a reason', async () => {
    database({ data: row({ match_score: 0, match_reasoning: STORED }), error: null }, NO_TABLE);
    expect(await exclusionReasonOfMatch('m1', company('Zala'))).toBe(STORED);
    database({ data: row(), error: null }, NO_TABLE);
    expect(await exclusionReasonOfMatch('m1', company('Zala'))).toBeNull();
  });

  it('a failed read, a missing match, a thrown error: null', async () => {
    database({ data: null, error: { message: 'x' } }, RULES);
    expect(await exclusionReasonOfMatch('m1', company('Zala'))).toBeNull();
    database({ data: null, error: null }, RULES);
    expect(await exclusionReasonOfMatch('m1', company('Zala'))).toBeNull();
    (supabase.from as jest.Mock).mockImplementation(() => { throw new Error('offline'); });
    expect(await exclusionReasonOfMatch('m1', company('Zala'))).toBeNull();
  });
});
