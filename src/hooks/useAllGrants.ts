import { useCallback, useEffect, useState } from 'react';
import { isCompanyCall } from '../lib/companyCall';
import { onlyOpen } from '../lib/grantFreshness';
import { fetchGrantWindows } from '../lib/grantWindows';
import { listedOnly } from '../lib/listedGrant';
import { sortFreshFirst } from '../lib/matchStatus';
import { supabase } from '../lib/supabase';
import { withWindows } from '../lib/withWindows';
import type { Grant, GrantMatch } from '../types/database';
import { logger } from '../utils/logger';
import type { MatchWithGrant } from './useHomeData';

export interface AllGrants {
  /** The user's own matches first, best first; null until the first successful read. */
  grants: MatchWithGrant[] | null;
  /** The ids of the calls not meant for a small company: public bodies and public works, technical frames, no money paid. */
  others: ReadonlySet<string>;
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

/**
 * Every open call, by the rule of the home screen's number, with the user's own match on it where there is one
 * (round 12-24, D2). The same for a free and a Pro account. The rule reads the row as it is stored, before a submission
 * window puts its own amounts on it: the home screen's number is counted from those rows too, and the two must agree.
 */
export function useAllGrants(): AllGrants {
  const [grants, setGrants] = useState<MatchWithGrant[] | null>(null);
  const [others, setOthers] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const read = async () => {
      try {
        const [open, own, windows] = await Promise.all([
          onlyOpen(supabase.from('grants').select('*')),
          // RLS gives the user's own matches only.
          supabase.from('grant_matches').select('*'),
          fetchGrantWindows(),
        ]);
        // Without the matches a call that has one would say it is not among the user's results.
        const error = open.error ?? own.error;
        if (error) throw error;
        if (!current) return;
        const matchOf = new Map(((own.data ?? []) as GrantMatch[]).map((m) => [m.grant_id, m]));
        const rows = (open.data ?? []) as Grant[];
        setOthers(new Set(rows.filter((row) => !isCompanyCall(row)).map((row) => row.id)));
        setGrants(
          sortFreshFirst(
            rows.map((row) => {
              const grant = withWindows(row, windows);
              const match = matchOf.get(grant.id);
              return match ? { ...match, grants: grant } : listedOnly(grant);
            }),
          ),
        );
        setFailed(false);
      } catch (err) {
        logger.error('A nyitott kiírások listája nem töltődött be:', err);
        if (current) setFailed(true);
      } finally {
        if (current) setLoading(false);
      }
    };
    void read();
    return () => {
      current = false;
    };
  }, [attempt]);
  const reload = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);
  return { grants, others, loading, failed, reload };
}
