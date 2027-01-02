// The quick check on the match list and on one grant (round 12-10, C3). A grant that surely rules the company out stays
// on the list, but at the end, with its reason instead of a percentage. Pure module, like matchStatus.ts.
import type { BusinessProfile } from '../types/database';
import {
  callChecks,
  callTextOf,
  eligibilityText,
  eligibilityVerdict,
  evaluateEligibility,
  type CallText,
  type ConditionResult,
  type EligibilityVerdict,
} from './eligibility';

type Linked = { source_url?: string | null };

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * We have not read this call, so nothing is known about its conditions. False while no call could be read at all (no
 * network, an older database): then we cannot tell, and say nothing.
 */
export function conditionsUnread(grant: Linked | null | undefined, calls: readonly CallText[]): boolean {
  return calls.length > 0 && !!grant && !callTextOf(grant, calls);
}

/**
 * The reasons by name only, for a place where the numbers would be too much: the list, and the head of the details. Not
 * in eligibility.ts: that file is the server's too, which stores the whole sentence with the match.
 */
export function excludedBy(conditions: readonly ConditionResult[]): string {
  return `Kizáró ok: ${conditions.filter((c) => c.answer === 'fails').map((c) => c.label).join(', ')}`;
}

/**
 * The matches with `exclusion_reason` set: the reason by name, or null. Worked out from the profile as it is now, so
 * filling in the profile moves a grant at once, without a new search, and a corrected value takes the mark off.
 */
export function withExclusions<T extends { grants?: Linked | null }>(
  rows: readonly T[],
  calls: readonly CallText[],
  profile: BusinessProfile,
  now: Date = new Date(),
): (T & { exclusion_reason: string | null; conditions_unread?: true })[] {
  const reason = (grant: Linked) => {
    const e = grantEligibility(grant, calls, profile, now);
    return e?.verdict === 'excluded' ? excludedBy(e.conditions) : null;
  };
  return rows.map((m) => ({
    ...m,
    exclusion_reason: m.grants ? reason(m.grants) : null,
    ...(conditionsUnread(m.grants, calls) ? { conditions_unread: true as const } : {}),
  }));
}

/** The surely excluded ones behind the others; the order inside both groups stays. */
export function excludedLast<T extends { exclusion_reason?: string | null }>(rows: readonly T[]): T[] {
  return [...rows.filter((m) => !m.exclusion_reason), ...rows.filter((m) => !!m.exclusion_reason)];
}

export interface GrantEligibility {
  call: CallText;
  verdict: EligibilityVerdict;
  /** One of the three allowed sentences. */
  text: string;
  conditions: ConditionResult[];
  /** "Ezt még nézd meg". */
  checks: string[];
}

/** Everything the grant's screen shows about the check; null when we have not read this call. */
export function grantEligibility(grant: Linked, calls: readonly CallText[], profile: BusinessProfile, now: Date = new Date()): GrantEligibility | null {
  const call = callTextOf(grant, calls);
  if (!call) return null;
  const conditions = evaluateEligibility(call, profile, dayOf(now));
  return { call, verdict: eligibilityVerdict(conditions), text: eligibilityText(conditions), conditions, checks: callChecks(call) };
}
