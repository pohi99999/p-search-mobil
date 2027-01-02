// Round 12-10 (A5): the chat opened with a general greeting on an empty screen, said "a kiválasztott pályázat" without
// naming it, ran under three names and had 10-11 px texts. Now: the grant's title and deadline in the header, three
// questions that go out in one tap, one name.
import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, TextInput } from 'react-native-paper';
import { CopilotChatScreen } from '../CopilotChatScreen';
import { AiReport } from '../../components/AiReport';
import { STARTER_QUESTIONS } from '../../components/copilot/StarterQuestions';
import { COPILOT_WELCOME, handDraft } from '../../hooks/useCopilotChat';
import { QUESTION_WAITS } from '../../components/copilot/CopilotPanel';
import { SCREEN_TITLES } from '../../config/screenTitles';
import { formatChatErrorMessage } from '../../utils/error';
import { supabase } from '../../lib/supabase';
import { logger } from '../../utils/logger';
import { contrastRatio } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn().mockResolvedValue(undefined) }));
const mockBilling = { isPro: false, isLoading: false };
jest.mock('../../context/BillingContext', () => ({ useBilling: () => mockBilling }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: { id: 'bp-1' } }) }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }));
const mockSingle = jest.fn();
const mockEq = jest.fn((..._args: unknown[]) => ({ single: mockSingle }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { user: { id: 'u-1' } } } }) },
    from: jest.fn(() => ({ select: jest.fn(() => ({ eq: (...a: unknown[]) => mockEq(...a) })) })),
    functions: { invoke: jest.fn() },
  },
}));

const TITLE = 'Eszközbeszerzés támogatása mikrovállalkozásoknak';
const invoke = supabase.functions.invoke as jest.Mock;
const mounted: renderer.ReactTestRenderer[] = [];

async function open() {
  let tree!: renderer.ReactTestRenderer;
  const props: any = { route: { params: { matchId: 'm-1' } }, navigation: { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true } };
  await act(async () => { tree = renderer.create(<CopilotChatScreen {...props} />); });
  mounted.push(tree);
  const texts = () => tree.root.findAllByType(Text).map((t) => [t.props.children].flat(3).filter((c: unknown) => typeof c === 'string').join(''));
  const byId = (id: string) => tree.root.findAll((n) => n.props.testID === id);
  const question = (q: string) => tree.root.findAll((n) => n.props.accessibilityLabel === `Kérdés küldése: ${q}` && typeof n.props.onPress === 'function')[0];
  return { tree, texts, byId, question, navigate: props.navigation.navigate as jest.Mock };
}

// The app draws under the phone's navigation buttons (edge to edge): the input must not stand behind them.
it('the input stands above the navigation buttons', async () => {
  const { byId } = await open();
  expect(StyleSheet.flatten(byId('copilot-input-bar')[0].props.style).paddingBottom).toBe(8 + 48);
});

describe('the Copilot says what it is about (A5)', () => {
  // Ellenőr's walkthrough, 12-24: "Holnap újra kérdezhetsz" had no way to the Pro, which has no daily limit.
  describe('the message about the used-up day', () => {
    const limit = { data: null, error: { context: { status: 403, json: async () => ({ code: 'chat_daily_limit', error: 'Sajnálom, a mai napra elérted a Copilot-üzenetek keretét (5). Holnap újra kérdezhetsz.' }) } } };
    afterEach(() => Object.assign(mockBilling, { isPro: false, isLoading: false }));

    it('leads a free account to what the Pro gives', async () => {
      invoke.mockResolvedValue(limit);
      const { question, texts, byId, navigate } = await open();
      await act(async () => { question(STARTER_QUESTIONS[0]).props.onPress(); });
      expect(texts().join(' ')).toContain('Holnap újra kérdezhetsz.');
      act(() => { byId('copilot-about-pro')[0].props.onPress(); });
      expect(navigate).toHaveBeenCalledWith('Paywall');
    });

    it.each([['a Pro account', { isPro: true, isLoading: false }], ['an account not known yet', { isPro: false, isLoading: true }]])('has no such button on %s', async (_name, billing) => {
      Object.assign(mockBilling, billing);
      invoke.mockResolvedValue(limit);
      const { question, texts, byId } = await open();
      await act(async () => { question(STARTER_QUESTIONS[0]).props.onPress(); });
      expect(texts().join(' ')).toContain('Holnap újra kérdezhetsz.');
      expect(byId('copilot-about-pro')).toHaveLength(0);
    });

    it('any other failure has none', async () => {
      invoke.mockResolvedValue({ data: null, error: { context: { status: 503, json: async () => ({ code: 'gemini_busy', error: 'A Copilot most túlterhelt.' }) } } });
      const { question, byId } = await open();
      await act(async () => { question(STARTER_QUESTIONS[0]).props.onPress(); });
      expect(byId('copilot-about-pro')).toHaveLength(0);
    });
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 10, 12));
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    mockSingle.mockResolvedValue({ data: { grants: { title: TITLE, deadline: new Date(2026, 11, 19, 12).toISOString() } }, error: null });
    invoke.mockResolvedValue({ data: { reply: 'A kiírás szerint...' }, error: null });
    (supabase.from as jest.Mock).mockImplementation(() => ({ select: jest.fn(() => ({ eq: (...a: unknown[]) => mockEq(...a) })) }));
  });
  afterEach(() => {
    act(() => { mounted.splice(0).forEach((t) => t.unmount()); });
    jest.useRealTimers();
  });

  it('the header names the grant of this match and its deadline', async () => {
    const { texts, byId } = await open();
    expect(supabase.from).toHaveBeenCalledWith('grant_matches');
    expect(mockEq).toHaveBeenCalledWith('id', 'm-1');
    expect(texts()).toContain(TITLE);
    expect(texts()).not.toContain('Kérdezz a kiválasztott pályázatról');
    // not in the "good" green, which would read as a verdict on the company
    expect(StyleSheet.flatten(byId('copilot-grant-title')[0].props.style).color).toBe(tokens.ink);
    expect(byId('copilot-grant-deadline')[0].props.children).toContain('még 9 nap');
  });

  it('when the grant cannot be read the chat still opens, with the general line and no deadline', async () => {
    mockSingle.mockResolvedValue({ data: null, error: new Error('rls') });
    const { texts, byId, question } = await open();
    expect(texts()).toContain('Kérdezz a kiválasztott pályázatról');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('could not be read'), expect.any(Error));
    expect(byId('copilot-grant-deadline')).toHaveLength(0);
    expect(question(STARTER_QUESTIONS[0])).toBeDefined();
  });

  it('a grant without a deadline shows the title alone', async () => {
    mockSingle.mockResolvedValue({ data: { grants: { title: TITLE, deadline: null } }, error: null });
    const { texts, byId } = await open();
    expect(texts()).toContain(TITLE);
    expect(byId('copilot-grant-deadline')).toHaveLength(0);
  });

  it('a call that cannot be submitted yet says when it opens, as on the details, not the days left', async () => {
    const source_url = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=GINOP_PLUSZ-2.1.3-24';
    const at = (month: number, day: number) => new Date(2027, month, day, 12).toISOString();
    mockSingle.mockResolvedValue({ data: { grants: { title: TITLE, deadline: at(4, 4), source_url } }, error: null });
    const window = { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '', opens_at: at(1, 1), closes_at: at(4, 4), amount_min: null, amount_max: null, checked_on: '2026-12-10' };
    (supabase.from as jest.Mock).mockImplementation((table: string) => ({
      select: () => (table === 'grant_windows' ? Promise.resolve({ data: [window], error: null }) : { eq: () => ({ single: mockSingle }) }),
    }));
    const { byId } = await open();
    expect(byId('copilot-grant-deadline')[0].props.children).toBe(`Nyílik: ${new Date(at(1, 1)).toLocaleDateString('hu-HU')}`);
  });

  it('one tap sends the question about this grant, and the questions go away', async () => {
    const { byId, question, texts } = await open();
    await act(async () => { question('Milyen iratok kellenek?').props.onPress(); });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('chat-with-gemini', { body: expect.objectContaining({ message: 'Milyen iratok kellenek?', match_id: 'm-1', business_profile_id: 'bp-1' }) });
    expect(texts()).toContain('Milyen iratok kellenek?');
    expect(byId('copilot-starters')).toHaveLength(0);
  });

  it('while the answer is on its way the line under the question names who answers (Ellenőr 11617)', async () => {
    let reply!: (r: unknown) => void;
    invoke.mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    const { texts, question } = await open();
    expect(texts()).not.toContain('A Copilot válaszol...');
    await act(async () => { question(STARTER_QUESTIONS[0]).props.onPress(); });
    expect(texts()).toContain('A Copilot válaszol...');
    await act(async () => { reply({ data: { reply: 'A kiírás szerint...' }, error: null }); });
    expect(texts()).not.toContain('A Copilot válaszol...');
  });

  it('a draft in the input survives the tap; sending the draft itself empties the input', async () => {
    const { tree, question } = await open();
    const input = () => tree.root.findByType(TextInput);
    await act(async () => { input().props.onChangeText('félkész kérdés'); });
    await act(async () => { question(STARTER_QUESTIONS[2]).props.onPress(); });
    expect(input().props.value).toBe('félkész kérdés');
    await act(async () => { input().props.right.props.onPress(); });
    expect(input().props.value).toBe('');
    expect(invoke.mock.calls.map((c) => c[1].body.message)).toEqual([STARTER_QUESTIONS[2], 'félkész kérdés']);
  });

  // Round 12-31 (Stratéga 3): the question stood unsent in the input under a greeting, and the press looked lost.
  describe('a question brought from the details', () => {
    const input = (tree: renderer.ReactTestRenderer) => tree.root.findByType(TextInput);

    it('the chat says it waits there, until the user changes it or sends it', async () => {
      handDraft('m-1', 'Mennyi önerő kell?');
      const { tree, texts, byId } = await open();
      expect(input(tree).props.value).toBe('Mennyi önerő kell?');
      expect(texts()).toContain(QUESTION_WAITS);
      expect(invoke).not.toHaveBeenCalled();
      act(() => { input(tree).props.onChangeText('Mennyi önerő kell nekünk?'); });
      expect(byId('copilot-question-waits')).toHaveLength(0);
      act(() => { input(tree).props.onChangeText('Mennyi önerő kell?'); });
      expect(texts()).toContain(QUESTION_WAITS);
      invoke.mockResolvedValue({ data: { reply: 'Válasz.' }, error: null });
      await act(async () => { input(tree).props.right.props.onPress(); });
      expect(byId('copilot-question-waits')).toHaveLength(0);
    });

    it('nothing of it in a chat opened empty, nor over a text typed there', async () => {
      const { tree, byId } = await open();
      expect(byId('copilot-question-waits')).toHaveLength(0);
      act(() => { input(tree).props.onChangeText('Saját kérdés'); });
      expect(byId('copilot-question-waits')).toHaveLength(0);
    });
  });

  it('no questions in a chat that already has one; the old greeting is shown under the new name', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify([
      { id: 'welcome', text: 'Szia! Én vagyok a P-Search AI asszisztense.', sender: 'ai', created_at: '2026-12-01T10:00:00.000Z' },
      { id: 'a', text: 'Régi kérdés', sender: 'user', created_at: '2026-12-01T10:00:00.000Z' },
    ]));
    const old = await open();
    expect(old.byId('copilot-starters')).toHaveLength(0);
    expect(old.texts()).toContain(COPILOT_WELCOME);
    expect(old.texts().join(' ')).not.toContain('asszisztense');
    expect(old.texts()).toContain('Régi kérdés');
  });

  it('without a grant: no questions about one and nothing is read', async () => {
    let tree!: renderer.ReactTestRenderer;
    const props: any = { route: { params: undefined }, navigation: { navigate: jest.fn(), canGoBack: () => true, goBack: jest.fn() } };
    await act(async () => { tree = renderer.create(<CopilotChatScreen {...props} />); });
    mounted.push(tree);
    expect(tree.root.findAll((n) => n.props.testID === 'copilot-starters')).toHaveLength(0);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(tree.root.findAll((n) => n.props.testID === 'copilot-grant-title')[0].props.children).toBe('Kérdezz a felkészülésről');
  });

  // Card d6969957: a call from the full list has no stored match, so the server could not tell which call is meant.
  it('a typed address of a call without a match opens the general chat, not one about "a kiválasztott pályázat"', async () => {
    let tree!: renderer.ReactTestRenderer;
    const props: any = { route: { params: { matchId: 'kiiras-g1' } }, navigation: { navigate: jest.fn(), goBack: jest.fn() } };
    await act(async () => { tree = renderer.create(<CopilotChatScreen {...props} />); });
    mounted.push(tree);
    expect(tree.root.findAll((n) => n.props.testID === 'copilot-grant-title')[0].props.children).toBe('Kérdezz a felkészülésről');
    expect(tree.root.findAll((n) => n.props.testID === 'copilot-starters')).toHaveLength(0);
    expect(supabase.from).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByType(TextInput).props.onChangeText('Mi kell a beadáshoz?'); });
    await act(async () => { tree.root.findAll((n) => n.props.accessibilityLabel === 'Üzenet küldése' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(invoke.mock.calls[0][1].body.match_id).toBeNull();
  });

  it('one name in the header, the greeting, the browser tab and the error; no question asks for a verdict', async () => {
    const { texts } = await open();
    expect(texts()[0]).toBe('Copilot');
    expect(SCREEN_TITLES.CopilotChat).toBe('Copilot | P-Search');
    const said = [...texts(), COPILOT_WELCOME, formatChatErrorMessage(new Error('x'))].join(' ');
    expect(said).not.toMatch(/asszisztens/i);
    expect(STARTER_QUESTIONS.join(' ')).not.toMatch(/jogosult|megfelel a cég/i);
  });

  it('every text is at least 12 px, the questions are 44 px and readable', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify([
      { id: 'b', text: 'Válasz', sender: 'ai', created_at: '2026-12-01T10:00:00.000Z', sources: ['Kiírás'] },
    ]));
    const { tree, question } = await open();
    const sizes = tree.root.findAllByType(Text).map((t) => StyleSheet.flatten(t.props.style)?.fontSize).filter((s) => typeof s === 'number');
    expect(sizes.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...(sizes as number[]))).toBeGreaterThanOrEqual(12);
    const style = question(STARTER_QUESTIONS[0]).props.style;
    expect(StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style).minHeight).toBeGreaterThanOrEqual(44);
    expect(contrastRatio(tokens.accentInk, tokens.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.accentInk, tokens.surface2)).toBeGreaterThanOrEqual(4.5);
  });

  it('every answer of the AI can be reported, and only those: not the greeting, the user\'s words or an error (Marveen 13740)', async () => {
    const at = '2026-12-01T10:00:00.000Z';
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify([
      { id: 'welcome', text: COPILOT_WELCOME, sender: 'ai', created_at: at },
      { id: 'q', text: 'Kérdés', sender: 'user', created_at: at },
      { id: 'a1', text: 'Első válasz', sender: 'ai', created_at: at },
      { id: 'err-1', text: 'Hiba történt', sender: 'ai', created_at: at },
      { id: 'a2', text: 'Második válasz', sender: 'ai', created_at: at },
    ]));
    const { tree } = await open();
    expect(tree.root.findAllByType(AiReport).map((r) => r.props.subject)).toEqual([
      { surface: 'copilot', text: 'Első válasz', matchId: 'm-1' },
      { surface: 'copilot', text: 'Második válasz', matchId: 'm-1' },
    ]);
  });
});
