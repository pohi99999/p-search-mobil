// Round 2026-12-29 (P8): the card's two thumbs carry no word, and the one pointing down hides the match at one press.
// The first time that happens on a device, the row left in the card's place says what was done. Once: the second hide
// gets no line. Kept on the device (no migration); pure module besides the storage.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const HIDE_HINT_KEY = '@p-search/hide-hint-shown';

/**
 * What the line says: what was done, and that it can be taken back. Nothing about later searches (Marveen 15081):
 * in the repository's source a grant marked "Nem releváns" takes no scoring place in the next search
 * (supabase/functions/_shared/matching.ts), but which version the live function runs was not measured, and nothing
 * else is learnt from the answer.
 */
export const HIDE_HINT = 'Elrejtettük. Visszavonhatod.';

/** The match whose row carries the line in this app session. */
let hintFor: string | null = null;
/** Has this device shown the line before? Read once a session; a storage error counts as shown (no line, no nagging). */
let shownBefore: Promise<boolean> | null = null;
/** The offers still reading the storage, per match: the save's outcome waits for its own offer, whichever ends first. */
const offers = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

const readShownBefore = (): Promise<boolean> => {
  shownBefore ??= AsyncStorage.getItem(HIDE_HINT_KEY).then((v) => v === '1', () => true);
  return shownBefore;
};

export function hideHintMatch(): string | null {
  return hintFor;
}

export function subscribeHideHint(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function offer(matchId: string): Promise<void> {
  const before = await readShownBefore();
  // Looked at after the wait: a row has the line already, or of two presses close together the other one got it.
  if (before || hintFor !== null) return;
  hintFor = matchId;
  changed();
}

/** At the press that hides a match: its row gets the line, when no row has had it on this device. */
export function offerHideHint(matchId: string): Promise<void> {
  const pending = offer(matchId);
  offers.set(matchId, pending);
  return pending;
}

/** The hide was saved: the device remembers that the line was shown. A storage error only means it may show once more. */
export async function confirmHideHint(matchId: string): Promise<void> {
  await offers.get(matchId);
  offers.delete(matchId);
  if (hintFor !== matchId) return;
  shownBefore = Promise.resolve(true);
  await AsyncStorage.setItem(HIDE_HINT_KEY, '1').catch(() => undefined);
}

/** The hide was not saved, so the card is back: as if the line had never been offered. */
export async function withdrawHideHint(matchId: string): Promise<void> {
  await offers.get(matchId);
  offers.delete(matchId);
  if (hintFor !== matchId) return;
  hintFor = null;
  changed();
}

/**
 * The answer was taken back or changed, so the row is gone: the line has had its one showing. Hiding the same match
 * again must not bring it back (seen in the browser, 2026-12-29). An undo is possible only after a saved hide, so the
 * device remembers here too, in case the save's own confirmation has not run yet.
 */
export function retireHideHint(matchId: string): void {
  if (hintFor !== matchId) return;
  hintFor = null;
  shownBefore = Promise.resolve(true);
  AsyncStorage.setItem(HIDE_HINT_KEY, '1').catch(() => undefined);
  changed();
}

/** Test hook: a new app session. */
export function resetHideHintForTest(): void {
  hintFor = null;
  shownBefore = null;
  offers.clear();
  listeners.clear();
}
