import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SIGNED_IN_BEFORE_KEY, rememberSignedIn, useSignedInBefore } from '../signedInBefore';

// Round 12-10: the sign-in screen opens on "Bejelentkezés" on a device that has been signed in before.
describe('signedInBefore', () => {
  const os = Platform.OS;
  const realWindow = (global as any).window;
  const setOS = (v: string) => { (Platform as { OS: string }).OS = v; };
  beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); });
  afterEach(() => { setOS(os); (global as any).window = realWindow; jest.restoreAllMocks(); });

  let seen: boolean[];
  const Probe = () => { seen.push(useSignedInBefore()); return null; };
  const mount = async () => { seen = []; let t!: renderer.ReactTestRenderer; await act(async () => { t = renderer.create(<Probe />); }); return t; };
  const webStorage = (getItem: (k: string) => string | null) => { (global as any).window = { ...realWindow, localStorage: { getItem } }; };

  it('keeps a bare mark and nothing else', async () => {
    await rememberSignedIn();
    expect((AsyncStorage.setItem as jest.Mock).mock.calls).toEqual([['@auth_signed_in_before', '1']]);
    expect(rememberSignedIn).toHaveLength(0); // takes no argument: nothing personal can be handed to it
  });

  it('a storage that refuses the write is no error', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
    await expect(rememberSignedIn()).resolves.toBeUndefined();
  });

  it('phone: false first, true once the mark is read; false without one or with a refusing storage', async () => {
    setOS('android');
    await mount();
    expect(seen).toEqual([false]);
    await AsyncStorage.setItem(SIGNED_IN_BEFORE_KEY, '1');
    await mount();
    expect(seen).toEqual([false, true]);
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('denied'));
    await mount();
    expect(seen).toEqual([false]);
  });

  it('web: the very first render knows it, from the same key', async () => {
    setOS('web');
    webStorage((k) => (k === SIGNED_IN_BEFORE_KEY ? '1' : null));
    await mount();
    expect(seen).toEqual([true]);
    webStorage(() => null);
    await mount();
    expect(seen).toEqual([false]);
    webStorage(() => { throw new Error('denied'); });
    await mount();
    expect(seen).toEqual([false]);
  });

  it('App sets the mark for every session, and the sign-in screen draws behind the status bar itself', () => {
    const app = readFileSync(join(__dirname, '../../../App.tsx'), 'utf8');
    expect(app).toMatch(/onAuthStateChange\(\(_event, session\) => \{[^}]*if \(session\) void rememberSignedIn\(\);/);
    expect(app).toMatch(/name="Auth"[^\n]*layout=\{\(\{ children \}\) => children\}/);
  });
});
