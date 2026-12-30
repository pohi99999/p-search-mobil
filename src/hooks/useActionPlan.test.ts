import { waitFor } from '@testing-library/react-native';
import { renderHook, act } from '../test-utils/renderHook';
import { useActionPlan } from './useActionPlan';
import { supabase } from '../lib/supabase';
import { trackCalls } from '../test-utils/events';

jest.mock('../lib/supabase', () => ({
  supabase: {
    from: jest.fn(),
    functions: {
      invoke: jest.fn(),
    },
  },
}));

describe('useActionPlan', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should handle errors during fetchPlansAndTasks', async () => {
    const errorMessage = 'Network Error';
    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => resolve({ data: null, error: new Error(errorMessage) }))
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    // initial state should be loading
    expect(result.current.loading).toBe(true);

    // Call refetch inside act
    await act(async () => {
      await result.current.refetch();
    });

    // Check if error state is set correctly
    expect(result.current.error).toBe(errorMessage);
    expect(result.current.loading).toBe(false);
  });

  it('should handle string errors during fetchPlansAndTasks', async () => {
    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => resolve({ data: null, error: 'A string error' }))
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe('A string error');
    expect(result.current.loading).toBe(false);
  });

  it('should handle falsy errors during fetchPlansAndTasks', async () => {
    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve, reject) => reject(''))
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe('Hiba történt az akciótervek betöltése során.');
    expect(result.current.loading).toBe(false);
  });


  it('should handle errors during updateTaskStatus', async () => {
    const errorMessage = 'Update Error';

    const mockUpdateEq = jest.fn().mockResolvedValue({ error: new Error(errorMessage) });
    const mockOrder2 = jest.fn().mockResolvedValue({ data: [], error: null });
    const mockOrder1 = jest.fn().mockReturnValue({ order: mockOrder2 });
    const mockEq = jest.fn().mockReturnValue({ order: mockOrder1 });
    const mockSelect = jest.fn().mockReturnValue({ eq: mockEq });

    (supabase.from as jest.Mock).mockImplementation((table) => {
      if (table === 'action_tasks') {
        return {
          update: jest.fn().mockReturnValue({ eq: mockUpdateEq })
        };
      }
      return {
        select: mockSelect
      };
    });

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await expect(
        result.current.updateTaskStatus('task-1', 'plan-1', 'IN_PROGRESS' as any)
      ).rejects.toThrow(errorMessage);
    });

    expect(result.current.error).toBe(errorMessage);
  });

  it('should clear error state on successful fetch', async () => {
    const errorMessage = 'Initial Error';
    let shouldFail = true;

    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => {
        if (shouldFail) {
          return resolve({ data: null, error: new Error(errorMessage) });
        }
        return resolve({ data: [], error: null });
      })
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe(errorMessage);

    shouldFail = false;

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBeNull();
  });


  describe('generatePlanForMatch', () => {
    // Owner's decision of 2026-12-30: one name, "Akcióterv". The gate's own words said "A Copilot akcióterv".
    it('a 403 without a message from the server names the plan by its one name', async () => {
      const err403 = Object.assign(new Error('403'), { context: { status: 403, json: async () => ({}) } });
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: err403 });
      (supabase.from as jest.Mock).mockReturnValue({
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      });
      const { result } = renderHook(() => useActionPlan('test-business-id'));
      await waitFor(() => expect(result.current.loading).toBe(false));
      let thrown: (Error & { proRequired?: boolean }) | undefined;
      await act(async () => {
        try { await result.current.generatePlanForMatch('test-business-id', 'test-match-id'); } catch (e) { thrown = e as Error & { proRequired?: boolean }; }
      });
      expect(thrown?.message).toBe('Az akcióterv a Pro csomag része. Válts Pro-ra a használatához.');
      expect(thrown?.proRequired).toBe(true);
    });

    it('surfaces the server message and marks proRequired on a 403 Pro-gate', async () => {
      const serverMsg = 'Az akcióterv a Pro csomag része. Válts Pro-ra a használatához.';
      const err403 = Object.assign(new Error('403'), {
        context: { status: 403, json: async () => ({ code: 'pro_required', error: serverMsg }) },
      });
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: err403 });
      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      let thrown: (Error & { proRequired?: boolean }) | undefined;
      await act(async () => {
        try {
          await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
        } catch (e) {
          thrown = e as Error & { proRequired?: boolean };
        }
      });

      expect(result.current.error).toBe(serverMsg);
      expect(thrown?.proRequired).toBe(true);
    });

    // Card 6303fd73: a 429/503 from generate-action-plan carries {code, error}; the user sees the
    // Hungarian server text, never the generic "invokeError" message.
    it.each([
      [429, 'gemini_quota', 'A napi AI-keret elfogyott, holnap 09:00 után próbáld újra.'],
      [503, 'gemini_busy', 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.'],
    ])('surfaces the Hungarian server text on %i %s', async (status, code, serverMsg) => {
      const err = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        context: { status, json: async () => ({ code, error: serverMsg }) },
      });
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: err });
      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));
      await waitFor(() => expect(result.current.loading).toBe(false));

      let thrown: (Error & { proRequired?: boolean }) | undefined;
      await act(async () => {
        try {
          await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
        } catch (e) {
          thrown = e as Error & { proRequired?: boolean };
        }
      });

      expect(result.current.error).toBe(serverMsg);
      expect(thrown?.message).toBe(serverMsg);
      expect(thrown?.proRequired).toBeUndefined();
    });

    it('should set error state when invokeError is present', async () => {
      const errorMessage = 'Function Invoke Error';
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({
        data: null,
        error: new Error(errorMessage)
      });

      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        try {
          await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
        } catch {
          // Ignored expected throw
        }
      });

      expect(result.current.error).toBe(errorMessage);
    });

    it('should set error state when data.error is present', async () => {
      const errorMessage = 'Data Payload Error';
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({
        data: { error: errorMessage },
        error: null
      });

      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        try {
          await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
        } catch {
          // Ignored expected throw
        }
      });

      expect(result.current.error).toBe(errorMessage);
    });

    it('should successfully generate plan and clear error', async () => {
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({
        data: { success: true },
        error: null
      });

      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnValue({ order: jest.fn().mockResolvedValue({ data: [], error: null }) }),
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));

      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        const response = await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
        expect(response).toEqual({ success: true });
      });

      expect(result.current.error).toBeNull();
    });

    it('should refetch plans and update state successfully after generating a plan', async () => {
      (supabase.functions.invoke as jest.Mock).mockResolvedValue({
        data: { success: true },
        error: null
      });

      let callCount = 0;
      const mockFrom = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve) => {
          callCount++;
          if (callCount === 1) {
            return resolve({ data: [], error: null });
          }
          return resolve({
            data: [
              {
                id: 'plan-99',
                business_profile_id: 'test-business-id',
                title: 'New Plan',
                action_tasks: [{ id: 'task-99', status: 'TODO' }]
              }
            ],
            error: null
          });
        })
      };
      (supabase.from as jest.Mock).mockReturnValue(mockFrom);

      const { result } = renderHook(() => useActionPlan('test-business-id'));

      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.plans).toEqual([]);
      expect(result.current.tasks).toEqual({});

      await act(async () => {
        await result.current.generatePlanForMatch('test-business-id', 'test-match-id');
      });

      expect(result.current.plans).toEqual([
        { id: 'plan-99', business_profile_id: 'test-business-id', title: 'New Plan' }
      ]);
      expect(result.current.tasks).toEqual({
        'plan-99': [{ id: 'task-99', status: 'TODO' }]
      });
      expect(result.current.error).toBeNull();
    });
  });

  // Round 12-10 (Ellenőr 11389): leaving the screen while the plan is made, coming back and asking again made two plans.
  describe('one generation at a time for a grant', () => {
    const answers: ((value: unknown) => void)[] = [];
    let reads = 0;
    const open = () => renderHook(() => useActionPlan('b1'));
    beforeEach(() => {
      answers.length = 0;
      reads = 0;
      const plans = { select: () => plans, eq: () => plans, order: () => plans, then: (resolve: (v: unknown) => void) => { reads += 1; resolve({ data: [], error: null }); } };
      (supabase.from as jest.Mock).mockReturnValue(plans);
      (supabase.functions.invoke as jest.Mock).mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    });

    it('the one who comes back joins the running request, and reads the plan when it is done', async () => {
      const first = open();
      let left: Promise<unknown>;
      await act(async () => { left = first.result.current.generatePlanForMatch('b1', 'm1'); });
      await act(async () => { first.unmount(); });

      const second = open();
      await act(async () => {});
      const before = reads;
      let back: Promise<unknown>;
      await act(async () => { back = second.result.current.generatePlanForMatch('b1', 'm1'); });
      expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
      await act(async () => { answers[0]({ data: { tasks: [1, 2] }, error: null }); await Promise.all([left, back]); });
      expect(await back!).toEqual({ tasks: [1, 2] });
      expect(reads).toBe(before + 2);
      // one plan is one event
      expect(trackCalls('plan_created')).toEqual([['plan_created', { match_id: 'm1', n_tasks: 2 }]]);
    });

    // Ellenőr 11521: the one who comes back has to see it without pressing anything.
    it('tells whether the plan of a grant is being made, also after the one who asked has left', async () => {
      const first = open();
      let left: Promise<unknown>;
      await act(async () => { left = first.result.current.generatePlanForMatch('b1', 'm1'); });
      await act(async () => { first.unmount(); });
      const { result } = open();
      await act(async () => {});
      const asked = () => [['b1', 'm1'], ['b1', 'm2'], ['b2', 'm1']].map(([b, m]) => result.current.isPlanRunning(b, m));
      expect(asked()).toEqual([true, false, false]);
      await act(async () => { answers[0]({ data: {}, error: null }); await left; });
      expect(asked()).toEqual([false, false, false]);
    });

    it.each([['an empty list', { data: [], error: null }], ['an error', { data: null, error: new Error('late') }], ['no connection', null]])(
      'a read sent before the plan was saved, answering after it with %s, does not hide the plan', async (_what, late) => {
        const reading: ((v: unknown) => void)[] = [];
        const answer = (resolve: (v: unknown) => void, reject: (e: unknown) => void) => { reading.push((v) => (v ? resolve(v) : reject(new Error('offline')))); };
        const table = { select: () => table, eq: () => table, order: () => table, then: answer };
        (supabase.from as jest.Mock).mockReturnValue(table);
        const { result } = open();
        await act(async () => {});
        await act(async () => { result.current.generatePlanForMatch('b1', 'm1'); answers[0]({ data: {}, error: null }); });
        expect(reading).toHaveLength(2);
        await act(async () => { reading[1]({ data: [{ id: 'p1', action_tasks: [] }], error: null }); });
        await act(async () => { reading[0](late); });
        expect(result.current.plans).toEqual([{ id: 'p1' }]);
        expect(result.current.error).toBeNull();
        expect(result.current.loading).toBe(false);
      });

    it('the spinner stays until the last read answers', async () => {
      const reading: ((v: unknown) => void)[] = [];
      const table = { select: () => table, eq: () => table, order: () => table, then: (resolve: (v: unknown) => void) => { reading.push(resolve); } };
      (supabase.from as jest.Mock).mockReturnValue(table);
      const { result } = open();
      await act(async () => {});
      await act(async () => { result.current.refetch(); });
      await act(async () => { reading[0]({ data: [], error: null }); });
      expect(result.current.loading).toBe(true);
      await act(async () => { reading[1]({ data: [], error: null }); });
      expect(result.current.loading).toBe(false);
    });

    it('another grant, and another company, has its own request', async () => {
      const { result } = open();
      await act(async () => {
        const all = [['b1', 'm1'], ['b1', 'm2'], ['b2', 'm1']].map(([b, m]) => result.current.generatePlanForMatch(b, m));
        expect(supabase.functions.invoke).toHaveBeenCalledTimes(3);
        answers.forEach((answer) => answer({ data: {}, error: null }));
        await Promise.all(all);
      });
    });

    it('says why, only in our own words: our function\'s text, or that no answer came', async () => {
      const { result } = open();
      const busy = 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.';
      const failed = (status: number | undefined, body: unknown) =>
        Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: { status, json: async () => body } });
      const reasonOf = async (error: unknown) => {
        let thrown: { reason?: string } = {};
        await act(async () => {
          const made = result.current.generatePlanForMatch('b1', 'm1').catch((e: unknown) => { thrown = e as { reason?: string }; });
          answers[answers.length - 1]({ data: null, error });
          await made;
        });
        return thrown.reason;
      };
      expect(await reasonOf(failed(503, { code: 'gemini_busy', error: busy }))).toBe(busy);
      expect(await reasonOf(failed(503, { code: 'gemini_truncated', error: 'Az AI válasza félbeszakadt. Próbáld újra.' }))).toBe('Az AI válasza félbeszakadt. Próbáld újra.');
      // the host's own failure, an unreadable body, and a fault of ours: the general text
      expect(await reasonOf(failed(503, { code: 'BOOT_ERROR', error: 'Function failed to start' }))).toBeUndefined();
      expect(await reasonOf(failed(503, null))).toBeUndefined();
      expect(await reasonOf(failed(500, { error: 'Nem sikerült.' }))).toBeUndefined();
      // the request never got an answer
      expect(await reasonOf(new Error('Failed to send a request to the Edge Function'))).toBe('Nem értük el a szervert. Ellenőrizd az internetkapcsolatot, és próbáld újra.');
    });

    it('a failure reaches both with the server\'s text, and the next press asks again', async () => {
      const { result } = open();
      // the body of a real response can be read only once
      const json = jest.fn().mockResolvedValueOnce({ error: 'A Pro csomag része.' }).mockRejectedValue(new Error('body used already'));
      await act(async () => {
        const both = [1, 2].map(() => result.current.generatePlanForMatch('b1', 'm1').catch((e: unknown) => e));
        answers[0]({ data: null, error: { context: { status: 403, json } } });
        for (const e of await Promise.all(both)) expect(e).toMatchObject({ message: 'A Pro csomag része.', proRequired: true });
      });
      expect(result.current.error).toBe('A Pro csomag része.');
      await act(async () => {
        const again = result.current.generatePlanForMatch('b1', 'm1');
        expect(supabase.functions.invoke).toHaveBeenCalledTimes(2);
        answers[1]({ data: {}, error: null });
        await again;
      });
      expect(result.current.error).toBeNull();
    });
  });

  it('should parse plans and build a tasks map when fetch returns data', async () => {
    const planRow = {
      id: 'plan-1',
      business_profile_id: 'test-business-id',
      title: 'Test Plan',
      action_tasks: [
        { id: 'task-1', status: 'TODO' },
        { id: 'task-2', status: 'DONE' },
      ],
    };

    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => resolve({ data: [planRow], error: null })),
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
    // `action_tasks` must be split off the plan row into the separate
    // `tasks` map (keyed by plan id) -- the plan object itself must NOT
    // still carry the nested tasks array.
    expect(result.current.plans).toEqual([
      { id: 'plan-1', business_profile_id: 'test-business-id', title: 'Test Plan' },
    ]);
    expect(result.current.tasks).toEqual({
      'plan-1': [
        { id: 'task-1', status: 'TODO' },
        { id: 'task-2', status: 'DONE' },
      ],
    });
  });

  // Round 12-09 (3): the steps of a fully dated plan by due date.
  it('orders each plan\'s tasks by due date', async () => {
    const planRow = {
      id: 'plan-1',
      action_tasks: [
        { id: 'task-1', status: 'todo', order_index: 1, due_date: '2027-01-10' },
        { id: 'task-2', status: 'todo', order_index: 2, due_date: '2026-12-20' },
        { id: 'task-3', status: 'todo', order_index: 3, due_date: '2026-12-10' },
      ],
    };
    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => resolve({ data: [planRow], error: null })),
    };
    (supabase.from as jest.Mock).mockReturnValue(mockFrom);

    const { result } = renderHook(() => useActionPlan('test-business-id'));
    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.tasks['plan-1'].map((t) => t.id)).toEqual(['task-3', 'task-2', 'task-1']);
    // the query itself does not order by due_date: an app on a database before the migration must still load
    expect(mockFrom.order.mock.calls.map((c) => c[0])).not.toContain('due_date');
  });

  it('should optimistically update the local task list after a successful updateTaskStatus', async () => {
    const initialPlanRow = {
      id: 'plan-1',
      action_tasks: [
        { id: 'task-1', status: 'TODO' },
        { id: 'task-2', status: 'TODO' },
      ],
    };

    const mockUpdateEq = jest.fn().mockResolvedValue({ error: null });
    const mockFrom = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      order: jest.fn().mockReturnThis(),
      then: jest.fn().mockImplementation((resolve) => resolve({ data: [initialPlanRow], error: null })),
    };

    (supabase.from as jest.Mock).mockImplementation((table: string) => {
      if (table === 'action_tasks') {
        return { update: jest.fn().mockReturnValue({ eq: mockUpdateEq }) };
      }
      return mockFrom;
    });

    const { result } = renderHook(() => useActionPlan('test-business-id'));

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.tasks['plan-1'].map((t) => t.status)).toEqual(['TODO', 'TODO']);

    await act(async () => {
      await result.current.updateTaskStatus('task-1', 'plan-1', 'DONE' as any);
    });

    // Only the targeted task's status should flip; the sibling task in the
    // same plan must be left untouched.
    expect(result.current.tasks['plan-1']).toEqual([
      expect.objectContaining({ id: 'task-1', status: 'DONE' }),
      expect.objectContaining({ id: 'task-2', status: 'TODO' }),
    ]);
    expect(result.current.error).toBeNull();
  });
});

// Round 12-24 (D3): the chat beside the plan reads it again after closing a step, with no loading screen to hold the user back.
describe('useActionPlan.refreshQuietly', () => {
  const task = (status: string) => ({ id: 't-1', plan_id: 'p-1', title: 'Iratok', status, order_index: 0, due_date: null });
  const plans = (status: string) => ({ data: [{ id: 'p-1', match_id: 'm-1', action_tasks: [task(status)] }], error: null });
  let answers: ((v: unknown) => void)[];
  let saved: (v: unknown) => void;

  beforeEach(() => {
    jest.clearAllMocks();
    answers = [];
    (supabase.from as jest.Mock).mockImplementation((table: string) => {
      if (table === 'action_tasks') return { update: () => ({ eq: () => new Promise((r) => { saved = r; }) }) };
      const query: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'order']) query[k] = () => query;
      query.then = (ok: any, bad: any) => new Promise((r) => { answers.push(r); }).then(ok, bad);
      return query;
    });
  });

  async function opened() {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    await act(async () => {});
    await act(async () => { answers[0](plans('todo')); });
    return result;
  }

  it('a step marked done while the read is on its way is not turned back by the older answer', async () => {
    const result = await opened();
    await act(async () => { void result.current.refreshQuietly(); });
    expect(result.current.loading).toBe(false);
    let marking!: Promise<void>;
    await act(async () => { marking = result.current.updateTaskStatus('t-1', 'p-1', 'done'); });
    await act(async () => { answers[1](plans('todo')); });
    await act(async () => { saved({ error: null }); await marking; });
    // the second read left before the change was saved, so it is not believed either
    await act(async () => { answers[2](plans('todo')); });
    expect(result.current.tasks['p-1'][0].status).toBe('done');
    await act(async () => { answers[3](plans('done')); });
    expect(result.current.tasks['p-1'][0].status).toBe('done');
    expect(answers).toHaveLength(4);
  });

  it('started during a loading read, it ends the loading', async () => {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    await act(async () => { void result.current.refreshQuietly(); });
    expect(result.current.loading).toBe(true);
    await act(async () => { answers[1](plans('done')); });
    await act(async () => { answers[0](plans('todo')); });
    expect(result.current.loading).toBe(false);
    expect(result.current.tasks['p-1'][0].status).toBe('done');
  });
});

// Ellenőr, 2026-12-29: an empty `plans` said "no plan" while the list was on its way and after its read failed, and a
// free account with a plan was shown the Pro offer. The list says of itself whether it is known.
describe('useActionPlan.listState', () => {
  const list = (ids: string[]) => ({ data: ids.map((id) => ({ id, match_id: 'm-' + id, action_tasks: [] })), error: null });
  const FAILED = { data: null, error: new Error('no answer') };
  let answers: ((v: unknown) => void)[];

  beforeEach(() => {
    jest.clearAllMocks();
    answers = [];
    (supabase.from as jest.Mock).mockImplementation(() => {
      const query: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'order']) query[k] = () => query;
      query.then = (ok: any, bad: any) => new Promise((r) => { answers.push(r); }).then(ok, bad);
      return query;
    });
  });

  it('is "reading" until the first answer, then "ready": with plans and with none', async () => {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    expect(result.current.listState).toBe('reading');
    await act(async () => {});
    expect([result.current.listState, result.current.plans]).toEqual(['reading', []]);
    await act(async () => { answers[0](list(['p-1'])); });
    expect([result.current.listState, result.current.plans.map((p) => p.id)]).toEqual(['ready', ['p-1']]);

    const empty = renderHook(() => useActionPlan('bp-2'));
    await act(async () => {});
    await act(async () => { answers[1](list([])); });
    expect([empty.result.current.listState, empty.result.current.plans]).toEqual(['ready', []]);
  });

  it('a first read that fails is "failed", asking again is "reading", and its answer "ready"', async () => {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    await act(async () => {});
    await act(async () => { answers[0](FAILED); });
    expect([result.current.listState, result.current.plans, result.current.error]).toEqual(['failed', [], 'no answer']);
    await act(async () => { void result.current.refetch(); });
    expect(result.current.listState).toBe('reading');
    await act(async () => { answers[1](FAILED); });
    expect(result.current.listState).toBe('failed');
    await act(async () => { void result.current.refetch(); });
    await act(async () => { answers[2](list(['p-1'])); });
    expect([result.current.listState, result.current.plans.map((p) => p.id)]).toEqual(['ready', ['p-1']]);
  });

  it('a list read once stays known while it is read again, and after a later read that fails', async () => {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    await act(async () => {});
    await act(async () => { answers[0](list(['p-1'])); });
    await act(async () => { void result.current.refetch(); });
    expect([result.current.listState, result.current.loading]).toEqual(['ready', true]);
    await act(async () => { answers[1](FAILED); });
    expect([result.current.listState, result.current.plans.map((p) => p.id), result.current.error]).toEqual(['ready', ['p-1'], 'no answer']);
  });

  it('a quiet read: its answer makes the list known, its failure changes nothing', async () => {
    const { result } = renderHook(() => useActionPlan('bp-1'));
    await act(async () => {});
    await act(async () => { answers[0](FAILED); });
    await act(async () => { void result.current.refreshQuietly(); });
    expect(result.current.listState).toBe('failed');
    await act(async () => { answers[1](FAILED); });
    expect(result.current.listState).toBe('failed');
    await act(async () => { void result.current.refreshQuietly(); });
    await act(async () => { answers[2](list([])); });
    expect(result.current.listState).toBe('ready');
    // and a list that is known stays known when a quiet read of it fails
    await act(async () => { void result.current.refreshQuietly(); });
    await act(async () => { answers[3](FAILED); });
    expect(result.current.listState).toBe('ready');
  });

  it('the list of another company is not known from the one read before', async () => {
    let id = 'bp-1';
    const { result, rerender } = renderHook(() => useActionPlan(id));
    await act(async () => {});
    await act(async () => { answers[0](list(['p-1'])); });
    expect(result.current.listState).toBe('ready');
    id = 'bp-2';
    await act(async () => { rerender(); });
    expect(result.current.listState).toBe('reading');
    await act(async () => { answers[1](FAILED); });
    expect(result.current.listState).toBe('failed');
  });

  it('without a company nothing is asked, and the list stays "reading"', async () => {
    const { result } = renderHook(() => useActionPlan(undefined));
    await act(async () => {});
    expect([result.current.listState, answers.length]).toEqual(['reading', 0]);
  });
});
