// Round 12-31 (Ellenőr 15471): the wiring of companyCall.ts: the full list's "other calls" set and the home's number
// must both follow companyCall.ts, on the same rows.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useAllGrants, type AllGrants } from '../useAllGrants';
import { fetchGrantFreshness } from '../../lib/grantFreshness';

const ROWS = [
  { id: 'rail', title: 'Vasút (kitalált)', eligibility_criteria: 'non-profit szervezet államháztartáson kívül, egyéb vállalkozás, non-profit szervezet államháztartáson belül, vállalkozás', amount_min: 1, amount_max: 2 },
  { id: 'sme', title: 'Kkv (kitalált)', eligibility_criteria: 'Mikrovállalkozás, non-profit szervezet államháztartáson belül', amount_min: 1, amount_max: 2 },
  { id: 'firm', title: 'Cég (kitalált)', eligibility_criteria: 'vállalkozás', amount_min: 1, amount_max: 2 },
  { id: 'public', title: 'Állami (kitalált)', eligibility_criteria: 'non-profit szervezet államháztartáson belül', amount_min: 1, amount_max: 2 },
];

jest.mock('../../lib/grantWindows', () => ({ fetchGrantWindows: () => Promise.resolve([]) }));
jest.mock('../../lib/withWindows', () => ({ withWindows: (g: unknown) => g }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('../../lib/supabase', () => {
  const chain = (table: string) => {
    const result = () => ({ data: table === 'grants' ? ROWS : [], error: null });
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'or', 'is', 'order', 'limit', 'eq', 'not', 'gte']) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve({ data: { updated_at: '2026-12-31T10:00:00Z', checked_at: '2026-12-31T10:00:00Z' }, error: null });
    q.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, no);
    return q;
  };
  return { supabase: { from: chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});

it('list and home number follow the same company rule', async () => {
  let state!: AllGrants;
  const Probe = () => { state = useAllGrants(); return null; };
  await act(async () => { renderer.create(<Probe />); });
  expect([...state.others].sort()).toEqual(['public', 'rail']);
  const fresh = await fetchGrantFreshness(new Date(2026, 11, 31, 12));
  expect(fresh?.openCount).toBe(2);
});
