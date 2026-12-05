import type { ActionTask } from '../types/database';

/** Where a step of the plan stands on the "Út a beadásig" line. */
export type StepState = 'done' | 'current' | 'todo';

/**
 * "B) Idővonal" (Péter 20098, PR 4): the step the user works on now. The one marked in progress, else the first one
 * not done yet; the rest are done or still ahead. The tasks come in their plan order (order_index, useActionPlan).
 * Only the data the plan has today: title, description, status, order (KONCEPCIO.md: no per-step deadline or phase).
 */
export function stepStates(tasks: Pick<ActionTask, 'status'>[]): StepState[] {
  const inProgress = tasks.findIndex((t) => t.status === 'in_progress');
  const current = inProgress >= 0 ? inProgress : tasks.findIndex((t) => t.status !== 'done');
  return tasks.map((t, i) => (t.status === 'done' ? 'done' : i === current ? 'current' : 'todo'));
}
