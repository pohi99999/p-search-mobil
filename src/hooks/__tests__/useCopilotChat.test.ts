// The Send button did nothing on the phone (vc 14, 2026-10-19): handleSend built the message id with
// crypto.randomUUID(), and React Native / Hermes has no global `crypto` (Expo SDK 56's runtime
// installs TextDecoder, URL, structuredClone, fetch..., not crypto, and no dependency polyfills it).
// Jest runs on Node, where `crypto` exists, so every earlier test passed. These tests remove the
// global the way the device lacks it.
import { renderHook, act } from '../../test-utils/renderHook';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getChatHistoryStorageKey, useCopilotChat } from '../useCopilotChat';
import { supabase } from '../../lib/supabase';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  getAllKeys: jest.fn().mockResolvedValue([]),
  multiRemove: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { user: { id: 'u-1' } } } }) },
    functions: { invoke: jest.fn() },
    from: (table: string) => mockFrom(table),
  },
}));

jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }));

const mockCompany = jest.fn();
const mockEq = jest.fn();
const mockFrom = jest.fn((_table: string) => {
  const q = { select: () => q, eq: (...a: unknown[]) => { mockEq(...a); return q; }, limit: () => q, maybeSingle: () => mockCompany() };
  return q;
});
const invoke = supabase.functions.invoke as jest.Mock;
const realCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

function withoutCrypto() {
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
}

afterEach(() => {
  if (realCrypto) Object.defineProperty(globalThis, 'crypto', realCrypto);
  jest.clearAllMocks();
});

describe('useCopilotChat.handleSend without a global crypto (React Native / Hermes)', () => {
  it('calls chat-with-gemini with the message and the matchId, and shows both messages', async () => {
    withoutCrypto();
    invoke.mockResolvedValue({ data: { reply: 'Szia, segitek.' }, error: null });
    const { result } = renderHook(() => useCopilotChat('match-42', 'profile-7'));

    act(() => result.current.setInputText('Milyen palyazat van?'));
    await act(async () => { await result.current.handleSend(); });

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('chat-with-gemini', expect.objectContaining({
      body: expect.objectContaining({ message: 'Milyen palyazat van?', match_id: 'match-42', business_profile_id: 'profile-7' }),
    }));
    const texts = result.current.messages.map(m => m.text);
    expect(texts).toContain('Milyen palyazat van?');
    expect(texts).toContain('Szia, segitek.');
    expect(result.current.inputText).toBe('');
    expect(result.current.isTyping).toBe(false);
  });

  it('gives every message a distinct id', async () => {
    withoutCrypto();
    invoke.mockResolvedValue({ data: { reply: 'ok' }, error: null });
    const { result } = renderHook(() => useCopilotChat(null, undefined));
    for (const t of ['egy', 'ketto']) {
      act(() => result.current.setInputText(t));
      await act(async () => { await result.current.handleSend(); });
    }
    const ids = result.current.messages.map(m => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('shows an error message instead of failing silently when the call throws', async () => {
    withoutCrypto();
    invoke.mockRejectedValue(new Error('Network error'));
    const { result } = renderHook(() => useCopilotChat(null, undefined));

    act(() => result.current.setInputText('Hello'));
    await act(async () => { await result.current.handleSend(); });

    const last = result.current.messages[result.current.messages.length - 1];
    expect(last.sender).toBe('ai');
    expect(last.id).toMatch(/^err-/);
    expect(result.current.isTyping).toBe(false);
  });
});

// The list of failed reads, item 8 (12-31): the company's read failed on the screen, and the chat went out without it.
describe('useCopilotChat without a company from the screen', () => {
  const sent = async (profileId?: string) => {
    invoke.mockResolvedValue({ data: { reply: 'ok' }, error: null });
    const { result } = renderHook(() => useCopilotChat(null, profileId));
    await act(async () => {});
    act(() => result.current.setInputText('Milyen pályázat illik a cégemhez?'));
    await act(async () => { await result.current.handleSend(); });
    expect(result.current.messages.map((m) => m.text)).toContain('ok');
    return invoke.mock.calls[0][1].body.business_profile_id;
  };

  it('asks for the user\'s own company before the message goes out', async () => {
    mockCompany.mockResolvedValue({ data: { id: 'b-1' }, error: null });
    expect(await sent()).toBe('b-1');
    expect(mockFrom.mock.calls).toEqual([['business_profiles']]);
    expect(mockEq.mock.calls).toEqual([['user_id', 'u-1']]);
  });

  it('the message goes out without one when there is none, and when it cannot be read', async () => {
    mockCompany.mockResolvedValue({ data: null, error: null });
    expect(await sent()).toBeNull();
    invoke.mockClear();
    mockCompany.mockRejectedValue(new Error('offline'));
    expect(await sent()).toBeNull();
  });

  it('asks nothing when the screen knows the company', async () => {
    expect(await sent('profile-7')).toBe('profile-7');
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

// Card [L]: the free daily chat cap answers 403 chat_daily_limit; the user reads the server's text, not the generic one.
describe('useCopilotChat daily chat cap', () => {
  const capError = (code: string, error: string) => ({
    data: null,
    error: { message: 'Edge Function returned a non-2xx status code', context: { status: 403, json: () => Promise.resolve({ code, error }) } },
  });

  it('shows the server text of chat_daily_limit', async () => {
    invoke.mockResolvedValue(capError('chat_daily_limit', 'Sajnálom, a mai napra elérted a Copilot-üzenetek keretét (20). Holnap újra kérdezhetsz.'));
    const { result } = renderHook(() => useCopilotChat('match-42', 'profile-7'));
    act(() => result.current.setInputText('Kérdés'));
    await act(async () => { await result.current.handleSend(); });
    const last = result.current.messages[result.current.messages.length - 1];
    expect(last.sender).toBe('ai');
    expect(last.text).toBe('Sajnálom, a mai napra elérted a Copilot-üzenetek keretét (20). Holnap újra kérdezhetsz.');
  });

  it('another 403 keeps the generic failure text', async () => {
    invoke.mockResolvedValue(capError('something_else', 'belső részlet'));
    const { result } = renderHook(() => useCopilotChat('match-42', 'profile-7'));
    act(() => result.current.setInputText('Kérdés'));
    await act(async () => { await result.current.handleSend(); });
    const last = result.current.messages[result.current.messages.length - 1];
    expect(last.text).not.toContain('belső részlet');
    expect(last.text).toMatch(/^Sajnálom/);
  });
});

// 63a125ae: nothing stands behind the model any more, so its failure has its own text; the app used to blame the network.
describe('useCopilotChat when the model gives no answer', () => {
  const ask = async (status: number, body: unknown) => {
    invoke.mockResolvedValue({ data: null, error: { message: 'non-2xx', context: { status, json: () => Promise.resolve(body) } } });
    const { result } = renderHook(() => useCopilotChat('match-42', 'profile-7'));
    act(() => result.current.setInputText('Kérdés'));
    await act(async () => { await result.current.handleSend(); });
    return result.current.messages[result.current.messages.length - 1].text;
  };

  it('shows the server text of a 503 with one of our codes', async () => {
    const error = 'Az AI-szolgáltatás átmenetileg túlterhelt, próbáld újra egy perc múlva.';
    expect(await ask(503, { code: 'gemini_busy', error })).toBe(error);
  });

  it('keeps the generic text for any other 503 and for a body it cannot read', async () => {
    expect(await ask(503, { code: 'BOOT_ERROR', error: 'Function failed to start' })).toMatch(/^Sajnálom/);
    expect(await ask(503, null)).toMatch(/^Sajnálom/);
    expect(await ask(500, { code: 'gemini_busy', error: 'belső részlet' })).toMatch(/^Sajnálom/);
  });

  it('sends the user after the connection only when no answer came', async () => {
    for (const status of [403, 500, 503]) {
      expect(await ask(status, { error: 'belső részlet' })).toBe('Sajnálom, a Copilot most nem tudott válaszolni. Próbáld újra egy kicsit később.');
    }
    invoke.mockResolvedValue({ data: null, error: new Error('Failed to send a request to the Edge Function') });
    const { result } = renderHook(() => useCopilotChat('match-42', 'profile-7'));
    await act(async () => { await result.current.sendText('Kérdés'); });
    expect(result.current.messages[result.current.messages.length - 1].text).toContain('Ellenőrizd az internetkapcsolatot');
  });
});

// #429: on a window made narrow the chat beside the plan stays alive, hidden, under the chat screen. Each saved its own
// list over the other's, so a question asked while an answer was on its way took one of the two exchanges away for good.
describe('two open chats about the same grant', () => {
  const getSession = supabase.auth.getSession as jest.Mock;
  const signedIn = (id: string) => ({ data: { session: { user: { id } } } });
  let device: Map<string, string>;
  let answers: Record<string, (text: string, more?: object) => Promise<void>>;

  beforeEach(() => {
    device = new Map();
    answers = {};
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => device.get(key) ?? null);
    (AsyncStorage.setItem as jest.Mock).mockImplementation(async (key: string, value: string) => { device.set(key, value); });
    invoke.mockImplementation((_name: string, { body }: { body: { message: string } }) => new Promise((resolve) => {
      answers[body.message] = (reply, more) => act(async () => { resolve({ data: { reply, ...more }, error: null }); });
    }));
  });
  afterEach(() => {
    (AsyncStorage.getItem as jest.Mock).mockReset().mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockReset().mockResolvedValue(undefined);
    getSession.mockReset().mockResolvedValue(signedIn('u-1'));
  });

  const open = async (matchId: string | null = 'm-1', onDataChanged?: () => void) => {
    const chat = renderHook(() => useCopilotChat(matchId, 'p-1', onDataChanged));
    await act(async () => {});
    return {
      ...chat,
      ask: (text: string) => act(async () => { void chat.result.current.sendText(text); }),
      said: () => chat.result.current.messages.slice(1).map((m) => m.text),
    };
  };
  const stored = (user = 'u-1', matchId: string | null = 'm-1') =>
    (JSON.parse(device.get(getChatHistoryStorageKey(user, matchId)) ?? '[]') as { text: string }[]).slice(1).map((m) => m.text);

  it('asked again on the chat screen after the first answer came: both answers stay', async () => {
    const beside = await open();
    await beside.ask('Első?');
    const screen = await open();
    await answers['Első?']('Első válasz.');
    expect(screen.said()).toEqual(['Első?', 'Első válasz.']);
    await screen.ask('Második?');
    await answers['Második?']('Második válasz.');
    const all = ['Első?', 'Első válasz.', 'Második?', 'Második válasz.'];
    expect(screen.said()).toEqual(all);
    expect(beside.said()).toEqual(all);
    expect(stored()).toEqual(all);
    beside.unmount(); screen.unmount();
  });

  it('left the chat screen before the first answer came: the exchange made there stays', async () => {
    const beside = await open();
    await beside.ask('Első?');
    const screen = await open();
    await screen.ask('Második?');
    await answers['Második?']('Második válasz.');
    screen.unmount();
    await answers['Első?']('Első válasz.');
    const all = ['Első?', 'Második?', 'Második válasz.', 'Első válasz.'];
    expect(beside.said()).toEqual(all);
    expect(stored()).toEqual(all);
    beside.unmount();
  });

  it('an answer that comes after its own chat screen was left stands in the chat beside the plan', async () => {
    const beside = await open();
    const screen = await open();
    await screen.ask('Kérdés?');
    screen.unmount();
    await answers['Kérdés?']('Válasz.');
    expect(beside.said()).toEqual(['Kérdés?', 'Válasz.']);
    expect(stored()).toEqual(['Kérdés?', 'Válasz.']);
    beside.unmount();
  });

  it.each([['without it', true], ['with it', false]])('an answer that comes while the other chat loads the list %s is there once', async (_name, early) => {
    const key = getChatHistoryStorageKey('u-1', 'm-1');
    const beside = await open();
    await beside.ask('Első?');
    const before = device.get(key);
    let loaded!: () => void;
    (AsyncStorage.getItem as jest.Mock).mockImplementation(() => new Promise((resolve) => { loaded = () => resolve(early ? before : device.get(key)); }));
    const screen = await open();
    await answers['Első?']('Első válasz.');
    await act(async () => { loaded(); });
    expect(screen.said()).toEqual(['Első?', 'Első válasz.']);
    expect(stored()).toEqual(['Első?', 'Első válasz.']);
    beside.unmount(); screen.unmount();
  });

  it('a failed answer reaches both chats too', async () => {
    const beside = await open();
    const screen = await open();
    invoke.mockResolvedValue({ data: null, error: new Error('Failed to send a request to the Edge Function') });
    await screen.ask('Kérdés?');
    expect(beside.said()).toEqual(screen.said());
    expect(beside.said()).toHaveLength(2);
    beside.unmount(); screen.unmount();
  });

  it('a step closed in one chat is told to the other, once, and only when something changed', async () => {
    const changedBeside = jest.fn(); const changedScreen = jest.fn();
    const beside = await open('m-1', changedBeside);
    const screen = await open('m-1', changedScreen);
    await screen.ask('Kész?');
    await answers['Kész?']('Igen.', { database_updated: true });
    expect(changedBeside).toHaveBeenCalledTimes(1);
    expect(changedScreen).toHaveBeenCalledTimes(1);
    await screen.ask('Mennyi?');
    await answers['Mennyi?']('Harminc.');
    expect(changedBeside).toHaveBeenCalledTimes(1);
    beside.unmount(); screen.unmount();
  });

  it('nothing goes to the chat of another grant or of another user', async () => {
    const mine = await open('m-1');
    const otherGrant = await open('m-2');
    getSession.mockResolvedValue(signedIn('u-2'));
    const otherUser = await open('m-1');
    await mine.ask('Titkos?');
    await answers['Titkos?']('Válasz.');
    expect(mine.said()).toEqual(['Titkos?', 'Válasz.']);
    expect(otherGrant.said()).toEqual([]);
    expect(otherUser.said()).toEqual([]);
    expect(stored('u-1', 'm-2')).toEqual([]);
    expect(stored('u-2', 'm-1')).toEqual([]);
    mine.unmount(); otherGrant.unmount(); otherUser.unmount();
  });
});
