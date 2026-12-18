import { useEffect, useState } from 'react';
import { fetchGrantWindows } from '../lib/grantWindows';
import { supabase } from '../lib/supabase';
import { withWindows } from '../lib/withWindows';
import type { Grant } from '../types/database';
import { logger } from '../utils/logger';

/**
 * A match's grant with the closing that counts now (withWindows, as on the details), for a screen that gets only the
 * match id (the Copilot is opened from the grant, the plan and a single plan step). Null while loading, without a
 * match, or when it could not be read: the caller then shows its general text, so a failed read never blocks the chat.
 */
export function useMatchGrant(matchId: string | null): Grant | null {
  const [grant, setGrant] = useState<Grant | null>(null);
  useEffect(() => {
    let current = true;
    setGrant(null);
    if (!matchId) return;
    const load = async () => {
      try {
        // The row's own deadline is the LAST window's closing: the chat said 2027-05-04 where the details said 02-02 (12-18).
        const [{ data, error }, windows] = await Promise.all([
          supabase.from('grant_matches').select('grants(*)').eq('id', matchId).single(),
          fetchGrantWindows(),
        ]);
        if (error) throw error;
        // the generated type of a to-one join is an array, the answer is one object
        const row = (data as unknown as { grants?: Grant | null } | null)?.grants;
        const title = row?.title?.trim();
        if (current && row && title) setGrant(withWindows({ ...row, title }, windows));
      } catch (err) {
        logger.warn('The discussed grant could not be read for the chat header:', err);
      }
    };
    load();
    return () => {
      current = false;
    };
  }, [matchId]);
  return grant;
}
