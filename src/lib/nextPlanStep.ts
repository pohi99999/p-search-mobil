// Round 2026-12-29 (P3): the plan's steps were saved with their days, but shown only on the plan's own screen; the home
// screen opened with the same list every time. The step to do next is the reason to open the app the day after.
// Pure, and only from what the app reads already (useActionPlan: action_plans with their action_tasks; the home list's matches).
import type { ActionPlan, ActionTask } from '../types/database';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { grantDeadline } from './grantSchedule';
import { formatTaskDue, type TaskDueInfo } from './taskDue';

export interface NextPlanStep {
  /** The match whose plan the step is in: the plan screen opens by it. */
  matchId: string;
  /** The grant's submission deadline, passed on to the plan screen as the grant page passes it. */
  deadline: string | null;
  grantTitle: string;
  /** The step's own title, as the plan lists it. */
  step: string;
  /** The step's day as the plan shows it ("Határidő: 2027. 01. 05. (még 7 nap)"), or null for a step without one. */
  due: TaskDueInfo | null;
  /** Steps of this plan not done yet, this one included, and all of them. */
  left: number;
  total: number;
}

/**
 * The one step to show on the home screen, or null.
 * - Only a plan of a grant on the home list (its card is there to go on from), and not of one whose deadline has passed.
 * - A plan's next step is its first one not done, in the order the plan screen lists them (useActionPlan sorts them).
 * - Of several plans, the step with the earliest day; a step without a day comes after every dated one. Equal: the
 *   plan read first (the newest).
 */
export function nextPlanStep(
  plans: ActionPlan[],
  tasks: Record<string, ActionTask[]>,
  matches: MatchWithGrant[],
  now: Date = new Date(),
): NextPlanStep | null {
  let best: { step: NextPlanStep; day: string | null } | null = null;
  for (const plan of plans) {
    const match = plan.match_id ? matches.find((m) => m.id === plan.match_id) : undefined;
    if (!match?.grants || grantDeadline(match.grants, now).tone === 'expired') continue;
    const steps = tasks[plan.id] ?? [];
    const open = steps.filter((t) => t.status !== 'done');
    if (open.length === 0) continue;
    const next = open[0];
    const day = next.due_date || null;
    const earlier = !best || (day !== null && (best.day === null || day < best.day));
    if (!earlier) continue;
    best = {
      day,
      step: {
        matchId: match.id,
        deadline: match.grants.deadline ?? null,
        grantTitle: match.grants.title,
        step: next.title,
        due: formatTaskDue(day, false, now),
        left: open.length,
        total: steps.length,
      },
    };
  }
  return best?.step ?? null;
}

/** What a screen reader says of the card: the step, its day, the grant, and what a press does. */
export function nextPlanStepSpoken(next: NextPlanStep): string {
  return [`Következő teendőd: ${next.step}`, next.due?.label, next.grantTitle, 'Megnyitás az akciótervben']
    .filter(Boolean)
    .map((part) => String(part).replace(/[.\s]+$/, ''))
    .join('. ') + '.';
}
