// Ellenőr 15238: the plan was made, and the read of the list after it failed. The list read before said "none", so beside
// "Akcióterv sikeresen legenerálva!" the screen offered to make the plan again. Here with the real hook, over a server that answers
// as the test says.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button } from 'react-native-paper';
import { ActionPlanScreen } from '../ActionPlanScreen';
import { LOAD_RETRY_LABEL } from '../../lib/loadRetry';
import type { ActionPlanScreenProps } from '../../types/navigation';

type Answer = { data: unknown; error: unknown };
const mockLists: Answer[] = [];
const mockInvoke = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => {
      const query: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'order']) query[k] = () => query;
      query.then = (ok: (a: Answer) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(mockLists.shift()!).then(ok, bad);
      return query;
    },
    functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
  },
}));
jest.mock('../../services/events', () => ({ track: jest.fn() }));
jest.mock('../../hooks/usePlanEligibility', () => ({ usePlanEligibility: () => () => null }));
const mockProfile = { profile: { id: 'bp-1' }, loading: false, failed: false };
const mockBilling = { isPro: true, isLoading: false };
jest.mock('../../context/BillingContext', () => ({ useBilling: () => mockBilling }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => mockProfile }));
jest.mock('../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (a: () => void) => a(), dialog: null }) }));
jest.mock('../../hooks/useInterstitialAd', () => ({ useInterstitialAd: () => ({ showAdIfAvailable: (cb: () => void) => cb() }) }));
const mockCard = jest.fn((_props: unknown) => null);
jest.mock('../../components/action-plan/ActionPlanCard', () => ({ ActionPlanCard: (props: unknown) => mockCard(props) }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

const MAKE = 'Akcióterv készítése';
const DONE = 'Akcióterv sikeresen legenerálva!';
const NO_PLAN_YET = 'Ehhez a pályázathoz még nincs akcióterv';
const FAILED: Answer = { data: null, error: new Error('no answer') };
const EMPTY: Answer = { data: [], error: null };
const WITH_PLAN: Answer = { data: [{ id: 'p-1', match_id: 'm-1', title: 'Terv', action_tasks: [] }], error: null };

describe('ActionPlanScreen: the plan was made', () => {
  let tree: renderer.ReactTestRenderer;
  const navigation = { navigate: jest.fn(), setParams: jest.fn(), canGoBack: () => false };
  const open = async () => {
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <ActionPlanScreen navigation={navigation as unknown as ActionPlanScreenProps['navigation']} route={{ key: 'plan', name: 'ActionPlan', params: { matchId: 'm-1' } }} />
        </SafeAreaProvider>,
      );
    });
  };
  const labels = () => tree.root.findAllByType(Button).map((b) => b.props.children);
  const press = async (label: string) => {
    await act(async () => { tree.root.findAllByType(Button).find((b) => b.props.children === label)!.props.onPress(); });
  };
  const text = () => JSON.stringify(tree.toJSON());

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockLists.length = 0;
    mockInvoke.mockResolvedValue({ data: { tasks: [] }, error: null });
  });
  afterEach(() => { act(() => { tree.unmount(); }); jest.useRealTimers(); });

  it('and the read after it failed: the read is offered again, not a second plan; then the plan is there', async () => {
    mockLists.push(EMPTY, FAILED, WITH_PLAN);
    await open();
    expect(labels()).toEqual([MAKE]);
    await press(MAKE);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
    expect(text()).toContain(DONE);
    expect(labels()).toEqual([LOAD_RETRY_LABEL]);
    expect(text()).not.toContain(NO_PLAN_YET);
    await press(LOAD_RETRY_LABEL);
    expect(mockCard).toHaveBeenCalled();
    expect(labels()).toEqual([]);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('and read: the plan is shown', async () => {
    mockLists.push(EMPTY, WITH_PLAN);
    await open();
    await press(MAKE);
    expect(mockCard).toHaveBeenCalled();
    expect(text()).not.toContain(LOAD_RETRY_LABEL);
  });

  it('could not be made: the list read before still counts, and it can be tried again', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { error: 'boom' }, error: null });
    mockLists.push(EMPTY);
    await open();
    await press(MAKE);
    expect(labels()).toEqual([MAKE]);
  });
});
