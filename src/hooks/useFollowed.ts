import { useCallback, useEffect, useRef, useState } from 'react';
import { followedUnread, loadFollowed, peekFollowed, subscribeFollowed, type FollowedGrant } from '../lib/followedGrants';

interface Followed {
  followed: FollowedGrant[];
  loaded: boolean;
  /** The server's list could not be read: `followed` is what the device kept, and an empty one does not say "none". */
  failed: boolean;
  /** It is being asked for again (`retry`). */
  retrying: boolean;
  retry: () => void;
}

/** Round 11-21 (#5): the user's followed grants, kept in step with every follow and unfollow in this session. */
export function useFollowed(userId: string | null | undefined): Followed {
  const [followed, setFollowed] = useState<FollowedGrant[]>(() => (userId ? peekFollowed(userId) ?? [] : []));
  const [loaded, setLoaded] = useState(() => (userId ? peekFollowed(userId) !== undefined : false));
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  // The user the screen is on now; an answer for another one, or after it was left, is dropped.
  const current = useRef<string | null>(null);

  const read = useCallback(async () => {
    if (!userId) return;
    const list = await loadFollowed(userId);
    if (current.current !== userId) return;
    setFollowed(list);
    setFailed(followedUnread(userId));
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    current.current = userId;
    void read();
    const unsubscribe = subscribeFollowed(() => { void read(); });
    return () => {
      current.current = null;
      unsubscribe();
    };
  }, [userId, read]);

  const retry = useCallback(() => {
    setRetrying(true);
    void read().finally(() => setRetrying(false));
  }, [read]);

  return { followed, loaded, failed, retrying, retry };
}
