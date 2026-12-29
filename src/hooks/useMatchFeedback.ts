import { useSyncExternalStore } from 'react';
import { scoreBand, setMatchFeedback } from '../services/events';
import { logger } from '../utils/logger';
import { getFeedbackSave, getMatchFeedback, setStoredMatchFeedback, subscribeMatchFeedback, type FeedbackValue } from '../lib/matchFeedbackStore';
import { confirmHideHint, offerHideHint, retireHideHint, withdrawHideHint } from '../lib/hideHint';

interface Match {
  matchId: string;
  grantId: string;
  score: number;
  /** 1-based position in the home list. */
  rank: number;
  /** The answer loaded with the list. */
  initial: FeedbackValue;
}

/** One match's answer: what it is, how its save stands, and how to give it. A failed save goes back and is said. */
export function useMatchFeedback({ matchId, grantId, score, rank, initial }: Match) {
  // The answer given in this session wins over the one loaded with the list, so the card and the detail view agree.
  const stored = useSyncExternalStore(subscribeMatchFeedback, () => getMatchFeedback(matchId));
  const save = useSyncExternalStore(subscribeMatchFeedback, () => getFeedbackSave(matchId));
  const value: FeedbackValue = stored !== undefined ? stored : initial;

  const answer = async (target: FeedbackValue) => {
    if (getFeedbackSave(matchId) === 'saving') return;
    setStoredMatchFeedback(matchId, target, 'saving');
    // The first hide on this device: the row that takes the card's place says what happened (P8). Not waited for.
    const hides = target === 'not_relevant';
    if (hides) void offerHideHint(matchId);
    else retireHideHint(matchId);
    try {
      await setMatchFeedback({ match_id: matchId, grant_id: grantId, rank, score_band: scoreBand(score) }, target);
      setStoredMatchFeedback(matchId, target);
      if (hides) void confirmHideHint(matchId);
    } catch (e) {
      logger.warn('match feedback not saved:', e);
      setStoredMatchFeedback(matchId, value, 'failed');
      if (hides) void withdrawHideHint(matchId);
    }
  };

  return { value, saving: save === 'saving', failed: save === 'failed', answer };
}
