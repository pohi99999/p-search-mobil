// 2026-12-24 (Marveen 13763): with a saved password the labels of the sign-in fields stood on the text Chrome had filled
// in. The page learns of it from an animation's start; the fields themselves still get the value the app has.
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { Platform, TextInput as NativeTextInput } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthScreen } from '../../screens/AuthScreen';
import { AUTOFILL_ANIMATIONS } from '../useAutofilled';

jest.mock('../../lib/supabase', () => ({ supabase: { auth: {} } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const [ON, OFF] = AUTOFILL_ANIMATIONS;
const os = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
const listeners = new Set<(e: unknown) => void>();
let tree: renderer.ReactTestRenderer | undefined;

async function open(platform: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => platform });
  await act(async () => { tree = renderer.create(<AuthScreen />); });
  const field = (i: number) => ({
    // Paper lifts the label for any value; the input under it must keep the app's own
    lifted: !!tree!.root.findAllByType(TextInput)[i].props.value,
    value: tree!.root.findAllByType(NativeTextInput)[i].props.value,
  });
  return { email: () => field(0), password: () => field(1), type: (i: number, text: string) => act(() => { tree!.root.findAllByType(TextInput)[i].props.onChangeText(text); }) };
}
const start = (animationName: string, testid: string) => act(() => { listeners.forEach((l) => l({ animationName, target: { dataset: { testid } } })); });

beforeEach(async () => {
  await AsyncStorage.clear();
  listeners.clear();
  (globalThis as any).document = {
    addEventListener: (name: string, l: (e: unknown) => void) => { if (name === 'animationstart') listeners.add(l); },
    removeEventListener: (_name: string, l: (e: unknown) => void) => { listeners.delete(l); },
  };
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
  Object.defineProperty(Platform, 'OS', os);
  delete (globalThis as any).document;
});

it('a field the browser filled in has its label out of the way, and its value is not touched', async () => {
  const { email, password } = await open('web');
  expect([email(), password()]).toEqual([{ lifted: false, value: '' }, { lifted: false, value: '' }]);
  start(ON, 'auth-email');
  expect([email(), password()]).toEqual([{ lifted: true, value: '' }, { lifted: false, value: '' }]);
  start(ON, 'auth-password');
  expect(password()).toEqual({ lifted: true, value: '' });
  start(OFF, 'auth-email');
  expect(email()).toEqual({ lifted: false, value: '' });
});

it('what the user types, or the browser hands over after the first click, is the value', async () => {
  const { email, type } = await open('web');
  start(ON, 'auth-email');
  type(0, 'ceged');
  expect(email()).toEqual({ lifted: true, value: 'ceged' });
  start(OFF, 'auth-email');
  expect(email()).toEqual({ lifted: true, value: 'ceged' });
});

it('another animation, or another field, changes nothing, and nothing is left behind', async () => {
  const { email, password } = await open('web');
  start('spin', 'auth-email');
  start(ON, 'something-else');
  expect([email().lifted, password().lifted]).toEqual([false, false]);
  act(() => tree!.unmount());
  tree = undefined;
  expect(listeners.size).toBe(0);
});

it('the phone app does not look for it', async () => {
  await open('android');
  expect(listeners.size).toBe(0);
});

it('the page has both animations, on filled and on not filled fields', () => {
  const html = readFileSync(join(__dirname, '../../../public/index.html'), 'utf8').replace(/\s+/g, ' ');
  for (const name of AUTOFILL_ANIMATIONS) expect(html).toContain(`@keyframes ${name} {`);
  expect(html).toContain(`input:-webkit-autofill { animation: ${ON} 1ms; }`);
  expect(html).toContain(`input:not(:-webkit-autofill) { animation: ${OFF} 1ms; }`);
});
