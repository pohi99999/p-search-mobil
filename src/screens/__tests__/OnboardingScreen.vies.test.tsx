import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native-paper';
import { OnboardingScreen } from '../OnboardingScreen';
import { supabase } from '../../lib/supabase';

// Edge-to-edge insets (card bc8e4135): tests set mockInsets.bottom to measure the layout.
const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn().mockResolvedValue({ data: { session: null } }) },
    from: jest.fn(),
    functions: { invoke: jest.fn() },
  },
}));
jest.mock('../../components/AdBanner', () => ({ AdBanner: () => null }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

const navigation = { replace: jest.fn(), navigate: jest.fn() } as any;
const input = (root: renderer.ReactTestInstance, label: string) => root.findAllByType(TextInput).find((n) => n.props.label === label)!;

describe('OnboardingScreen VIES pre-fill', () => {
  beforeEach(() => jest.clearAllMocks());

  // Ellenőr's walkthrough, 12-24: the first 8 digits were looked up and called wrong at the same time.
  it.each(['1077338', '10773381', '10773381-2', '12345678-1-12'])('does not call vies-check for a number that is not whole or looks wrong (%s)', async (typed) => {
    let c: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<OnboardingScreen navigation={navigation} />); });
    await act(async () => { input(c!.root, 'Adószám').props.onChangeText(typed); });
    await act(async () => { input(c!.root, 'Adószám').props.onBlur(); });
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('pre-fills an EMPTY company name from a VIES hit and shows the hint, once per number', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { found: true, vat: 'HU10773381', name: 'MAGYAR TELEKOM NYRT', address: 'BUDAPEST' }, error: null });
    let c: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<OnboardingScreen navigation={navigation} />); });
    await act(async () => { input(c!.root, 'Adószám').props.onChangeText('10773381-2-44'); });
    await act(async () => { input(c!.root, 'Adószám').props.onBlur(); });
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(supabase.functions.invoke).toHaveBeenCalledWith('vies-check', { body: { tax_number: '10773381' } });
    expect(input(c!.root, 'Cégnév *').props.value).toBe('MAGYAR TELEKOM NYRT');
    expect(JSON.stringify(c!.toJSON())).toContain('VIES: MAGYAR TELEKOM NYRT, BUDAPEST');
  });

  it('leaves a typed company name alone and shows nothing on a miss', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { found: false, vat: 'HU12345678', name: null, address: null, reason: 'invalid' }, error: null });
    let c: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<OnboardingScreen navigation={navigation} />); });
    await act(async () => { input(c!.root, 'Cégnév *').props.onChangeText('Saját Kft'); });
    await act(async () => { input(c!.root, 'Adószám').props.onChangeText('10773381-2-44'); });
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(input(c!.root, 'Cégnév *').props.value).toBe('Saját Kft');
    expect(JSON.stringify(c!.toJSON())).not.toContain('VIES:');
  });

  it('a found name never overwrites a company name the user already typed', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { found: true, vat: 'HU10773381', name: 'MAGYAR TELEKOM NYRT', address: null }, error: null });
    let c: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<OnboardingScreen navigation={navigation} />); });
    await act(async () => { input(c!.root, 'Cégnév *').props.onChangeText('Saját Kft'); });
    await act(async () => { input(c!.root, 'Adószám').props.onChangeText('10773381-2-44'); });
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    expect(input(c!.root, 'Cégnév *').props.value).toBe('Saját Kft');
  });
});
