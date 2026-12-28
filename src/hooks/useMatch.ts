import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchGrantWindows } from '../lib/grantWindows';
import { listedGrantId, listedOnly } from '../lib/listedGrant';
import { withWindows } from '../lib/withWindows';
import type { Grant } from '../types/database';
import { logger } from '../utils/logger';
import type { MatchWithGrant } from './useHomeData';

export type MatchLoad =
  | { state: 'loading' }
  | { state: 'ready'; match: MatchWithGrant }
  /** Read, and there is no such match for this user (deleted, or someone else's address: RLS gives no row). */
  | { state: 'missing' }
  | { state: 'error' };

/**
 * A call opened from the full list (round 12-24, D2): the user's match on it when a search has found it by now, else the
 * call alone. The same answer as a match read's: null data for an unknown call.
 */
async function readListed(grantId: string) {
  const own = await supabase.from('grant_matches').select('*, grants(*)').eq('grant_id', grantId).limit(1).maybeSingle();
  if (own.error || own.data) return own;
  const { data, error } = await supabase.from('grants').select('*').eq('id', grantId).maybeSingle();
  return { data: data ? listedOnly(data as Grant) : null, error };
}

/** One match by its id, as the home list loads it: for the details opened from their address (a refresh on the web). One id per mount. */
export function useMatch(id: string): { load: MatchLoad; retry: () => void } {
  const [load, setLoad] = useState<MatchLoad>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const read = async () => {
      try {
        const grantId = listedGrantId(id);
        const [{ data, error }, windows] = await Promise.all([
          grantId !== null ? readListed(grantId) : supabase.from('grant_matches').select('*, grants(*)').eq('id', id).maybeSingle(),
          fetchGrantWindows(),
        ]);
        // 22P02: the address holds something that is not an id, so there is no such match either.
        if (error && error.code !== '22P02') throw error;
        if (!current) return;
        const row = data as unknown as MatchWithGrant | null;
        setLoad(row?.grants ? { state: 'ready', match: { ...row, grants: withWindows(row.grants, windows) } } : { state: 'missing' });
      } catch (err) {
        logger.error('A találat nem töltődött be a címéről:', err);
        if (current) setLoad({ state: 'error' });
      }
    };
    void read();
    return () => {
      current = false;
    };
  }, [id, attempt]);
  const retry = useCallback(() => {
    setLoad({ state: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { load, retry };
}
