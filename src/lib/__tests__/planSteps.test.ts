import { stepStates } from '../planSteps';

const t = (...statuses: ('todo' | 'in_progress' | 'done')[]) => statuses.map((status) => ({ status }));

describe('stepStates (B) Idővonal, PR 4)', () => {
  it('the step in progress is the current one', () => {
    expect(stepStates(t('done', 'todo', 'in_progress', 'todo'))).toEqual(['done', 'todo', 'current', 'todo']);
  });

  it('with none in progress, the first step not done yet is the current one', () => {
    expect(stepStates(t('done', 'done', 'todo', 'todo'))).toEqual(['done', 'done', 'current', 'todo']);
    expect(stepStates(t('todo', 'done'))).toEqual(['current', 'done']);
  });

  it('all done: no current step; no steps: nothing', () => {
    expect(stepStates(t('done', 'done'))).toEqual(['done', 'done']);
    expect(stepStates([])).toEqual([]);
  });
});
