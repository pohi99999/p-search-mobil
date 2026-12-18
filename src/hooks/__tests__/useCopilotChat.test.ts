// The Send button did nothing on the phone (vc 14, 2026-10-19): handleSend built the message id with
// crypto.randomUUID(), and React Native / Hermes has no global `crypto` (Expo SDK 56's runtime
// installs TextDecoder, URL, structuredClone, fetch..., not crypto, and no dependency polyfills it).
// Jest runs on Node, where `crypto` exists, so every earlier test passed. These tests remove the
// global the way the device lacks it.
import { renderHook, act } from '../../test-utils/renderHook';
import { useCopilotChat } from '../useCopilotChat';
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
  },
}));

jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() } }));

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
