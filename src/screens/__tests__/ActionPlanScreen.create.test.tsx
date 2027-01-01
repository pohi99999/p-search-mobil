// Round 12-10 (A2): the user asks for the plan on the screen before ("Akcióterv készítése" on the grant, "Elkészítem az
// akciótervet" after starting the trial), so it is made on opening, not behind a second button with the same label. It
// must run once, only when the plans were read and there is none yet for this grant.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, Snackbar } from 'react-native-paper';
import { ActionPlanScreen, PLAN_IS_PRO } from '../ActionPlanScreen';
import { ABOUT_PRO } from '../../components/AboutProButton';
import type { ActionPlanScreenProps } from '../../types/navigation';

jest.mock('../../hooks/usePlanEligibility', () => ({ usePlanEligibility: () => () => null }));
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
const mockGenerate = jest.fn();
const mockRunning = jest.fn();
let mockPlan: { plans: unknown[]; loading: boolean; error: string | null };
jest.mock('../../hooks/useActionPlan', () => ({
  useActionPlan: () => ({ ...mockPlan, tasks: {}, refetch: jest.fn(), updateTaskStatus: jest.fn(), generatePlanForMatch: mockGenerate, isPlanRunning: mockRunning }),
}));
// one object for every render, as the real context gives
const mockProfile = { profile: { id: 'bp-1' }, loading: false };
const mockBilling = { isPro: false, isLoading: false, unknown: false };
jest.mock('../../context/BillingContext', () => ({ useBilling: () => mockBilling }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => mockProfile }));
let mockGate: (action: () => void) => void;
jest.mock('../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (a: () => void) => mockGate(a), dialog: null }) }));
jest.mock('../../hooks/useInterstitialAd', () => ({ useInterstitialAd: () => ({ showAdIfAvailable: (cb: () => void) => cb() }) }));
const mockCard = jest.fn((_props: { onProRequired: () => void }) => null);
jest.mock('../../components/action-plan/ActionPlanCard', () => ({ ActionPlanCard: (props: { onProRequired: () => void }) => mockCard(props) }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

const DEADLINE = '2026-12-20T00:00:00.000Z';
type Params = ActionPlanScreenProps['route']['params'];
const mounted: renderer.ReactTestRenderer[] = [];

/** Mounts the screen; setParams feeds the new params back, as the navigator does. */
async function open(initial: Params) {
  let params = initial;
  let tree: renderer.ReactTestRenderer | undefined;
  const navigation = { navigate: jest.fn(), setParams: jest.fn((p: Partial<Params>) => { params = { ...params, ...p }; }) };
  const element = () => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ActionPlanScreen navigation={navigation as unknown as ActionPlanScreenProps['navigation']} route={{ key: 'plan', name: 'ActionPlan', params }} />
    </SafeAreaProvider>
  );
  await act(async () => { tree = renderer.create(element()); });
  mounted.push(tree!);
  const update = async (plan: Partial<typeof mockPlan> = {}, next: Partial<Params> = {}) => {
    mockPlan = { ...mockPlan, ...plan };
    params = { ...params, ...next };
    await act(async () => { tree!.update(element()); });
  };
  return { tree: tree!, navigation, update };
}

describe('ActionPlanScreen opened with the request to make the plan', () => {
  beforeEach(() => {
    jest.useFakeTimers(); // Paper's snackbar and spinner animate
    jest.clearAllMocks();
    mockGenerate.mockResolvedValue(undefined);
    mockRunning.mockReturnValue(false);
    mockGate = (a) => a();
    Object.assign(mockBilling, { isPro: false, isLoading: false, unknown: false });
    // the first render of the real hook: nothing read yet, and nothing loading yet either
    mockPlan = { plans: [], loading: false, error: null };
  });
  afterEach(() => { act(() => { mounted.splice(0).forEach((t) => t.unmount()); }); jest.useRealTimers(); });

  it('makes it once, after the plans were read and there is none', async () => {
    const { navigation, update } = await open({ matchId: 'm-1', deadline: DEADLINE, create: true });
    expect(mockGenerate).not.toHaveBeenCalled();
    await update({ loading: true });
    expect(mockGenerate).not.toHaveBeenCalled();
    await update({ loading: false });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(mockGenerate).toHaveBeenCalledWith('bp-1', 'm-1');
    expect(navigation.setParams).toHaveBeenCalledWith({ create: undefined });
    // "Frissítés" and later renders do not ask again
    await update({ loading: true });
    await update({ loading: false });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('a plan that exists is shown, not made again', async () => {
    const { update } = await open({ matchId: 'm-1', create: true });
    await update({ loading: true });
    await update({ loading: false, plans: [{ id: 'p-1', match_id: 'm-1' }] });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('a plan of another grant does not stop it', async () => {
    const { update } = await open({ matchId: 'm-1', create: true });
    await update({ loading: true });
    await update({ loading: false, plans: [{ id: 'p-2', match_id: 'm-2' }] });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('when the plans could not be read it does not start (there may be one)', async () => {
    const { update } = await open({ matchId: 'm-1', create: true });
    await update({ loading: true });
    await update({ loading: false, error: 'Network Error' });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  // Owner's decision of 2026-12-30: the plan has one name on its own screen too.
  it('the empty states name the plan as its button does: "akcióterv"', async () => {
    const texts = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => typeof n.type === 'string').flatMap((n) => n.children.filter((c) => typeof c === 'string')).join(' | ');
    const one = await open({ matchId: 'm-1' });
    expect(texts(one.tree)).toContain('Kattints az alábbi gombra, hogy az AI elkészítse számodra a személyre szabott akciótervet!');
    expect(texts(one.tree)).not.toMatch(/felkészülési terv/i);
    const none = await open({});
    expect(texts(none.tree)).toContain('Jelölj meg egy számodra érdekes pályázatot a főképernyőn, hogy elkészíthessük hozzá az akciótervet!');
    expect(texts(none.tree)).not.toMatch(/felkészülési terv/i);
  });

  it('without the request nothing starts by itself; the button does', async () => {
    const { tree, update } = await open({ matchId: 'm-1' });
    await update({ loading: true });
    await update({ loading: false });
    expect(mockGenerate).not.toHaveBeenCalled();
    const button = tree.root.findAllByType(Button).find((b) => b.props.children === 'Akcióterv készítése')!;
    await act(async () => { button.props.onPress(); });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('the Pro gate sends the grant along to the paywall, and the request from there starts it on the open screen', async () => {
    mockGenerate.mockRejectedValueOnce(Object.assign(new Error('Pro'), { proRequired: true }));
    const { navigation, update } = await open({ matchId: 'm-1', deadline: DEADLINE, create: true });
    await update({ loading: true });
    await update({ loading: false });
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'action_plan', matchId: 'm-1', deadline: DEADLINE });
    // the hook keeps the gate's message as its error; the trial was started, the paywall popped to this screen
    await update({ error: 'Az akcióterv a Pro csomag része.' });
    await update({}, { create: true });
    expect(mockGenerate).toHaveBeenCalledTimes(2);
  });

  // Ellenőr 11388 (mutant E8): without the grant the trial started from a plan's PDF would not lead back to it.
  it('a PDF that needs Pro sends the plan\'s own grant to the paywall', async () => {
    const { navigation, update } = await open({ matchId: 'm-1', deadline: DEADLINE });
    await update({ plans: [{ id: 'p-1', match_id: 'm-1', title: 'Terv' }] });
    await act(async () => { mockCard.mock.lastCall![0].onProRequired(); });
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'action_plan', matchId: 'm-1', deadline: DEADLINE });
  });

  it('from the list of every plan too, without a deadline we do not know', async () => {
    const { navigation, update } = await open({});
    await update({ plans: [{ id: 'p-2', match_id: 'm-2', title: 'Terv' }] });
    await act(async () => { mockCard.mock.lastCall![0].onProRequired(); });
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'action_plan', matchId: 'm-2', deadline: null });
  });

  // Ellenőr 11521: back on the screen while the plan is being made, it offered the button again.
  it('whoever comes back while the plan is being made sees that, without a press and without the company questions', async () => {
    let done!: () => void;
    mockRunning.mockImplementation((company: string, match: string) => company === 'bp-1' && match === 'm-1');
    mockGenerate.mockReturnValue(new Promise<void>((r) => { done = r; }));
    mockGate = () => { throw new Error('asked'); };
    const { tree, update } = await open({ matchId: 'm-1', create: true });
    const says = (t: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.children.includes(t)).length > 0;
    await update({ loading: true });
    await update({ loading: false });
    expect(mockGenerate.mock.calls).toEqual([['bp-1', 'm-1']]);
    expect(says('Akcióterv generálása folyamatban...')).toBe(true);
    expect(says('Ehhez a pályázathoz még nincs akcióterv')).toBe(false);
    await act(async () => { done(); });
    expect(says('Akcióterv generálása folyamatban...')).toBe(false);
    expect(says('Akcióterv sikeresen legenerálva!')).toBe(true);
  });

  it('a plan of another grant being made is not shown here, nor on the list of every plan', async () => {
    mockRunning.mockImplementation((_company: string, match: string) => match === 'm-2');
    await open({ matchId: 'm-1' });
    await open({});
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  describe('why the plan could not be made', () => {
    const BUSY = 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.';
    const banner = (tree: renderer.ReactTestRenderer) => tree.root.findAllByProps({ testID: 'action-plan-error' })[0]?.props.children;
    const snackbar = (tree: renderer.ReactTestRenderer) => tree.root.findByType(Snackbar).props;
    const press = async (tree: renderer.ReactTestRenderer) => {
      const button = tree.root.findAllByType(Button).find((b) => b.props.children === 'Akcióterv készítése')!;
      await act(async () => { button.props.onPress(); });
    };

    it('stays on the screen until the next try, and the button is there for it', async () => {
      mockGenerate.mockRejectedValueOnce(Object.assign(new Error(BUSY), { reason: BUSY }));
      const { tree, update } = await open({ matchId: 'm-1' });
      await press(tree);
      await update({ error: BUSY }); // the real hook keeps it as its error
      expect(banner(tree)).toBe(BUSY);
      expect(snackbar(tree).visible).toBe(false);
      let done!: () => void;
      mockGenerate.mockReturnValueOnce(new Promise<void>((r) => { done = r; }));
      await press(tree);
      await update({ error: null });
      expect(banner(tree)).toBeUndefined();
      await act(async () => { done(); });
    });

    it('goes away with a refresh', async () => {
      mockGenerate.mockRejectedValueOnce(Object.assign(new Error(BUSY), { reason: BUSY }));
      const { tree } = await open({ matchId: 'm-1' });
      await press(tree);
      expect(banner(tree)).toBe(BUSY);
      await act(async () => { tree.root.findAllByProps({ testID: 'action-plan-refresh' })[0].props.onPress(); });
      expect(banner(tree)).toBeUndefined();
    });

    it('an error without a reason for the user is not shown as it is', async () => {
      mockGenerate.mockRejectedValueOnce(new Error('duplicate key value'));
      const { tree, update } = await open({ matchId: 'm-1' });
      await press(tree);
      await update({ error: 'duplicate key value' });
      expect(banner(tree)).toMatch(/^Valami nem sikerült/);
      expect(snackbar(tree)).toMatchObject({ visible: true, children: 'Nem sikerült elkészíteni az akciótervet. Kérlek, próbáld újra később.' });
      // the next failure has a reason: the old message does not stand beside it
      mockGenerate.mockRejectedValueOnce(Object.assign(new Error(BUSY), { reason: BUSY }));
      await press(tree);
      expect(banner(tree)).toBe(BUSY);
      expect(snackbar(tree).visible).toBe(false);
    });
  });

  // Ellenőr 11556: the open screen gets another grant (a link, or popTo), so it is not built again by the navigator.
  describe('the open screen switched to another grant', () => {
    const says = (tree: renderer.ReactTestRenderer, t: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.children.includes(t)).length > 0;
    const IN_PROGRESS = 'Akcióterv generálása folyamatban...';
    const DONE = 'Akcióterv sikeresen legenerálva!';

    it('shows that the plan of that grant is being made', async () => {
      mockRunning.mockImplementation((_company: string, match: string) => match === 'm-1');
      mockGenerate.mockReturnValue(new Promise<void>(() => {}));
      const { tree, update } = await open({ matchId: 'm-2' });
      expect(says(tree, IN_PROGRESS)).toBe(false);
      await update({}, { matchId: 'm-1' });
      expect(mockGenerate.mock.calls).toEqual([['bp-1', 'm-1']]);
      expect(says(tree, IN_PROGRESS)).toBe(true);
    });

    it('does not carry over the progress and the message of the grant before', async () => {
      let done!: () => void;
      mockGenerate.mockReturnValue(new Promise<void>((r) => { done = r; }));
      const { tree, update } = await open({ matchId: 'm-1' });
      const button = tree.root.findAllByType(Button).find((b) => b.props.children === 'Akcióterv készítése')!;
      await act(async () => { button.props.onPress(); });
      expect(says(tree, IN_PROGRESS)).toBe(true);
      await update({}, { matchId: 'm-2' });
      expect(says(tree, IN_PROGRESS)).toBe(false);
      expect(says(tree, 'Ehhez a pályázathoz még nincs akcióterv')).toBe(true);
      await act(async () => { done(); });
      expect(says(tree, DONE)).toBe(false);
    });
  });

  // Card d6969957: a call from the full list has no stored match, so a plan for it can only fail on the server.
  it('a typed address of a call without a match shows the plans there are, and offers and starts none for that call', async () => {
    mockPlan = { plans: [], loading: true, error: null };
    const { tree, navigation, update } = await open({ matchId: 'kiiras-g1', create: true });
    await update({ loading: false });
    const labels = tree.root.findAllByType(Button).map((b) => b.props.children);
    expect(labels).toEqual(['Pályázatok keresése', ABOUT_PRO]);
    expect(tree.root.findAll((n) => n.props.testID === 'ask-copilot-button')).toHaveLength(0);
    expect(mockGenerate).not.toHaveBeenCalled();
    await act(async () => { tree.root.findAllByType(Button)[0].props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('Home');
    await update({ plans: [{ id: 'p-1', match_id: 'm-1' }] });
    expect(mockCard).toHaveBeenCalled();
  });

  // Ellenőr's walkthrough, 12-24: the empty list promised a plan to a free account without a word about the Pro.
  it('the empty list tells a free account that a plan is Pro, and leads there', async () => {
    mockPlan = { plans: [], loading: true, error: null };
    const { tree, navigation, update } = await open({});
    await update({ loading: false });
    expect(JSON.stringify(tree.toJSON())).toContain(PLAN_IS_PRO);
    await act(async () => { tree.root.findAll((n) => n.props.testID === 'action-plan-about-pro')[0].props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'action_plan', matchId: undefined, deadline: null });
  });

  it.each([['a Pro account', { isPro: true, isLoading: false }], ['an account not known yet', { isPro: false, isLoading: true }], ['an account whose subscription could not be read', { isPro: false, isLoading: false, unknown: true }]])('the empty list says nothing of it to %s', async (_name, billing) => {
    Object.assign(mockBilling, billing);
    mockPlan = { plans: [], loading: true, error: null };
    const { tree, update } = await open({});
    await update({ loading: false });
    expect(tree.root.findAllByType(Button).map((b) => b.props.children)).toEqual(['Pályázatok keresése']);
    expect(JSON.stringify(tree.toJSON())).not.toContain(PLAN_IS_PRO);
  });

  it('missing company data are asked first, as with the button', async () => {
    let asked: (() => void) | null = null;
    mockGate = (a) => { asked = a; };
    const { update } = await open({ matchId: 'm-1', create: true });
    await update({ loading: true });
    await update({ loading: false });
    expect(mockGenerate).not.toHaveBeenCalled();
    await act(async () => { asked!(); });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });
});
