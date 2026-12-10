import { useState, useSyncExternalStore } from 'react';
import { isRejected, rejectedIds, splitHidden, type HiddenSplit } from '../lib/hiddenMatches';
import { matchFeedbackAnswers, subscribeMatchFeedback, type FeedbackValue } from '../lib/matchFeedbackStore';

/**
 * The home list without the matches marked "Nem releváns". One rejected just now keeps its place as a short row with
 * an undo, so it does not vanish under the finger; the next load (a pull, a search, a new start) moves it.
 */
export function useHiddenMatches<T extends { id: string; feedback?: FeedbackValue }>(matches: T[]): HiddenSplit<T> & { isHidden: (row: T) => boolean } {
  const answers = useSyncExternalStore(subscribeMatchFeedback, matchFeedbackAnswers);
  const [state, setState] = useState(() => ({ matches, settled: rejectedIds(matches, answers) }));
  let { settled } = state;
  // Adjusted during the render (react.dev, "storing information from previous renders"), so no frame shows the old list.
  if (state.matches !== matches) {
    settled = rejectedIds(matches, answers);
    setState({ matches, settled });
  } else if (matches.some((m) => settled.has(m.id) && !isRejected(m, answers))) {
    // Brought back: rejecting it again leaves the undo row in its place, like the first time.
    settled = new Set(matches.filter((m) => settled.has(m.id) && isRejected(m, answers)).map((m) => m.id));
    setState({ matches, settled });
  }
  return { ...splitHidden(matches, answers, settled), isHidden: (row) => isRejected(row, answers) };
}
