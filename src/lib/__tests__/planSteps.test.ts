import { helpQuestion, stepStates } from '../planSteps';

const t = (...statuses: ('todo' | 'in_progress' | 'done')[]) => statuses.map((status) => ({ status }));

describe('stepStates (B) Idővonal, PR 4)', () => {
  it('the step in progress is the current one', () => {
    expect(stepStates(t('done', 'todo', 'in_progress', 'todo'))).toEqual(['done', 'todo', 'current', 'todo']);
  });

  it('with none in progress, the first step not done yet is the current one', () => {
    expect(stepStates(t('done', 'done', 'todo', 'todo'))).toEqual(['done', 'done', 'current', 'todo']);
    expect(stepStates(t('todo', 'done'))).toEqual(['current', 'done']);
  });

  // Marveen 10686: the old "Elkezd" could start several steps; none of them may look like a step still ahead.
  it('every step stored in progress is a current one, not only the first', () => {
    expect(stepStates(t('in_progress', 'todo', 'in_progress', 'done'))).toEqual(['current', 'todo', 'current', 'done']);
  });

  it('all done: no current step; no steps: nothing', () => {
    expect(stepStates(t('done', 'done'))).toEqual(['done', 'done']);
    expect(stepStates([])).toEqual([]);
  });
});

describe('helpQuestion', () => {
  it.each([
    ['Iratok összegyűjtése', '„Iratok összegyűjtése”?'],
    ['Iratok összegyűjtése.', '„Iratok összegyűjtése”?'],
    ['Megvan minden irat?', '„Megvan minden irat”?'],
    ['Iratok összegyűjtése... ', '„Iratok összegyűjtése”?'],
    ['Beadás (e-papír)', '„Beadás (e-papír)”?'],
    ['1. kör: iratok', '„1. kör: iratok”?'],
  ])('"%s" stands in quotes, with exactly one mark at the end', (title, end) => {
    expect(helpQuestion(title)).toBe(`Hogyan kezdjek hozzá ehhez a lépéshez: ${end}`);
  });
});
