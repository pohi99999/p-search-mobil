// Card b560b412 (owner decision 12-24): which open calls a company can apply to. The list and the home screen's number use the
// scoring's own rule; the cases of the rule itself are in supabase/functions/_shared/candidate-filter.test.ts.
import { readFileSync } from 'fs';
import { join } from 'path';
import { candidateVerdict, isSmeCandidate } from '../candidateFilter';

const root = join(__dirname, '..', '..', '..');
type Call = { title: string; eligibility_criteria: string };
const calls: Call[] = JSON.parse(readFileSync(join(__dirname, 'fixtures/openCalls20261224.json'), 'utf8'));

it('the server has the same file', () => {
  expect(readFileSync(join(root, 'src/lib/candidateFilter.ts'), 'utf8')).toBe(readFileSync(join(root, 'supabase/functions/_shared/candidate-filter.ts'), 'utf8'));
});

it('the 55 open calls of 2026-12-24: 28 for companies, 27 not', () => {
  const count: Record<string, number> = {};
  for (const c of calls) {
    const v = candidateVerdict(c);
    const key = v.keep ? 'companies' : v.reason;
    count[key] = (count[key] ?? 0) + 1;
  }
  expect(count).toEqual({ companies: 28, public_only: 14, technical_frame: 11, not_financial: 2 });
});

it('a call moves to the other part when the source changes who it is for', () => {
  const company = calls.find(isSmeCandidate)!;
  expect(isSmeCandidate({ ...company, eligibility_criteria: 'non-profit szervezet államháztartáson belül' })).toBe(false);
  const state = calls.find((c) => { const v = candidateVerdict(c); return !v.keep && v.reason === 'public_only'; })!;
  expect(isSmeCandidate({ ...state, eligibility_criteria: `${state.eligibility_criteria}, kisvállalkozás` })).toBe(true);
});
