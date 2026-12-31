// The calls we have read (eligibilityData.ts), kept for the session: the home list, the details beside it and the ones
// opened from the followed list all check against the same rules.
import { useEffect, useSyncExternalStore } from 'react';
import type { CallText } from './eligibility';
import { fetchCallTexts } from './eligibilityData';

let calls: CallText[] = [];
// No rules at all, because the read failed: a call that rules the company out would then look like any other.
let failed = false;
const listeners = new Set<() => void>();

export function subscribeCallTexts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const callTexts = (): CallText[] => calls;
const callTextsFailed = (): boolean => failed;

/** Reads the rules again. A failed read keeps the earlier ones: the marks must not come and go with the network. */
export async function loadCallTexts(): Promise<void> {
  const read = await fetchCallTexts();
  const nowFailed = read === null && calls.length === 0;
  if (!read?.length && nowFailed === failed) return;
  if (read?.length) calls = read;
  failed = nowFailed;
  listeners.forEach((l) => l());
}

/** The rules, read once when nobody has read them yet (a detail view opened without the home list). */
export function useCallTexts(): CallText[] {
  const current = useSyncExternalStore(subscribeCallTexts, callTexts);
  const missing = current.length === 0;
  useEffect(() => {
    if (missing) void loadCallTexts();
  }, [missing]);
  return current;
}

/** True while there are no rules because their read failed; loadCallTexts asks for them again. */
export function useCallTextsFailed(): boolean {
  return useSyncExternalStore(subscribeCallTexts, callTextsFailed);
}

export function resetCallTextsForTest() {
  calls = [];
  failed = false;
}
