// Due date of an action-plan step (round 12-09, proposal 3): action_tasks.due_date is a Budapest calendar day
// ("YYYY-MM-DD") filled by generate-action-plan from the step's "Határidő:" line, or null.
import type { ActionTask } from '../types/database';
import { DEADLINE_SOON_DAYS, type DeadlineTone } from './deadline';

export interface TaskDueInfo {
  tone: Exclude<DeadlineTone, 'unknown'>;
  /** The pill text, e.g. "Határidő: 2026. 12. 20. (még 15 nap)". */
  label: string;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The pill of a step's due date, or null when it has none. A done step shows the date only, without urgency. */
export function formatTaskDue(due: string | null | undefined, done: boolean, now: Date = new Date()): TaskDueInfo | null {
  const m = due ? DAY.exec(due) : null;
  if (!m) return null;
  // The day itself, as the device's calendar day ("YYYY-MM-DD" alone would parse as UTC midnight).
  const day = new Date(+m[1], +m[2] - 1, +m[3]);
  const text = `${m[1]}. ${m[2]}. ${m[3]}.`;
  if (done) return { tone: 'normal', label: `Határidő: ${text}` };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((day.getTime() - today.getTime()) / MS_PER_DAY);
  if (days < 0) return { tone: 'expired', label: `Lejárt: ${text}` };
  const left = days === 0 ? 'ma' : `még ${days} nap`;
  return { tone: days < DEADLINE_SOON_DAYS ? 'soon' : 'normal', label: `Határidő: ${text} (${left})` };
}

/**
 * The steps of a plan in the order the "Út a beadásig" line shows them: by due date when every step has one (the plan's
 * own order inside a day), else the plan's own order (order_index). Half-dated plans stay as they are: the line numbers
 * the steps, and moving the dated ones ahead would show step 3 before step 1 (a loan plan dates only a few steps).
 * Client-side, so the app needs no due_date column to load the plans.
 */
export function sortTasksByDue<T extends Pick<ActionTask, 'order_index'> & { due_date?: string | null }>(tasks: T[]): T[] {
  const byPlan = (a: T, b: T) => (a.order_index ?? 0) - (b.order_index ?? 0);
  if (tasks.some((t) => !t.due_date)) return [...tasks].sort(byPlan);
  return [...tasks].sort((a, b) => (a.due_date === b.due_date ? byPlan(a, b) : a.due_date! < b.due_date! ? -1 : 1));
}
