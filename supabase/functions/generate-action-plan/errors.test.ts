// The answers of a failed action-plan run: no answer from the model with its code and Hungarian text, everything else a
// generic 500, and never the raw error text.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { ACTION_PLAN_GENERIC_ERROR, actionPlanErrorResponse } from './errors.ts';
import { AiUnavailableError } from '../_shared/llm.ts';

Deno.test('no answer from the model: 503 with the code and the text of the cause', async () => {
  const res = actionPlanErrorResponse(new AiUnavailableError('claude_quota', 429), { 'Access-Control-Allow-Origin': '*' });
  assertEquals([res.status, res.headers.get('Access-Control-Allow-Origin')], [503, '*']);
  assertEquals(await res.json(), { code: 'gemini_busy', error: 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.' });
});

Deno.test('any other error: a generic 500, the raw text is not in the answer', async () => {
  const e = console.error;
  console.error = () => {};
  try {
    const res = actionPlanErrorResponse(new Error('duplicate key value violates ... (12345678-1-42)'), {});
    assertEquals([res.status, await res.json()], [500, { error: ACTION_PLAN_GENERIC_ERROR }]);
  } finally {
    console.error = e;
  }
});
