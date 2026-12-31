import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { track } from '../services/events';
import { ActionPlan, ActionTask, ActionTaskStatus } from '../types/database';
import { getErrorMessage, NO_ANSWER_TEXT } from '../utils/error';
import { logger } from '../utils/logger';
import { sortTasksByDue } from '../lib/taskDue';

/** Asks the server for the plan; throws the server's Hungarian text where it has one. */
async function requestPlan(businessProfileId: string, matchId: string | string[]) {
  const { data, error: invokeError } = await supabase.functions.invoke('generate-action-plan', {
    body: { business_profile_id: businessProfileId, match_ids: Array.isArray(matchId) ? matchId : [matchId], match_id: Array.isArray(matchId) ? matchId[0] : matchId }
  });

  if (invokeError) {
    // Pro-gate: a 403 {code:'pro_required'} means this is a Pro feature. Read
    // the server's Hungarian message and surface a typed error so the screen
    // can route to the Paywall instead of showing a generic failure.
    const status = (invokeError as { context?: { status?: number } })?.context?.status;
    if (status === 403) {
      let serverMessage = '';
      try {
        const ctx = (invokeError as { context?: { json?: () => Promise<{ code?: string; error?: string }> } }).context;
        const body = ctx?.json ? await ctx.json() : {};
        serverMessage = body?.error ?? '';
      } catch { /* fall through */ }
      const proErr = new Error(serverMessage || 'Az akcióterv a Pro csomag része. Válts Pro-ra a használatához.') as Error & { proRequired?: boolean };
      proErr.proRequired = true;
      throw proErr;
    }
    // 429 daily AI quota / 503 AI overloaded (card 6303fd73): show the server's Hungarian text.
    if (status === 429 || status === 503) {
      let serverMessage = '';
      let ours = false;
      try {
        const ctx = (invokeError as { context?: { json?: () => Promise<{ code?: string; error?: string }> } }).context;
        const body = ctx?.json ? await ctx.json() : {};
        serverMessage = body?.error ?? '';
        ours = body?.code?.startsWith('gemini_') ?? false;
      } catch { /* fall through */ }
      const aiError = new Error(
        serverMessage ||
          (status === 429
            ? 'A napi AI-keret elfogyott, holnap 09:00 után próbáld újra.'
            : 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.'),
      );
      // `reason` is what the screen shows: only the text our own function wrote, never the host's.
      throw ours && serverMessage ? Object.assign(aiError, { reason: serverMessage }) : aiError;
    }
    if (!status) throw Object.assign(new Error(getErrorMessage(invokeError)), { reason: NO_ANSWER_TEXT });
    throw invokeError;
  }
  if (data?.error) throw new Error(data.error);
  const firstMatch = Array.isArray(matchId) ? matchId[0] : matchId;
  track('plan_created', { match_id: firstMatch, n_tasks: Array.isArray(data?.tasks) ? data.tasks.length : 0 });
  return data;
}

// Round 12-10 (Ellenőr 11389): leaving the plan screen does not stop the request, so coming back and asking again made a
// second plan for the same grant. It is kept outside the hook, because the hook goes away with the screen: whoever asks
// while it runs gets the same answer. Cleared when it ends, so a failure can be tried again.
const running = new Map<string, ReturnType<typeof requestPlan>>();

const requestKey = (businessProfileId: string, matchId: string | string[]) => JSON.stringify([businessProfileId, matchId]);

/** Is a plan of this grant being made now, asked for on this screen or on one the user has left? */
const isPlanRunning = (businessProfileId: string, matchId: string) => running.has(requestKey(businessProfileId, matchId));

function generateOnce(businessProfileId: string, matchId: string | string[]) {
  const key = requestKey(businessProfileId, matchId);
  const current = running.get(key);
  if (current) return current;
  const request = requestPlan(businessProfileId, matchId).finally(() => running.delete(key));
  running.set(key, request);
  return request;
}

/**
 * Is the list of plans known? "No plan" can be said only of a list that was read ('ready'): while it is asked for
 * ('reading') and after a read that failed ('failed') an empty `plans` says nothing (Ellenőr, 2026-12-29). A list read
 * before a plan was made is not known either.
 */
export type PlanListState = 'reading' | 'ready' | 'failed';

export const useActionPlan = (businessProfileId?: string) => {
  const [plans, setPlans] = useState<ActionPlan[]>([]);
  const [listState, setListState] = useState<PlanListState>('reading');
  // The company whose list was read last: a list read once stays what is known while it is read again, and after a
  // later read that fails.
  const listOf = useRef<string | null>(null);
  const [tasks, setTasks] = useState<Record<string, ActionTask[]>>({}); // planId -> tasks[]
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Only the last read counts: one sent before a plan was saved can answer after the one that has it.
  const lastRead = useRef(0);
  // Counts the steps' own changes, at their start and at their end: a quiet read that ran beside one may have the old state.
  const writes = useRef(0);

  /** `quiet`: the plan on the screen stays while it is read again, and stays as it is if the read fails. */
  const fetchPlansAndTasks = useCallback(async (quiet = false) => {
    if (!businessProfileId) return;
    const read = ++lastRead.current;
    if (!quiet) {
      setLoading(true);
      setError(null);
      if (listOf.current !== businessProfileId) setListState('reading');
    }
    // 1. Lekérdezzük az akcióterveket a cégprofilhoz
    const readPlans = () => supabase
      .from('action_plans')
      .select('*, action_tasks(*)')
      .eq('business_profile_id', businessProfileId)
      .order('created_at', { ascending: false })
      .order('order_index', { referencedTable: 'action_tasks', ascending: true });
    try {
      let before = writes.current;
      let answer = await readPlans();
      while (quiet && before !== writes.current && read === lastRead.current) {
        before = writes.current;
        answer = await readPlans();
      }
      const { data: plansData, error: plansError } = answer;

      if (read !== lastRead.current) return;
      if (plansError) throw plansError;

      if (plansData && plansData.length > 0) {
        const { parsedPlans, tasksMap } = plansData.reduce(
          (acc, planRow) => {
            const { action_tasks, ...plan } = planRow as ActionPlan & { action_tasks: ActionTask[] | null };
            acc.parsedPlans.push(plan);
            // by due date when every step has one (round 12-09), else the plan's own order
            acc.tasksMap[plan.id] = sortTasksByDue(action_tasks || []);
            return acc;
          },
          { parsedPlans: [] as ActionPlan[], tasksMap: {} as Record<string, ActionTask[]> }
        );

        setPlans(parsedPlans);
        setTasks(tasksMap);
      } else {
        setPlans([]);
        setTasks({});
      }
      listOf.current = businessProfileId;
      setListState('ready');
    } catch (err: unknown) {
      if (quiet) logger.warn('The plan could not be read again after the chat:', err);
      else if (read === lastRead.current) {
        setError(getErrorMessage(err) || 'Hiba történt az akciótervek betöltése során.');
        if (listOf.current !== businessProfileId) setListState('failed');
      }
    } finally {
      if (read === lastRead.current) setLoading(false);
    }
  }, [businessProfileId]);

  /** Round 12-24 (D3): the chat beside the plan can close a step; a loading screen in its place would lose the user's place. */
  const refreshQuietly = useCallback(() => fetchPlansAndTasks(true), [fetchPlansAndTasks]);

  const updateTaskStatus = useCallback(async (taskId: string, planId: string, newStatus: ActionTaskStatus) => {
    setError(null);
    writes.current++;
    try {
      const { error: updateError } = await supabase
        .from('action_tasks')
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq('id', taskId);

      if (updateError) throw updateError;
      track('task_status_change', { to: newStatus });

      // Helyi állapot frissítése a gyorsabb UX érdekében
      setTasks((prev: Record<string, ActionTask[]>) => {
        const planTasks = prev[planId] || [];
        const updatedTasks = planTasks.map((t: ActionTask) =>
          t.id === taskId ? { ...t, status: newStatus, updated_at: new Date().toISOString() } : t
        );
        return {
          ...prev,
          [planId]: updatedTasks
        };
      });
    } catch (err: unknown) {
      setError(getErrorMessage(err) || 'Nem sikerült frissíteni a feladat állapotát.');
      throw err;
    } finally {
      writes.current++;
    }
  }, []);

  useEffect(() => {
    fetchPlansAndTasks();
  }, [fetchPlansAndTasks]);

  const generatePlanForMatch = useCallback(async (businessProfileId: string, matchId: string | string[]) => {
    setError(null);
    try {
      const data = await generateOnce(businessProfileId, matchId);
      // A plan was made: the list read before does not have it, so it is not known again until it is read (Ellenőr 15238).
      listOf.current = null;
      // Frissítjük a terveket és feladatokat
      await fetchPlansAndTasks();
      return data;
    } catch (err: unknown) {
      setError(getErrorMessage(err) || 'Nem sikerült legenerálni az akciótervet.');
      throw err;
    }
  }, [fetchPlansAndTasks]);

  return {
    plans,
    listState,
    tasks,
    loading,
    error,
    refetch: fetchPlansAndTasks,
    refreshQuietly,
    updateTaskStatus,
    generatePlanForMatch,
    isPlanRunning
  };
};