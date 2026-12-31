// Round 12-24 (D3, Péter 22213): on a wide window the Copilot stands beside the action plan. The screen is mounted with
// its real hooks, its card and the real chat; only the server is made up.
import React from 'react';
import { Platform, StyleSheet, TextInput as NativeTextInput, useWindowDimensions } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TextInput } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActionPlanScreen } from '../ActionPlanScreen';
import { CopilotPanel } from '../../components/copilot/CopilotPanel';
import type { ActionPlanScreenProps } from '../../types/navigation';
import { WEB_MAX_CONTENT_WIDTH } from '../../components/WebFrame';
import { WIDE_MIN_WIDTH } from '../../lib/layoutMode';
import { tokens } from '../../config/tokens';
import { contrastRatio } from '../../test-utils/contrast';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn().mockResolvedValue(undefined) }));
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: 'MaterialCommunityIcons' }));
jest.mock('../../hooks/usePlanEligibility', () => ({ usePlanEligibility: () => () => null }));
jest.mock('../../hooks/useInterstitialAd', () => ({ useInterstitialAd: () => ({ showAdIfAvailable: jest.fn() }) }));
jest.mock('../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (a: () => void) => a(), dialog: null }) }));
jest.mock('../../lib/grantWindows', () => ({ fetchGrantWindows: jest.fn().mockResolvedValue([]) }));
jest.mock('../../utils/documentGenerator', () => ({ generateAndSharePDF: jest.fn() }));
jest.mock('../../lib/withWindows', () => ({ withWindows: (g: unknown) => g }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }));
const mockProfile = { profile: { id: 'bp-1' }, loading: false, setProfile: jest.fn() };
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => mockProfile }));

type Step = { id: string; plan_id: string; title: string; description: null; status: string; order_index: number; due_date: null };
let mockSteps: Step[];
let mockPlans: (steps: Step[]) => unknown[];
const mockReadPlans = jest.fn();
const mockReadGrant = jest.fn();
const mockInvoke = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { user: { id: 'u-1' } } } }) },
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (table: string) => {
      if (table === 'grant_matches') return { select: () => ({ eq: (_c: string, id: string) => ({ single: () => mockReadGrant(id) }) }) };
      const query = { select: () => query, eq: () => query, order: () => query, then: (ok: any, bad: any) => mockReadPlans().then(ok, bad) };
      return query;
    },
  },
}));

const DEADLINE = '2027-02-20T00:00:00.000Z';
const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
const mounted: renderer.ReactTestRenderer[] = [];

function windowOf(width: number, platform = 'web') {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => platform });
  (useWindowDimensions as jest.Mock).mockReturnValue({ width, height: 800, scale: 1, fontScale: 1 });
}

async function open(width: number, params: ActionPlanScreenProps['route']['params'] = { matchId: 'm-1', deadline: DEADLINE }, platform = 'web') {
  windowOf(width, platform);
  const navigation = { addListener: jest.fn((_event: string, _listener: () => void) => jest.fn()), navigate: jest.fn(), setParams: jest.fn(), canGoBack: () => true, goBack: jest.fn(), replace: jest.fn() };
  const element = () => (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ActionPlanScreen navigation={navigation as unknown as ActionPlanScreenProps['navigation']} route={{ key: 'plan', name: 'ActionPlan', params }} />
    </SafeAreaProvider>
  );
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element());
  });
  mounted.push(tree);
  const host = (id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id)[0];
  const button = (id: string) => tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  const labelled = (label: string) => tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  const shows = (text: string) => tree.root.findAll((n) => typeof n.type === 'string' && [n.props.children].flat(3).some((c) => typeof c === 'string' && c.includes(text))).length > 0;
  const input = () => tree.root.findAllByType(TextInput)[0];
  const type = (text: string) => act(async () => { input().props.onChangeText(text); });
  const resize = async (w: number) => { windowOf(w, platform); await act(async () => { tree.update(element()); }); };
  const done = (step: string) => tree.root.findAll((n) => n.props.testID === `task-node-${step}` && n.props['aria-checked'] !== undefined)[0].props['aria-checked'];
  /** How many times the input was given the cursor. */
  const focused = () => (tree.root.findByType(NativeTextInput).instance.focus as jest.Mock).mock.calls.length;
  const style = (id: string) => StyleSheet.flatten(host(id).props.style);
  return { tree, navigation, host, button, labelled, shows, input, type, resize, done, focused, style };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 24, 12));
  jest.clearAllMocks();
  mockReadPlans.mockReset(); // an answer a failed test left behind must not reach the next one
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  mockSteps = ['Iratok összegyűjtése', 'Árajánlatok bekérése.', 'Beadás'].map((title, i) => (
    { id: `t-${i + 1}`, plan_id: 'p-1', title, description: null, status: 'todo', order_index: i, due_date: null }));
  mockPlans = (steps) => [{ id: 'p-1', match_id: 'm-1', title: 'Terv', ai_context: {}, created_at: '2026-12-20T10:00:00Z', action_tasks: steps }];
  mockReadPlans.mockImplementation(async () => ({ data: mockPlans(mockSteps.map((s) => ({ ...s }))), error: null }));
  mockReadGrant.mockResolvedValue({ data: { grants: { title: 'Eszközbeszerzés', deadline: DEADLINE } }, error: null });
});
afterEach(() => {
  act(() => { mounted.splice(0).forEach((t) => t.unmount()); });
  Object.defineProperty(Platform, 'OS', os);
  jest.useRealTimers();
});

/** Sends a question; the server's answer closes the first step, as chat-with-gemini does. */
async function askToClose(screen: Awaited<ReturnType<typeof open>>, updated: unknown = true) {
  mockInvoke.mockImplementation(async () => {
    mockSteps[0].status = 'done';
    return { data: { reply: 'Rendben, lezártam.', database_updated: updated }, error: null };
  });
  await screen.type('Az iratok megvannak.');
  await act(async () => { screen.labelled('Üzenet küldése').props.onPress(); });
}

// Marveen 13770: a tablet turned round, a window made narrower and wide again.
describe('a window that crosses the limit', () => {
  const hidden = (screen: Awaited<ReturnType<typeof open>>) => screen.style('chat-column').display === 'none';

  it('hides the chat with its half-written question, which is there when the window is wide again', async () => {
    const screen = await open(1440);
    await screen.type('Félig írt kérd');
    await screen.resize(WIDE_MIN_WIDTH - 1);
    expect(hidden(screen)).toBe(true);
    expect(screen.button('ask-copilot-button')).toBeDefined();
    await screen.resize(1440);
    expect(hidden(screen)).toBe(false);
    expect(screen.input().props.value).toBe('Félig írt kérd');
  });

  it('an answer on its way arrives in the hidden chat', async () => {
    const screen = await open(1440);
    let answer!: (v: unknown) => void;
    mockInvoke.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    await screen.type('Mennyi az önerő?');
    await act(async () => { screen.labelled('Üzenet küldése').props.onPress(); });
    await screen.resize(800);
    await act(async () => { answer({ data: { reply: 'Harminc százalék.' }, error: null }); });
    await screen.resize(1440);
    expect(screen.shows('Harminc százalék.')).toBe(true);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('the chat screen opened on the narrow window gets the question, once and only for its grant', async () => {
    const screen = await open(1440);
    await screen.type('Félig írt kérd');
    await screen.resize(800);
    act(() => { screen.button('ask-copilot-button').props.onPress(); });
    expect(screen.navigation.navigate).toHaveBeenCalledWith('CopilotChat', { matchId: 'm-1' });
    const draftOf = async (matchId: string) => {
      let tree!: renderer.ReactTestRenderer;
      await act(async () => { tree = renderer.create(<CopilotPanel matchId={matchId} profileId="bp-1" />); });
      mounted.push(tree);
      return tree.root.findAllByType(TextInput)[0].props.value;
    };
    expect(await draftOf('m-1')).toBe('Félig írt kérd');
    expect(await draftOf('m-1')).toBe('');
    // it moved: the hidden chat has it no more
    await screen.type('Másik kérdés');
    act(() => { screen.button('ask-copilot-button').props.onPress(); });
    expect(await draftOf('m-2')).toBe('');
    await screen.resize(1440);
    expect(screen.input().props.value).toBe('');
  });

  it('a step closed on the chat screen shows as done in the plan, and what was said there stands in the chat beside it', async () => {
    const screen = await open(1440);
    await screen.resize(800);
    let chat!: renderer.ReactTestRenderer;
    await act(async () => { chat = renderer.create(<CopilotPanel matchId="m-1" profileId="bp-1" />); });
    mounted.push(chat);
    mockInvoke.mockImplementation(async () => {
      mockSteps[0].status = 'done';
      return { data: { reply: 'Rendben, lezártam.', database_updated: true }, error: null };
    });
    await act(async () => { chat.root.findAllByType(TextInput)[0].props.onChangeText('Az iratok megvannak.'); });
    await act(async () => { chat.root.findAll((n) => n.props.accessibilityLabel === 'Üzenet küldése' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    await screen.resize(1440);
    expect(screen.shows('Rendben, lezártam.')).toBe(true);
    expect(screen.done('t-1')).toBe(true);
  });
});

describe('the action plan on a wide window', () => {
  it.each([WIDE_MIN_WIDTH, 1440])('at %s px the Copilot stands beside it, 3 to 2, without a second way to it', async (width) => {
    const { host, button, style, shows } = await open(width);
    expect(style('plan-column').flexGrow).toBe(3);
    expect(style('chat-column').flexGrow).toBe(2);
    expect(style('plan-column').maxWidth).toBeUndefined();
    expect(host('chat-column').props).toMatchObject({ role: 'complementary', 'aria-label': 'Copilot' });
    expect(button('ask-copilot-button')).toBeUndefined();
    expect(button('copilot-chat-back-button')).toBeUndefined();
    expect(shows('Milyen iratok kellenek?')).toBe(true);
  });

  it.each([
    ['a browser just under it', WIDE_MIN_WIDTH - 1, 'web'],
    ['a phone\'s browser', 360, 'web'],
    ['a tablet, however wide', 1280, 'android'],
  ])('%s has the plan alone, with the way to the chat screen, as before', async (_name, width, platform) => {
    const { host, button, navigation, style } = await open(width, { matchId: 'm-1' }, platform);
    expect(host('chat-column')).toBeUndefined();
    expect(style('plan-column').maxWidth).toBeUndefined();
    act(() => { button('ask-copilot-button').props.onPress(); });
    act(() => { button('task-help-t-1').props.onPress(); });
    expect(navigation.navigate.mock.calls).toEqual([['CopilotChat', { matchId: 'm-1' }], ['CopilotChat', { matchId: 'm-1' }]]);
    // from the server only the call itself, once, for the day count (12-31)
    expect(mockReadGrant).toHaveBeenCalledTimes(1);
    expect(mockReadPlans).toHaveBeenCalledTimes(1);
  });

  it('without a plan, or with the plans of every grant, there is one column in the reading width', async () => {
    const all = await open(1440, {});
    expect(all.host('chat-column')).toBeUndefined();
    expect(all.style('plan-column').maxWidth).toBe(WEB_MAX_CONTENT_WIDTH);
    mockPlans = () => [];
    const none = await open(1440);
    expect(none.host('chat-column')).toBeUndefined();
    expect(none.shows('Ehhez a pályázathoz még nincs akcióterv')).toBe(true);
    expect(none.style('plan-column').maxWidth).toBe(WEB_MAX_CONTENT_WIDTH);
  });

  it('opened without the detail view, the day count comes from the grant', async () => {
    const fromLink = await open(1440, { matchId: 'm-1' });
    expect(mockReadGrant).toHaveBeenCalledWith('m-1');
    expect(fromLink.host('action-plan-days')).toBeDefined();
    mockReadGrant.mockClear();
    const fromDetails = await open(1440);
    expect(fromDetails.host('action-plan-days')).toBeDefined();
    expect(mockReadGrant).not.toHaveBeenCalled();
  });

  it.each([['a phone\'s browser', 390, 'web'], ['the app', 390, 'android'], ['a tablet', 800, 'web']])('on %s too', async (_name, width, platform) => {
    const screen = await open(width, { matchId: 'm-1' }, platform);
    expect(mockReadGrant.mock.calls).toEqual([['m-1']]);
    expect(screen.shows('58')).toBe(true);
    expect(screen.shows('nap a beadásig')).toBe(true);
  });

  it('nothing is read when the detail view gave the deadline', async () => {
    await open(390);
    expect(mockReadGrant).not.toHaveBeenCalled();
  });

  it('a deadline that cannot be read leaves the plan without the days', async () => {
    mockReadGrant.mockRejectedValue(new Error('offline'));
    const screen = await open(390, { matchId: 'm-1' });
    expect(screen.shows('nap a beadásig')).toBe(false);
    expect(screen.shows('Iratok összegyűjtése')).toBe(true);
  });

  it('the user\'s own bubbles are night blue only beside the plan', async () => {
    expect(contrastRatio(tokens.onHero, tokens.hero)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.onHero2, tokens.hero)).toBeGreaterThanOrEqual(4.5);
    const screen = await open(1440);
    await askToClose(screen);
    const own = screen.tree.root.findAll((n) => typeof n.type === 'string' && n.props.children === 'Az iratok megvannak.')[0];
    expect(StyleSheet.flatten(own.props.style).color).toBe(tokens.onHero);
    const backgrounds = screen.tree.root.findAll((n) => typeof n.type === 'string').map((n) => StyleSheet.flatten(n.props.style)?.backgroundColor);
    expect(backgrounds.filter((b) => b === tokens.hero).length).toBeGreaterThanOrEqual(2);
  });
});

describe('a step the chat closed', () => {
  it('shows as done beside the chat at once, while the plan stays on the screen', async () => {
    const screen = await open(1440);
    expect(screen.done('t-1')).toBe(false);
    let answer!: (v: unknown) => void;
    mockReadPlans.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await askToClose(screen);
    // being read again: no loading screen, and the answer can be seen
    expect(screen.shows('Akciótervek betöltése')).toBe(false);
    expect(screen.shows('Rendben, lezártam.')).toBe(true);
    await act(async () => { answer({ data: mockPlans(mockSteps), error: null }); });
    expect(screen.done('t-1')).toBe(true);
    expect(screen.host('task-current-t-2')).toBeDefined();
    expect(screen.shows('Rendben, lezártam.')).toBe(true);
  });

  it('an answer that changed nothing does not read the plan again', async () => {
    const screen = await open(1440);
    await askToClose(screen, false);
    expect(mockReadPlans).toHaveBeenCalledTimes(1);
  });

  it('if it cannot be read again, the plan stays as it is and no error is shown', async () => {
    const screen = await open(1440);
    mockReadPlans.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await askToClose(screen);
    expect(mockReadPlans).toHaveBeenCalledTimes(2);
    expect(screen.host('action-plan-error')).toBeUndefined();
    expect(screen.done('t-1')).toBe(false);
  });
});

it('"Frissítés" shows its loading in the plan\'s column; the chat and a started question stay', async () => {
  const screen = await open(1440);
  await screen.type('Félbehagyott kérdés');
  let answer!: (v: unknown) => void;
  mockReadPlans.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  await act(async () => { screen.button('action-plan-refresh').props.onPress(); });
  expect(screen.shows('Akciótervek betöltése')).toBe(true);
  expect(screen.input().props.value).toBe('Félbehagyott kérdés');
  await act(async () => { answer({ data: mockPlans(mockSteps), error: null }); });
  expect(screen.shows('Akciótervek betöltése')).toBe(false);
  expect(screen.input().props.value).toBe('Félbehagyott kérdés');
});

describe('"Segítség" beside the chat', () => {
  const FIRST = 'Hogyan kezdjek hozzá ehhez a lépéshez: „Iratok összegyűjtése”?';
  // the second step's title ends with a full stop of its own
  const SECOND = 'Hogyan kezdjek hozzá ehhez a lépéshez: „Árajánlatok bekérése”?';
  const help = (screen: Awaited<ReturnType<typeof open>>, step: string) => act(async () => { screen.button(`task-help-${step}`).props.onPress(); });

  it('writes the question about the step into the input and puts the cursor there, without sending it', async () => {
    const screen = await open(1440);
    await help(screen, 't-1');
    expect(screen.input().props.value).toBe(FIRST);
    expect(screen.focused()).toBe(1);
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(screen.navigation.navigate).not.toHaveBeenCalled();
  });

  it('leaves a text the user started, and only moves the cursor to it', async () => {
    const screen = await open(1440);
    await screen.type('Mennyi az önerő?');
    await help(screen, 't-1');
    expect(screen.input().props.value).toBe('Mennyi az önerő?');
    expect(screen.focused()).toBe(1);
    // a suggestion the user has added to is the user's text too
    await screen.type('');
    await help(screen, 't-1');
    await screen.type(`${FIRST} Holnapra kell.`);
    await help(screen, 't-1');
    expect(screen.input().props.value).toBe(`${FIRST} Holnapra kell.`);
  });

  it('on the next step takes the place of a suggestion nobody touched', async () => {
    mockSteps[0].status = 'in_progress';
    mockSteps[1].status = 'in_progress';
    const screen = await open(1440);
    await help(screen, 't-1');
    await help(screen, 't-2');
    expect(screen.input().props.value).toBe(SECOND);
  });

  it('while an answer is being written, the cursor goes there when it has arrived', async () => {
    const screen = await open(1440);
    let answer!: (v: unknown) => void;
    mockInvoke.mockImplementation(() => new Promise((r) => { answer = r; }));
    await screen.type('Mennyi az önerő?');
    await act(async () => { screen.labelled('Üzenet küldése').props.onPress(); });
    await help(screen, 't-1');
    expect(screen.input().props.value).toBe(FIRST);
    expect(screen.focused()).toBe(0);
    await act(async () => { answer({ data: { reply: 'Tíz százalék.' }, error: null }); });
    expect(screen.focused()).toBe(1);
    expect(screen.input().props.value).toBe(FIRST);
  });
});

describe('"Segítség" with the chat on its own screen (a phone)', () => {
  const FIRST = 'Hogyan kezdjek hozzá ehhez a lépéshez: „Iratok összegyűjtése”?';
  const SECOND = 'Hogyan kezdjek hozzá ehhez a lépéshez: „Árajánlatok bekérése”?';
  const press = (screen: Awaited<ReturnType<typeof open>>, id: string) => act(async () => { screen.button(id).props.onPress(); });
  /** What the chat screen that opens now has in its input. */
  const draft = async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<CopilotPanel matchId="m-1" profileId="bp-1" />); });
    mounted.push(tree);
    return tree.root.findAllByType(TextInput)[0].props.value;
  };

  it('takes the step\'s question along, unsent; the general button takes none', async () => {
    const screen = await open(390, { matchId: 'm-1' }, 'android');
    await press(screen, 'task-help-t-1');
    expect(screen.navigation.navigate).toHaveBeenCalledWith('CopilotChat', { matchId: 'm-1' });
    expect(await draft()).toBe(FIRST);
    await press(screen, 'ask-copilot-button');
    expect(await draft()).toBe('');
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('works from the list of every plan too', async () => {
    const screen = await open(390, {});
    await press(screen, 'task-help-t-1');
    expect(await draft()).toBe(FIRST);
  });

  it('after a window made narrow, the user\'s own begun text goes first, an untouched suggestion does not', async () => {
    mockSteps[0].status = 'in_progress';
    mockSteps[1].status = 'in_progress';
    const screen = await open(1440);
    await press(screen, 'task-help-t-1');
    await screen.resize(800);
    await press(screen, 'task-help-t-2');
    expect(await draft()).toBe(SECOND);
    await screen.type('Félig írt kérd');
    await press(screen, 'task-help-t-1');
    expect(await draft()).toBe('Félig írt kérd');
  });
});

it('a window made narrower and wide again keeps the plan and brings the chat back', async () => {
  const screen = await open(1440);
  await screen.resize(900);
  expect(screen.style('chat-column').display).toBe('none');
  expect(screen.host('action-plan-steps')).toBeDefined();
  await screen.resize(1440);
  expect(screen.style('chat-column').display).toBeUndefined();
  expect(mockReadPlans).toHaveBeenCalledTimes(1);
});
