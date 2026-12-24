import type { ActionTask } from '../types/database';

/** The question "Segítség" writes beside the plan. The title's own closing mark goes: "…összegyűjtése.?" would be two. */
export function helpQuestion(title: string): string {
  return `Hogyan kezdjek hozzá ehhez a lépéshez: ${title.replace(/[\s.,;:!?…]+$/, '')}?`;
}

/** Where a step of the plan stands on the "Út a beadásig" line. */
export type StepState = 'done' | 'current' | 'todo';

/**
 * "B) Idővonal" (Péter 20098, PR 4): the step the user works on now. Every step marked in progress, else the first one
 * not done yet; the rest are done or still ahead. The tasks come in their plan order (order_index, useActionPlan).
 * Only the data the plan has today: title, description, status, order (KONCEPCIO.md: no per-step deadline or phase).
 *
 * Every in-progress step, not only the first (Marveen 10686): the old "Elkezd" button could start several, and the
 * new screen no longer sets in_progress, so a step stored that way must not look like one still ahead.
 */
export function stepStates(tasks: Pick<ActionTask, 'status'>[]): StepState[] {
  const anyInProgress = tasks.some((t) => t.status === 'in_progress');
  const firstOpen = tasks.findIndex((t) => t.status !== 'done');
  return tasks.map((t, i) => {
    if (t.status === 'done') return 'done';
    if (anyInProgress) return t.status === 'in_progress' ? 'current' : 'todo';
    return i === firstOpen ? 'current' : 'todo';
  });
}
