import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { GrantEligibility } from '../../lib/matchExclusion';
import type { BusinessProfile } from '../../types/database';
import CALLS from '../../lib/__tests__/fixtures/callTexts.json';
import { fetchMatchGrants } from '../../lib/eligibilityData';
import { usePlanEligibility } from '../usePlanEligibility';

const CODE = 'GINOP_PLUSZ-2.1.3-24';
const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=p&op=o&code=${code}`;
let mockTables: Record<string, () => Promise<{ data: unknown; error: unknown }>>;
const mockReads: [string, string, unknown?][] = [];
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: (columns: string) => {
        mockReads.push([table, columns]);
        const answer = mockTables[table]();
        return Object.assign(answer, {
          in: (column: string, ids: string[]) => {
            mockReads[mockReads.length - 1].push({ [column]: ids });
            return answer;
          },
        });
      },
    }),
  },
}));

const profile = (o: Partial<BusinessProfile>) => ({ id: 'b1', company_name: 'Minta Kft.', ...o }) as BusinessProfile;
const SMALL = profile({ yearly_revenue: 5000000 });
const ok = (data: unknown) => () => Promise.resolve({ data, error: null });
const PLANS = [{ match_id: 'm1' }, { match_id: null }, { match_id: 'm2' }, { match_id: 'm1' }];

type Check = (matchId: string | null) => GrantEligibility | null;
const seen = jest.fn((_check: Check) => undefined);
const check: Check = (matchId) => seen.mock.calls[seen.mock.calls.length - 1][0](matchId);
function Probe({ plans, who }: { plans: { match_id: string | null }[]; who: BusinessProfile | null }) {
  seen(usePlanEligibility(plans, who));
  return null;
}
async function show(plans: { match_id: string | null }[] = PLANS, who: BusinessProfile | null = SMALL) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Probe plans={plans} who={who} />);
  });
  return { again: (p: { match_id: string | null }[], w: BusinessProfile | null) => act(async () => tree.update(<Probe plans={p} who={w} />)) };
}

beforeEach(() => {
  mockReads.length = 0;
  seen.mockClear();
  mockTables = {
    grant_call_texts: ok(CALLS),
    grant_matches: ok([{ id: 'm1', grants: { source_url: link(CODE) } }, { id: 'm2', grants: { source_url: link('NEM_OLVASTUK-1') } }, { id: 'm3', grants: null }]),
  };
});

describe('usePlanEligibility', () => {
  it('a saved plan gets the reason its call rules the company out, from the profile as it is now', async () => {
    const { again } = await show();
    expect(check('m1')).toMatchObject({ verdict: 'excluded', call: { call_code: CODE } });
    expect(check('m1')!.text).toMatch(/^Kizáró ok: éves árbevétel/);
    await again(PLANS, profile({ yearly_revenue: 90000000 }));
    expect(check('m1')!.verdict).toBe('unknown');
  });

  it('asks for the grants of the plans only, once, and not again after a finished step', async () => {
    const { again } = await show();
    expect(mockReads.filter(([t]) => t === 'grant_matches')).toEqual([['grant_matches', 'id, grants(source_url)', { id: ['m1', 'm2'] }]]);
    await again([...PLANS], SMALL);
    expect(mockReads).toHaveLength(2);
    // The same matches in another order are the same matches: nothing is read again.
    await again([{ match_id: 'm2' }, { match_id: 'm1' }], SMALL);
    expect(mockReads).toHaveLength(2);
    await again([...PLANS, { match_id: 'm3' }], SMALL);
    expect(mockReads).toHaveLength(4);
  });

  it('says nothing about a call we have not read, a plan without a match or grant, and before the profile is there', async () => {
    const { again } = await show([...PLANS, { match_id: 'm3' }]);
    expect([check('m2'), check('m3'), check('m4'), check(null)]).toEqual([null, null, null, null]);
    await again(PLANS, null);
    expect(check('m1')).toBeNull();
  });

  it('a match whose grant is gone has no link', async () => {
    expect(Object.keys(await fetchMatchGrants(['m1', 'm2', 'm3']))).toEqual(['m1', 'm2']);
  });

  it('reads nothing without plans', async () => {
    await show([{ match_id: null }]);
    expect(mockReads).toEqual([]);
    expect(check('m1')).toBeNull();
  });

  it.each([
    ['the matches give an error', 'grant_matches', () => Promise.resolve({ data: null, error: { code: '42501' } })],
    ['the matches cannot be reached', 'grant_matches', () => Promise.reject(new Error('offline'))],
    ['a database before the migration', 'grant_call_texts', () => Promise.resolve({ data: null, error: { code: 'PGRST205' } })],
  ])('no check, and no crash: %s', async (_name, table, answer) => {
    mockTables[table] = answer;
    await show();
    expect(check('m1')).toBeNull();
  });

  it('a late answer for the earlier plans does not replace the newer one', async () => {
    let finishFirst!: (v: { data: unknown; error: null }) => void;
    mockTables.grant_matches = () => new Promise((resolve) => { finishFirst = resolve; });
    const { again } = await show([{ match_id: 'm9' }]);
    mockTables.grant_matches = ok([{ id: 'm1', grants: { source_url: link(CODE) } }]);
    await again([{ match_id: 'm1' }], SMALL);
    expect(check('m1')!.verdict).toBe('excluded');
    await act(async () => finishFirst({ data: [], error: null }));
    expect(check('m1')!.verdict).toBe('excluded');
  });
});
