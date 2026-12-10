import { readFileSync } from 'fs';
import { join } from 'path';
import type { CallText } from '../eligibility';
import { storedAsExcluded, withAwaiting } from '../awaitingScore';
import { withoutWeakMatches } from '../matchVisibility';

const CALLS: CallText[] = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'callTexts.json'), 'utf8'));
const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?op=o&code=${encodeURIComponent(code)}`;
const row = (over: object = {}) => ({
  id: 'm', match_score: 0, match_reasoning: 'Kizáró ok: cégméret (…)', exclusion_reason: null as string | null,
  grants: { source_url: link('GINOP_PLUSZ-2.1.3-24'), amount_max: 1 }, ...over,
});

describe('a grant the last search excluded', () => {
  it('is recognised by its 0 points and the stored reason together', () => {
    expect(storedAsExcluded(row())).toBe(true);
    expect(storedAsExcluded(row({ match_score: 72 }))).toBe(false);
    expect(storedAsExcluded(row({ match_reasoning: 'Nem illik.' }))).toBe(false);
    expect(storedAsExcluded(row({ match_reasoning: null }))).toBe(false);
  });

  it('once nothing excludes it, it stays on the list and waits for its score', () => {
    const rows = withAwaiting([row()], CALLS);
    expect(rows[0].awaits_score).toBe(true);
    expect(withoutWeakMatches(rows, new Set())).toHaveLength(1);
  });

  it('still excluded, really weak, or without the rules to check it again: no mark', () => {
    expect(withAwaiting([row({ exclusion_reason: 'Kizáró ok: …' })], CALLS)[0].awaits_score).toBeUndefined();
    const weak = withAwaiting([row({ match_score: 30, match_reasoning: 'Gyenge.' })], CALLS);
    expect(weak[0].awaits_score).toBeUndefined();
    expect(withoutWeakMatches(weak, new Set())).toEqual([]);
    expect(withoutWeakMatches(withAwaiting([row()], []), new Set())).toEqual([]);
    expect(withAwaiting([row({ grants: null })], CALLS)[0].awaits_score).toBeUndefined();
  });

  it('the stored text starts as the server writes it', () => {
    const server = readFileSync(join(__dirname, '../../../supabase/functions/_shared/eligibility.ts'), 'utf8');
    expect(server).toContain('Kizáró ok: ');
  });
});
