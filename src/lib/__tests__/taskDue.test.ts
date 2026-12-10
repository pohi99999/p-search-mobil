import { formatTaskDue, sortTasksByDue } from '../taskDue';

// Round 12-09 (3): the step's due date (action_tasks.due_date, "YYYY-MM-DD").
const NOW = new Date(2026, 11, 5, 15, 0); // 2026-12-05 15:00, device time

describe('formatTaskDue', () => {
  it('gives no pill without a due date', () => {
    expect(formatTaskDue(null, false, NOW)).toBeNull();
    expect(formatTaskDue(undefined, false, NOW)).toBeNull();
    expect(formatTaskDue('nem dátum', false, NOW)).toBeNull();
  });

  it('counts calendar days to the due day: soon under 14, normal from 14', () => {
    expect(formatTaskDue('2026-12-20', false, NOW)).toEqual({ tone: 'normal', label: 'Határidő: 2026. 12. 20. (még 15 nap)' });
    expect(formatTaskDue('2026-12-18', false, NOW)).toEqual({ tone: 'soon', label: 'Határidő: 2026. 12. 18. (még 13 nap)' });
    expect(formatTaskDue('2026-12-19', false, NOW)).toEqual({ tone: 'normal', label: 'Határidő: 2026. 12. 19. (még 14 nap)' });
    expect(formatTaskDue('2026-12-05', false, NOW)).toEqual({ tone: 'soon', label: 'Határidő: 2026. 12. 05. (ma)' });
  });

  it('marks a passed due day as expired from the next day on', () => {
    expect(formatTaskDue('2026-12-04', false, NOW)).toEqual({ tone: 'expired', label: 'Lejárt: 2026. 12. 04.' });
    expect(formatTaskDue('2026-12-04', false, new Date(2026, 11, 4, 23, 59))).toEqual({ tone: 'soon', label: 'Határidő: 2026. 12. 04. (ma)' });
  });

  it('a done step shows the date without urgency, even when it has passed', () => {
    expect(formatTaskDue('2026-11-30', true, NOW)).toEqual({ tone: 'normal', label: 'Határidő: 2026. 11. 30.' });
  });
});

describe('sortTasksByDue', () => {
  const t = (id: string, order_index: number, due_date?: string | null) => ({ id, order_index, due_date });

  it('a fully dated plan: earliest due first, the plan order inside a day', () => {
    const sorted = sortTasksByDue([t('d', 4, '2026-12-20'), t('b', 2, '2026-12-20'), t('c', 3, '2026-12-10')]);
    expect(sorted.map((x) => x.id)).toEqual(['c', 'b', 'd']);
  });

  it('a half-dated plan keeps its own order: step 3 is not shown before step 1', () => {
    const sorted = sortTasksByDue([t('b', 2, '2026-12-20'), t('a', 1, null), t('c', 3, '2026-12-10'), t('d', 4)]);
    expect(sorted.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps the plan order when nothing has a due date (tasks loaded before the migration)', () => {
    expect(sortTasksByDue([t('a', 2), t('b', 1), t('c', 3)]).map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('does not change the array it gets', () => {
    const input = [t('a', 2, '2027-01-01'), t('b', 1, '2026-12-01')];
    sortTasksByDue(input);
    expect(input.map((x) => x.id)).toEqual(['a', 'b']);
  });
});
