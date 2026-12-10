// The calls we have read (eligibilityData.ts), kept for the session: the home list, the details beside it and the ones
// opened from the followed list all check against the same rules.
import { useEffect, useSyncExternalStore } from 'react';
import type { CallText } from './eligibility';
import { fetchCallTexts } from './eligibilityData';

let calls: CallText[] = [];
const listeners = new Set<() => void>();

export function subscribeCallTexts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const callTexts = (): CallText[] => calls;

/** Reads the rules again. A failed read keeps the earlier ones: the marks must not come and go with the network. */
export async function loadCallTexts(): Promise<void> {
  const read = await fetchCallTexts();
  if (read.length === 0) return;
  calls = read;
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

export function resetCallTextsForTest() {
  calls = [];
}
