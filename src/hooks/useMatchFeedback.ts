import { useSyncExternalStore } from 'react';
import { scoreBand, setMatchFeedback } from '../services/events';
import { logger } from '../utils/logger';
import { getFeedbackSave, getMatchFeedback, setStoredMatchFeedback, subscribeMatchFeedback, type FeedbackValue } from '../lib/matchFeedbackStore';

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
    try {
      await setMatchFeedback({ match_id: matchId, grant_id: grantId, rank, score_band: scoreBand(score) }, target);
      setStoredMatchFeedback(matchId, target);
    } catch (e) {
      logger.warn('match feedback not saved:', e);
      setStoredMatchFeedback(matchId, value, 'failed');
    }
  };

  return { value, saving: save === 'saving', failed: save === 'failed', answer };
}
