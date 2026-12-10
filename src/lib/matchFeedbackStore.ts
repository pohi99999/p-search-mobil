// Card [G2]: the latest "Hasznos / Nem releváns" answer per match in this app session, shared by every MatchFeedback
// on screen. The home list stays mounted under the detail view, so without this an answer given on one showed the
// old one on the other (Lumen, 4767). Pure module, no React Native import.
export type FeedbackValue = 'useful' | 'not_relevant' | null;
/** Where the save of the last press stands. Shared too: a rejected card is replaced by a short row (round 12-10). */
export type FeedbackSave = 'idle' | 'saving' | 'failed';

// Replaced on every change, never mutated, so a component can subscribe to the whole of it.
let answers: ReadonlyMap<string, FeedbackValue> = new Map();
const saves = new Map<string, FeedbackSave>();
const listeners = new Set<() => void>();

/** The answer given in this session, or undefined when none was given here (then the loaded value applies). */
export function getMatchFeedback(matchId: string): FeedbackValue | undefined {
  return answers.get(matchId);
}

/** Every answer given in this session. */
export function matchFeedbackAnswers(): ReadonlyMap<string, FeedbackValue> {
  return answers;
}

export function getFeedbackSave(matchId: string): FeedbackSave {
  return saves.get(matchId) ?? 'idle';
}

/** Both at once, so no reader sees the new answer with the old save state. */
export function setStoredMatchFeedback(matchId: string, value: FeedbackValue, save: FeedbackSave = 'idle'): void {
  answers = new Map(answers).set(matchId, value);
  saves.set(matchId, save);
  listeners.forEach((l) => l());
}

export function subscribeMatchFeedback(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test hook: a new session. */
export function resetMatchFeedbackStoreForTest(): void {
  answers = new Map();
  saves.clear();
}
