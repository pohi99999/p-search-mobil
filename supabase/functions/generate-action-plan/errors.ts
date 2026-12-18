// The HTTP answer for a failed action-plan run. No answer from the model (after the one retry in _shared/llm.ts) gets its
// code and Hungarian text; anything else is a generic 500. The raw error stays in the server log, never in the answer.
import { AiUnavailableError, aiUnavailableResponse } from '../_shared/llm.ts';

export const ACTION_PLAN_GENERIC_ERROR = 'Nem sikerült elkészíteni az akciótervet, próbáld újra később.';

export function actionPlanErrorResponse(err: unknown, headers: Record<string, string>): Response {
  if (err instanceof AiUnavailableError) return aiUnavailableResponse(err, headers);
  console.error('Akcióterv-generálás hiba:', err);
  return new Response(JSON.stringify({ error: ACTION_PLAN_GENERIC_ERROR }), {
    headers: { ...headers, 'Content-Type': 'application/json' },
    status: 500,
  });
}
