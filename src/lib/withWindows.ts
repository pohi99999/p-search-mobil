// The submission windows (grantWindows.ts, Kenshin; round 12-10, C1) put on a grant once, where it is loaded: the order,
// the timeline, the funnel, the card, the details, the plan and the offer all read `grant.deadline`, so they follow
// without a rule of their own. Apart from grantSchedule.ts, because this one loads the Supabase client.
import type { Grant } from '../types/database';
import { submissionState, type GrantWindow } from './grantWindows';

/**
 * The grant with the closing that counts now as its deadline, the day it opens (only while it cannot be submitted yet),
 * the day it opens again, and the window's own amounts. A call without windows keeps its one deadline and its amounts.
 */
export function withWindows<G extends Grant>(grant: G, windows: readonly GrantWindow[], now: Date = new Date()): G {
  const { opensAt, closesAt, nextOpensAt, window } = submissionState(grant, windows, now);
  // Both amounts or neither: the window's maximum must not stand beside the old text's minimum.
  const amounts = window && (window.amount_min !== null || window.amount_max !== null)
    ? { amount_min: window.amount_min, amount_max: window.amount_max }
    : {};
  return { ...grant, ...amounts, deadline: closesAt, opens_at: opensAt, reopens_at: nextOpensAt, by_window: window !== null };
}
