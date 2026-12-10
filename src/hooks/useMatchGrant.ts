import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { logger } from '../utils/logger';

export interface MatchGrant {
  title: string;
  deadline: string | null;
}

/**
 * The title and deadline of a match's grant, for a screen that gets only the match id (the Copilot is opened from the
 * grant, the plan and a single plan step). Null while loading, without a match, or when it could not be read: the
 * caller then shows its general text, so a failed read never blocks the chat.
 */
export function useMatchGrant(matchId: string | null): MatchGrant | null {
  const [grant, setGrant] = useState<MatchGrant | null>(null);
  useEffect(() => {
    let current = true;
    setGrant(null);
    if (!matchId) return;
    const load = async () => {
      try {
        const { data, error } = await supabase.from('grant_matches').select('grants(title, deadline)').eq('id', matchId).single();
        if (error) throw error;
        // the generated type of a to-one join is an array, the answer is one object
        const row = (data as unknown as { grants?: { title?: string | null; deadline?: string | null } | null } | null)?.grants;
        const title = row?.title?.trim();
        if (current && title) setGrant({ title, deadline: row?.deadline ?? null });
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
