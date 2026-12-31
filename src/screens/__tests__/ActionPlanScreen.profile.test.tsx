// The plan's screen without a company profile (Ellenőr, 2026-12-30): a failed read of the company left the profile null, and
// the screen said "Nincs kitöltött cégprofilod" and sent a Pro user with plans to fill the form in again. A failed read says
// nothing of whether the account has a company (#451): then the screen offers the read again, in the grant page's words.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button } from 'react-native-paper';
import { ActionPlanScreen } from '../ActionPlanScreen';
import { PLAN_LIST_RETRY_LABEL } from '../GrantDetailScreen';
import { PROFILE_LOAD_FAILED } from '../../lib/loadRetry';
import type { ActionPlanScreenProps } from '../../types/navigation';

jest.mock('../../hooks/usePlanEligibility', () => ({ usePlanEligibility: () => () => null }));
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
const mockGenerate = jest.fn();
const mockRefetch = jest.fn();
const mockRunning = jest.fn();
let mockPlan: { plans: unknown[]; loading: boolean; error: string | null; listState?: 'reading' | 'ready' | 'failed' };
jest.mock('../../hooks/useActionPlan', () => ({
  useActionPlan: () => ({ ...mockPlan, tasks: {}, refetch: mockRefetch, updateTaskStatus: jest.fn(), generatePlanForMatch: mockGenerate, isPlanRunning: mockRunning }),
}));
const mockRefreshProfile = jest.fn();
// one object for every render, as the real context gives
const mockProfile: { profile: { id: string } | null; loading: boolean; failed: boolean; refreshProfile: () => Promise<void>; setProfile: jest.Mock } = {
  profile: null, loading: false, failed: false, refreshProfile: () => mockRefreshProfile(), setProfile: jest.fn(),
};
const mockBilling = { isPro: true, isLoading: false };
jest.mock('../../context/BillingContext', () => ({ useBilling: () => mockBilling }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => mockProfile }));
jest.mock('../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (a: () => void) => a(), dialog: null }) }));
jest.mock('../../hooks/useInterstitialAd', () => ({ useInterstitialAd: () => ({ showAdIfAvailable: (cb: () => void) => cb() }) }));
const mockCard = jest.fn((_props: unknown) => null);
jest.mock('../../components/action-plan/ActionPlanCard', () => ({ ActionPlanCard: (props: unknown) => mockCard(props) }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

const NO_PROFILE = 'Nincs kitöltött cégprofilod.';
const FILL_IN = 'Onboarding kitöltése';
type Params = ActionPlanScreenProps['route']['params'];
const mounted: renderer.ReactTestRenderer[] = [];

async function open(params: Params) {
  let tree: renderer.ReactTestRenderer | undefined;
  const navigation = { navigate: jest.fn(), replace: jest.fn(), setParams: jest.fn(), canGoBack: () => false, goBack: jest.fn() };
  const element = () => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ActionPlanScreen navigation={navigation as unknown as ActionPlanScreenProps['navigation']} route={{ key: 'plan', name: 'ActionPlan', params }} />
    </SafeAreaProvider>
  );
  await act(async () => { tree = renderer.create(element()); });
  mounted.push(tree!);
  const update = async () => { await act(async () => { tree!.update(element()); }); };
  return { tree: tree!, navigation, update };
}

const texts = (tree: renderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());
const buttons = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(Button);
const labelOf = (b: renderer.ReactTestInstance) => (Array.isArray(b.props.children) ? b.props.children.join('') : String(b.props.children)).trim();

describe('ActionPlanScreen without a company profile', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockRunning.mockReturnValue(false);
    mockRefreshProfile.mockResolvedValue(undefined);
    Object.assign(mockProfile, { profile: null, loading: false, failed: false });
    Object.assign(mockBilling, { isPro: true, isLoading: false });
    mockPlan = { plans: [], loading: false, error: null };
  });
  afterEach(() => { act(() => { mounted.splice(0).forEach((t) => t.unmount()); }); jest.useRealTimers(); });

  it('the read of the company failed: "Nem sikerült betölteni. Újra", and no word of a missing profile', async () => {
    mockProfile.failed = true;
    const { tree, navigation } = await open({ matchId: 'm-1' });
    const shown = buttons(tree).map(labelOf);
    expect(shown).toEqual([PLAN_LIST_RETRY_LABEL]);
    expect(PLAN_LIST_RETRY_LABEL).toBe('Nem sikerült betölteni. Újra');
    expect(texts(tree)).not.toContain(NO_PROFILE);
    expect(texts(tree)).not.toContain(FILL_IN);
    // the button is a target of 44 px, and reads the company again; it does not open the form, and makes no plan
    const retry = buttons(tree)[0];
    expect(retry.props.testID).toBe('action-plan-profile-retry');
    expect(mockRefreshProfile).not.toHaveBeenCalled();
    await act(async () => { retry.props.onPress(); });
    expect(mockRefreshProfile).toHaveBeenCalledTimes(1);
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  // Marveen 15251: the button stood alone on an empty screen, with no way back and no word of what did not load.
  it('the read of the company failed: the header with the way back stands over it, and the sentence says what did not load', async () => {
    mockProfile.failed = true;
    const { tree, navigation } = await open({ matchId: 'm-1' });
    const byId = (id: string) => tree.root.findAllByProps({ testID: id })[0];
    expect(byId('action-plan-error').props.children).toBe(PROFILE_LOAD_FAILED);
    expect(PROFILE_LOAD_FAILED).toBe('Nem sikerült betölteni a cégprofilodat');
    await act(async () => { byId('action-plan-back-button').props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('Home');
    // "Frissítés" reads the company here: without it there is no list to read
    await act(async () => { byId('action-plan-refresh').props.onPress(); });
    expect(mockRefreshProfile).toHaveBeenCalledTimes(1);
    expect(mockRefetch).not.toHaveBeenCalled();
    // the Copilot needs the company
    expect(byId('ask-copilot-button')).toBeUndefined();
  });

  it('the same without a grant (the plans tab) and for a free account', async () => {
    mockProfile.failed = true;
    mockBilling.isPro = false;
    const { tree } = await open({});
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
    expect(texts(tree)).not.toContain(NO_PROFILE);
  });

  it('asked to make the plan on opening: after a failed read none is made', async () => {
    mockProfile.failed = true;
    const { tree, update } = await open({ matchId: 'm-1', create: true });
    await update();
    expect(mockGenerate).not.toHaveBeenCalled();
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
  });

  it('the account really has no company (the read went through): the sentence and the way to the form, as before', async () => {
    const { tree, navigation } = await open({ matchId: 'm-1' });
    expect(texts(tree)).toContain(NO_PROFILE);
    const shown = buttons(tree).map(labelOf);
    expect(shown).toEqual([FILL_IN]);
    expect(texts(tree)).not.toContain(PLAN_LIST_RETRY_LABEL);
    await act(async () => { buttons(tree)[0].props.onPress(); });
    expect(navigation.replace).toHaveBeenCalledWith('Onboarding');
    expect(mockRefreshProfile).not.toHaveBeenCalled();
  });

  it('while the company is being read again it waits, and says neither', async () => {
    mockProfile.failed = true;
    mockProfile.loading = true;
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).toContain('Akciótervek betöltése...');
    expect(texts(tree)).not.toContain(NO_PROFILE);
    expect(buttons(tree)).toHaveLength(0);
  });

  it('the second read went through: the retry is gone, and the plans are shown', async () => {
    mockProfile.failed = true;
    const { tree, update } = await open({ matchId: 'm-1' });
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
    Object.assign(mockProfile, { profile: { id: 'bp-1' }, failed: false });
    mockPlan = { plans: [{ id: 'p-1', match_id: 'm-1', title: 'Terv' }], loading: false, error: null };
    await update();
    expect(texts(tree)).not.toContain(PLAN_LIST_RETRY_LABEL);
    expect(texts(tree)).not.toContain(NO_PROFILE);
    expect(mockCard).toHaveBeenCalled();
  });

  it('a read that failed with a profile in hand (a refresh in the background) changes nothing on the screen', async () => {
    Object.assign(mockProfile, { profile: { id: 'bp-1' }, failed: true });
    mockPlan = { plans: [{ id: 'p-1', match_id: 'm-1', title: 'Terv' }], loading: false, error: null };
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).not.toContain(PLAN_LIST_RETRY_LABEL);
    expect(mockCard).toHaveBeenCalled();
  });
});

// The same rule for the list of plans (found on the way, 2026-12-30): after a read that failed, the empty list said "Ehhez a
// pályázathoz még nincs akcióterv" with the button that makes one, so a grant with a plan could get a second.
describe('ActionPlanScreen when the list of plans could not be read', () => {
  const NO_PLAN_YET = 'Ehhez a pályázathoz még nincs akcióterv';
  const NO_PLANS = 'Nincs aktív akcióterved';
  const MAKE = 'Akcióterv készítése';
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockRunning.mockReturnValue(false);
    mockGenerate.mockResolvedValue(undefined);
    Object.assign(mockProfile, { profile: { id: 'bp-1' }, loading: false, failed: false });
    Object.assign(mockBilling, { isPro: true, isLoading: false });
    mockPlan = { plans: [], loading: false, error: 'boom', listState: 'failed' };
  });
  afterEach(() => { act(() => { mounted.splice(0).forEach((t) => t.unmount()); }); jest.useRealTimers(); });

  it('on a grant: the read is offered again, and no plan can be made from here', async () => {
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).not.toContain(NO_PLAN_YET);
    const shown = buttons(tree).map(labelOf);
    expect(shown).toEqual([PLAN_LIST_RETRY_LABEL]);
    expect(shown).not.toContain(MAKE);
    const retry = buttons(tree)[0];
    expect(retry.props.testID).toBe('action-plan-list-retry');
    await act(async () => { retry.props.onPress(); });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(mockGenerate).not.toHaveBeenCalled();
    expect(mockRefreshProfile).not.toHaveBeenCalled();
  });

  it('on the plans tab: not "Nincs aktív akcióterved"', async () => {
    const { tree } = await open({});
    expect(texts(tree)).not.toContain(NO_PLANS);
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
  });

  // Ellenőr 15238: whoever comes back while the plan is being made sees that, though the list could not be read.
  it('while a plan is being made the progress is shown, not the retry; then the retry', async () => {
    let done!: () => void;
    mockRunning.mockReturnValue(true);
    mockGenerate.mockReturnValue(new Promise<void>((r) => { done = r; }));
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).toContain('Akcióterv generálása folyamatban...');
    expect(buttons(tree)).toHaveLength(0);
    await act(async () => { done(); });
    expect(texts(tree)).not.toContain('Akcióterv generálása folyamatban...');
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
  });

  it('for a free account too, with no offer of Pro in its place', async () => {
    mockBilling.isPro = false;
    const { tree } = await open({ matchId: 'm-1' });
    expect(buttons(tree).map(labelOf)).toEqual([PLAN_LIST_RETRY_LABEL]);
    expect(tree.root.findAll((n) => n.props.testID === 'action-plan-about-pro')).toHaveLength(0);
  });

  it('the list was read and is empty: "no plan yet" and the button that makes one, as before', async () => {
    mockPlan = { plans: [], loading: false, error: null, listState: 'ready' };
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).toContain(NO_PLAN_YET);
    expect(buttons(tree).map(labelOf)).toEqual([MAKE]);
    expect(texts(tree)).not.toContain(PLAN_LIST_RETRY_LABEL);
  });

  it('the list was read and is empty, on the plans tab: the sentence and the way to the grants, as before', async () => {
    mockPlan = { plans: [], loading: false, error: null, listState: 'ready' };
    const { tree } = await open({});
    expect(texts(tree)).toContain(NO_PLANS);
    expect(buttons(tree).map(labelOf)).toEqual(['Pályázatok keresése']);
  });

  it('a later read that failed leaves a known list alone: another error does not hide the button', async () => {
    // the hook keeps 'ready' once the list was read; an error then is a step's or a making's own
    mockPlan = { plans: [], loading: false, error: 'boom', listState: 'ready' };
    const { tree } = await open({ matchId: 'm-1' });
    expect(texts(tree)).toContain(NO_PLAN_YET);
    expect(buttons(tree).map(labelOf)).toEqual([MAKE]);
  });

  it('plans in hand are shown whatever the state says', async () => {
    mockPlan = { plans: [{ id: 'p-1', match_id: 'm-1', title: 'Terv' }], loading: false, error: 'boom', listState: 'failed' };
    const { tree } = await open({ matchId: 'm-1' });
    expect(mockCard).toHaveBeenCalled();
    expect(texts(tree)).not.toContain(PLAN_LIST_RETRY_LABEL);
  });
});
