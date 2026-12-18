import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Platform, TextInput as NativeTextInput } from 'react-native';
import { TextInput } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthScreen } from '../AuthScreen';
import { AuthModeTabs } from '../../components/auth/AuthModeTabs';
import { CopilotChatScreen } from '../CopilotChatScreen';
import { isSubmitEnter } from '../../lib/enterKey';
import { supabase } from '../../lib/supabase';

// Review 12-18: on the web neither the sign-in nor the chat reacted to Enter, only to the button. The browser's real key
// events are measured on the web build; here the rules.

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      getSession: jest.fn().mockResolvedValue({ data: { session: { user: { id: 'test-user-id' } } } }),
    },
    from: jest.fn(),
    functions: { invoke: jest.fn() },
  },
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockSendText = jest.fn();
let mockChat = { inputText: 'Mennyi önerő kell?', isTyping: false };
jest.mock('../../hooks/useCopilotChat', () => ({
  useCopilotChat: () => ({ messages: [], setInputText: jest.fn(), handleSend: mockSendText, sendText: jest.fn(), ...mockChat }),
}));
jest.mock('../../hooks/useMatchGrant', () => ({ useMatchGrant: () => null }));

const realOS = Platform.OS;
const setOS = (os: string) => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
const realMatchMedia = (window as any).matchMedia;
const pointer = (fine: boolean) => { (window as any).matchMedia = jest.fn(() => ({ matches: fine })); };

/** Everything mounted is unmounted after the test, also when it fails: a screen left alive keeps jest from ending. */
const mounted: renderer.ReactTestRenderer[] = [];
const render = async (el: React.ReactElement) => {
  await act(async () => { mounted.push(renderer.create(el)); });
  return mounted[mounted.length - 1];
};

/** A key press as the browser build hands it over. */
const key = (over: object = {}) => ({ nativeEvent: { key: 'Enter', keyCode: 13, ...over }, preventDefault: jest.fn() });
const NOT_A_SUBMIT: [string, object][] = [
  ['another key', { key: 'a', keyCode: 65 }],
  ['Shift+Enter', { shiftKey: true }],
  ['a held key', { repeat: true }],
  ['an accent being composed', { isComposing: true }],
  ['the composing key code of older browsers', { keyCode: 229 }],
];

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  setOS('web');
  pointer(true);
  mockChat = { inputText: 'Mennyi önerő kell?', isTyping: false };
  (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: null });
  (supabase.auth.signUp as jest.Mock).mockResolvedValue({ data: { user: null, session: {} }, error: null });
});
afterEach(() => {
  act(() => { mounted.splice(0).forEach((c) => c.unmount()); });
  setOS(realOS);
  (window as any).matchMedia = realMatchMedia;
});

describe('isSubmitEnter', () => {
  it('a plain Enter in a browser', () => expect(isSubmitEnter(key())).toBe(true));
  it.each(NOT_A_SUBMIT)('not %s', (_name, over) => expect(isSubmitEnter(key(over))).toBe(false));
  it('never in the phone app', () => {
    setOS('android');
    expect(isSubmitEnter(key())).toBe(false);
  });
});

describe('Enter on the sign-in screen', () => {
  const mount = async (mode: 'signin' | 'signup', email: string, password: string) => {
    const c = await render(<AuthScreen />);
    act(() => { c.root.findByType(AuthModeTabs).props.onChange(mode); });
    const field = (i: number) => c.root.findAllByType(TextInput)[i].props;
    act(() => { field(0).onChangeText(email); });
    act(() => { field(1).onChangeText(password); });
    const press = async (i: number, e = key()) => { await act(async () => { field(i).onKeyPress(e); }); return e; };
    // The mocked native field has one focus mock for all its instances; its contexts say which field got it (see AuthScreen.test).
    const native = c.root.findAllByType(NativeTextInput).map((n) => n.instance);
    const focused = () => native[0].focus.mock.contexts.map((ctx: unknown) => native.indexOf(ctx as any));
    return { press, field, focused };
  };

  it.each([['the password field', 1], ['the e-mail field', 0]])('signs in once from %s', async (_name, i) => {
    const { press } = await mount('signin', 'teszt@pelda.test', 'tesztjelszo1');
    const e = await press(i);
    expect((supabase.auth.signInWithPassword as jest.Mock).mock.calls).toEqual([[{ email: 'teszt@pelda.test', password: 'tesztjelszo1' }]]);
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('on the sign-up tab it signs up, like the button there', async () => {
    const { press } = await mount('signup', 'teszt@pelda.test', 'tesztjelszo1');
    await press(1);
    expect(supabase.auth.signUp).toHaveBeenCalledTimes(1);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('with a short password it marks the field and sends nothing', async () => {
    const { press, field } = await mount('signin', 'teszt@pelda.test', 'rov');
    await press(1);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(field(1).error).toBe(true);
  });

  it('from the e-mail field with no password yet it goes on to the password and marks nothing', async () => {
    const { press, field, focused } = await mount('signin', 'teszt@pelda.test', '');
    const e = await press(0);
    expect(focused()).toEqual([1]);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect([field(0).error, field(1).error]).toEqual([false, false]);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('a second Enter during the request sends nothing more', async () => {
    let finish: (v: object) => void = () => {};
    (supabase.auth.signInWithPassword as jest.Mock).mockReturnValue(new Promise((r) => { finish = r; }));
    const { press } = await mount('signin', 'teszt@pelda.test', 'tesztjelszo1');
    await press(1);
    await press(1);
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ error: null }); });
  });

  it.each(NOT_A_SUBMIT)('not on %s', async (_name, over) => {
    const { press } = await mount('signin', 'teszt@pelda.test', 'tesztjelszo1');
    const e = await press(1, key(over));
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('in the phone app the keyboard works as before', async () => {
    setOS('android');
    const { press } = await mount('signin', 'teszt@pelda.test', 'tesztjelszo1');
    await press(1);
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('Enter in the chat', () => {
  const pressIn = async (e = key()) => {
    const c = await render(<CopilotChatScreen route={{ params: { matchId: null } } as any} navigation={{} as any} />);
    await act(async () => { c.root.findByType(TextInput).props.onKeyPress(e); });
    return e;
  };

  it('sends the message once and writes no new line', async () => {
    const e = await pressIn();
    expect(mockSendText).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it.each(NOT_A_SUBMIT)('does not send on %s', async (_name, over) => {
    const e = await pressIn(key(over));
    expect(mockSendText).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it.each([['empty', { inputText: '  \n', isTyping: false }], ['waiting for an answer', { inputText: 'Még egy', isTyping: true }]])('sends nothing while %s', async (_name, state) => {
    mockChat = state;
    await pressIn();
    expect(mockSendText).not.toHaveBeenCalled();
  });

  it('on a touch screen Enter stays a new line', async () => {
    pointer(false);
    const e = await pressIn();
    expect(mockSendText).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});
