import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { track } from '../services/events';
import { ActionPlan, ActionTask, ActionTaskStatus } from '../types/database';
import { getErrorMessage, NO_ANSWER_TEXT } from '../utils/error';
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
      const proErr = new Error(serverMessage || 'A Copilot akcióterv a Pro csomag része. Válts Pro-ra a használatához.') as Error & { proRequired?: boolean };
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

export const useActionPlan = (businessProfileId?: string) => {
  const [plans, setPlans] = useState<ActionPlan[]>([]);
  const [tasks, setTasks] = useState<Record<string, ActionTask[]>>({}); // planId -> tasks[]
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Only the last read counts: one sent before a plan was saved can answer after the one that has it.
  const lastRead = useRef(0);

  const fetchPlansAndTasks = useCallback(async () => {
    if (!businessProfileId) return;
    const read = ++lastRead.current;
    setLoading(true);
    setError(null);
    try {
      // 1. Lekérdezzük az akcióterveket a cégprofilhoz
      const { data: plansData, error: plansError } = await supabase
        .from('action_plans')
        .select('*, action_tasks(*)')
        .eq('business_profile_id', businessProfileId)
        .order('created_at', { ascending: false })
        .order('order_index', { referencedTable: 'action_tasks', ascending: true });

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
    } catch (err: unknown) {
      if (read === lastRead.current) setError(getErrorMessage(err) || 'Hiba történt az akciótervek betöltése során.');
    } finally {
      if (read === lastRead.current) setLoading(false);
    }
  }, [businessProfileId]);

  const updateTaskStatus = useCallback(async (taskId: string, planId: string, newStatus: ActionTaskStatus) => {
    setError(null);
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
    }
  }, []);

  useEffect(() => {
    fetchPlansAndTasks();
  }, [fetchPlansAndTasks]);

  const generatePlanForMatch = useCallback(async (businessProfileId: string, matchId: string | string[]) => {
    setError(null);
    try {
      const data = await generateOnce(businessProfileId, matchId);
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
    tasks,
    loading,
    error,
    refetch: fetchPlansAndTasks,
    updateTaskStatus,
    generatePlanForMatch,
    isPlanRunning
  };
};