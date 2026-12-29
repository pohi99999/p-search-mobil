import { nextPlanStep, nextPlanStepSpoken } from '../nextPlanStep';
import type { ActionPlan, ActionTask } from '../../types/database';
import type { MatchWithGrant } from '../../hooks/useHomeData';

// Round 2026-12-29 (P3): the step to do next, on the home screen. Only invented data.
const NOW = new Date(2026, 11, 29, 10);

const plan = (id: string, match_id: string | null): ActionPlan =>
  ({ id, business_profile_id: 'bp', match_id, title: `Terv ${id}`, ai_context: {}, created_at: '', updated_at: '' });
const task = (id: string, plan_id: string, order_index: number, status: ActionTask['status'], due_date: string | null = null, title = `Lépés ${id}`): ActionTask =>
  ({ id, plan_id, title, description: null, status, order_index, due_date, created_at: '', updated_at: '' });
const match = (id: string, title: string, deadline: string | null = '2027-03-01T10:00:00Z'): MatchWithGrant =>
  ({ id, grant_id: `g-${id}`, match_score: 80, grants: { id: `g-${id}`, title, deadline } } as unknown as MatchWithGrant);

describe('nextPlanStep', () => {
  it('no plan, no card; a plan with every step done neither', () => {
    expect(nextPlanStep([], {}, [match('m1', 'Kiírás')], NOW)).toBeNull();
    expect(nextPlanStep([plan('p1', 'm1')], {}, [match('m1', 'Kiírás')], NOW)).toBeNull();
    expect(nextPlanStep([plan('p1', 'm1')], { p1: [] }, [match('m1', 'Kiírás')], NOW)).toBeNull();
    expect(nextPlanStep([plan('p1', 'm1')], { p1: [task('a', 'p1', 0, 'done'), task('b', 'p1', 1, 'done')] }, [match('m1', 'Kiírás')], NOW)).toBeNull();
  });

  it('the first step not done, with its day as the plan screen writes it, the grant and the counts', () => {
    const tasks = { p1: [task('a', 'p1', 0, 'done', '2027-01-02'), task('b', 'p1', 1, 'todo', '2027-01-04', 'Kérj be három árajánlatot'), task('c', 'p1', 2, 'todo', '2027-01-20')] };
    expect(nextPlanStep([plan('p1', 'm1')], tasks, [match('m1', 'Eszközbeszerzési kiírás')], NOW)).toEqual({
      matchId: 'm1',
      deadline: '2027-03-01T10:00:00Z',
      grantTitle: 'Eszközbeszerzési kiírás',
      step: 'Kérj be három árajánlatot',
      due: { tone: 'soon', label: 'Határidő: 2027. 01. 04. (még 6 nap)' },
      left: 2,
      total: 3,
    });
  });

  it('ticking the step brings the one after it; a step in progress is still to do', () => {
    const steps = [task('a', 'p1', 0, 'todo', '2027-01-02'), task('b', 'p1', 1, 'in_progress', '2027-01-04'), task('c', 'p1', 2, 'todo', '2027-01-20')];
    const at = (done: string[]) => nextPlanStep([plan('p1', 'm1')], { p1: steps.map((t) => (done.includes(t.id) ? { ...t, status: 'done' as const } : t)) }, [match('m1', 'K')], NOW);
    expect([at([])?.step, at([])?.left]).toEqual(['Lépés a', 3]);
    expect([at(['a'])?.step, at(['a'])?.left]).toEqual(['Lépés b', 2]);
    expect([at(['a', 'b'])?.step, at(['a', 'b'])?.left]).toEqual(['Lépés c', 1]);
    expect(at(['a', 'b', 'c'])).toBeNull();
  });

  it('a late step says so, a step due today says today, a step without a day has no day', () => {
    const one = (due: string | null) => nextPlanStep([plan('p1', 'm1')], { p1: [task('a', 'p1', 0, 'todo', due)] }, [match('m1', 'K')], NOW)?.due;
    expect(one('2026-12-20')).toEqual({ tone: 'expired', label: 'Lejárt: 2026. 12. 20.' });
    expect(one('2026-12-29')).toEqual({ tone: 'soon', label: 'Határidő: 2026. 12. 29. (ma)' });
    expect(one('2027-02-28')).toEqual({ tone: 'normal', label: 'Határidő: 2027. 02. 28. (még 61 nap)' });
    expect(one(null)).toBeNull();
  });

  it('of several plans the step with the earliest day; one without a day comes after every dated one; equal: the plan read first', () => {
    const matches = [match('m1', 'Első'), match('m2', 'Második'), match('m3', 'Harmadik')];
    const plans = [plan('p1', 'm1'), plan('p2', 'm2'), plan('p3', 'm3')];
    const pick = (d1: string | null, d2: string | null, d3: string | null) => nextPlanStep(plans, {
      p1: [task('a', 'p1', 0, 'todo', d1)], p2: [task('b', 'p2', 0, 'todo', d2)], p3: [task('c', 'p3', 0, 'todo', d3)],
    }, matches, NOW)?.grantTitle;
    expect(pick('2027-01-20', '2027-01-05', '2027-01-10')).toBe('Második');
    expect(pick(null, '2027-02-05', null)).toBe('Második');
    expect(pick(null, null, '2026-12-01')).toBe('Harmadik');
    expect(pick('2027-01-05', '2027-01-05', '2027-01-05')).toBe('Első');
    expect(pick(null, null, null)).toBe('Első');
  });

  it('not a plan of a grant that is off the list, of one whose deadline has passed, or of no grant', () => {
    const tasks = { p1: [task('a', 'p1', 0, 'todo', '2027-01-02')], p2: [task('b', 'p2', 0, 'todo', '2027-01-09')] };
    const plans = [plan('p1', 'm1'), plan('p2', 'm2')];
    // m1 is not on the list (hidden, or of an earlier search): the other plan's step is shown
    expect(nextPlanStep(plans, tasks, [match('m2', 'Második')], NOW)?.grantTitle).toBe('Második');
    // m1's deadline passed yesterday
    expect(nextPlanStep(plans, tasks, [match('m1', 'Első', '2026-12-28T10:00:00Z'), match('m2', 'Második')], NOW)?.grantTitle).toBe('Második');
    expect(nextPlanStep(plans, tasks, [match('m1', 'Első', '2026-12-28T10:00:00Z')], NOW)).toBeNull();
    // a grant without a known deadline is not a closed one
    expect(nextPlanStep(plans, tasks, [match('m1', 'Első', null)], NOW)?.deadline).toBeNull();
    expect(nextPlanStep([plan('p0', null)], { p0: [task('z', 'p0', 0, 'todo')] }, [match('m1', 'Első')], NOW)).toBeNull();
    expect(nextPlanStep(plans, tasks, [], NOW)).toBeNull();
  });

  it('what the screen reader hears: the step, its day, the grant, and what a press does, each once with one full stop', () => {
    const next = nextPlanStep([plan('p1', 'm1')], { p1: [task('a', 'p1', 0, 'todo', '2027-01-04', 'Kérj be három árajánlatot.')] }, [match('m1', 'Eszközbeszerzés')], NOW)!;
    expect(nextPlanStepSpoken(next)).toBe('Következő teendőd: Kérj be három árajánlatot. Határidő: 2027. 01. 04. (még 6 nap). Eszközbeszerzés. Megnyitás az akciótervben.');
    expect(nextPlanStepSpoken({ ...next, due: null })).toBe('Következő teendőd: Kérj be három árajánlatot. Eszközbeszerzés. Megnyitás az akciótervben.');
  });
});
