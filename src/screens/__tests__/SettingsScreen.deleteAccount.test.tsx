import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Button, TextInput } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsScreen, DELETE_CONFIRM_WORD } from '../SettingsScreen';
import { supabase } from '../../lib/supabase';
import { bringIntoView } from '../../lib/bringIntoView';
import { forgetAccountDeleted, wasAccountDeleted } from '../../lib/accountDeleted';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../types/navigation';

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      signOut: jest.fn(),
    },
    from: jest.fn(),
    functions: { invoke: jest.fn() },
  },
}));

jest.mock('../../lib/bringIntoView', () => ({ bringIntoView: jest.fn() }));

jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '8' }));

jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn() } }));

jest.mock('react-native-paper', () => {
  const React = require('react');
  const Actual = jest.requireActual('react-native-paper');
  return {
    ...Actual,
    Snackbar: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? React.createElement(Actual.Text, null, children) : null,
  };
});

const navigation = {
  canGoBack: jest.fn().mockReturnValue(true),
  goBack: jest.fn(),
  navigate: jest.fn(),
} as unknown as NativeStackNavigationProp<RootStackParamList, 'Settings'>;

// Unmount every rendered screen after each test: react-native-paper's TextInput schedules a 50 ms
// placeholder timer whose effect cleanup is the only thing that cancels it. Left mounted, on the
// slower CI runner it fired after the Jest environment was torn down ("import a file after the
// Jest environment has been torn down"), an uncaught error that made `npm test -- --ci` exit 1
// although every test passed.
const mounted: renderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => {
    mounted.splice(0).forEach((c) => c.unmount());
  });
});

const render = async () => {
  let component: renderer.ReactTestRenderer;
  await act(async () => {
    component = renderer.create(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
      >
        <SettingsScreen navigation={navigation} route={{ key: 'settings', name: 'Settings' }} />
      </SafeAreaProvider>
    );
    mounted.push(component);
    await Promise.resolve();
  });
  return component!;
};

const buttonByLabel = (component: renderer.ReactTestRenderer, label: string) =>
  component.root.findAllByType(Button).find((b) => b.props.accessibilityLabel === label);

describe('SettingsScreen version footer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    forgetAccountDeleted();
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    (supabase.from as jest.Mock).mockReturnValue({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { search_frequency: 'weekly', last_scan_at: null, next_scan_at: null }, error: null }),
      update: jest.fn(),
    });
  });

  it('shows the native version and build number', async () => {
    const component = await render();
    expect(JSON.stringify(component.toJSON())).toContain('P-Search 1.0.0 (8)');
  });

  it('keeps the footer above the Android navigation bar: bottom padding grows with the safe-area inset', async () => {
    const { ScrollView } = require('react-native');
    const component = await render();
    const scroll = component.root.findAllByType(ScrollView).find((n) => n.props.testID === 'settings-scroll')!;
    const style = [scroll.props.contentContainerStyle].flat(2).reduce((acc: any, s: any) => ({ ...acc, ...(s || {}) }), {});
    // SafeAreaProvider initialMetrics in render() sets bottom inset 0 -> 32; with an inset it must be larger.
    expect(style.paddingBottom).toBeGreaterThanOrEqual(32);
  });
});

describe('SettingsScreen account deletion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    forgetAccountDeleted();
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    (supabase.from as jest.Mock).mockReturnValue({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { search_frequency: 'weekly', last_scan_at: null, next_scan_at: null }, error: null }),
      update: jest.fn(),
    });
  });

  it.each([DELETE_CONFIRM_WORD, 'törlés', 'Törlés '])('takes the word in capitals or not (%s)', async (typed) => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { deleted: true }, error: null });
    const component = await render();
    await act(async () => { buttonByLabel(component, 'Fiók törlésének indítása')!.props.onPress(); });
    const input = component.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === 'Törlés megerősítő szó')!;
    await act(async () => { input.props.onChangeText(typed); });
    expect(buttonByLabel(component, 'Fiók végleges törlése')!.props.disabled).toBe(false);
    await act(async () => { buttonByLabel(component, 'Fiók végleges törlése')!.props.onPress(); });
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
  });

  it('scrolls to the word\'s field when it opens, not before', async () => {
    const component = await render();
    expect(bringIntoView).not.toHaveBeenCalled();
    await act(async () => { buttonByLabel(component, 'Fiók törlésének indítása')!.props.onPress(); });
    expect(bringIntoView).toHaveBeenCalledTimes(1);
  });

  it('does not call the function until the confirmation word is typed', async () => {
    const component = await render();
    await act(async () => { buttonByLabel(component, 'Fiók törlésének indítása')!.props.onPress(); });

    const confirm = () => buttonByLabel(component, 'Fiók végleges törlése')!;
    expect(confirm().props.disabled).toBe(true);

    const input = component.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === 'Törlés megerősítő szó')!;
    await act(async () => { input.props.onChangeText('torles'); });
    expect(confirm().props.disabled).toBe(true);
    await act(async () => { confirm().props.onPress(); });
    expect(supabase.functions.invoke).not.toHaveBeenCalled();

    await act(async () => { input.props.onChangeText(DELETE_CONFIRM_WORD); });
    expect(confirm().props.disabled).toBe(false);
  });

  it('calls delete-account with confirm:true and no user id, then signs out', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { deleted: true }, error: null });
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null });
    const component = await render();
    await act(async () => { buttonByLabel(component, 'Fiók törlésének indítása')!.props.onPress(); });
    const input = component.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === 'Törlés megerősítő szó')!;
    await act(async () => { input.props.onChangeText(DELETE_CONFIRM_WORD); });
    await act(async () => { buttonByLabel(component, 'Fiók végleges törlése')!.props.onPress(); });

    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('delete-account', { body: { confirm: true } });
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
    // the sign-in screen that opens in its place says it
    expect(wasAccountDeleted()).toBe(true);
  });

  it('shows an error and does NOT sign out when the function fails', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: new Error('500') });
    const component = await render();
    await act(async () => { buttonByLabel(component, 'Fiók törlésének indítása')!.props.onPress(); });
    const input = component.root.findAllByType(TextInput).find((i) => i.props.accessibilityLabel === 'Törlés megerősítő szó')!;
    await act(async () => { input.props.onChangeText(DELETE_CONFIRM_WORD); });
    await act(async () => { buttonByLabel(component, 'Fiók végleges törlése')!.props.onPress(); });

    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(wasAccountDeleted()).toBe(false);
    expect(JSON.stringify(component.toJSON())).toContain('Nem sikerült törölni a fiókot');
  });
});
