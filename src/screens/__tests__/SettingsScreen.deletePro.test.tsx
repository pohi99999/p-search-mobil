// P-Search kör 12-03 (Marveen 10136): deleting the account does not cancel a Google Play subscription. A Pro user
// is warned in the delete card, with a way to Play's subscription page; and the account's local chat history goes
// with the account.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Linking } from 'react-native';
import { Button, TextInput } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  SettingsScreen, DELETE_CONFIRM_WORD, DELETE_PRO_WARNING, MANAGE_SUBSCRIPTION_LABEL, PLAY_SUBSCRIPTIONS_URL,
} from '../SettingsScreen';
import { supabase } from '../../lib/supabase';
import { clearStoredChatHistory } from '../../hooks/useCopilotChat';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../types/navigation';

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn(), signOut: jest.fn() },
    from: jest.fn(),
    functions: { invoke: jest.fn() },
  },
}));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '8' }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn() } }));

let mockIsPro = false;
let mockPurchase = false;
let mockUnknown = false;
let mockReading = false;
const mockReload = jest.fn().mockResolvedValue(undefined);
jest.mock('../../context/BillingContext', () => ({
  useBilling: () => ({ isPro: mockIsPro, purchaseOnRecord: mockPurchase, unknown: mockUnknown, reading: mockReading, reload: mockReload, packages: [], isLoading: false, purchasePackage: jest.fn(), restorePurchases: jest.fn() }),
}));

const mockCalls: string[] = [];
jest.mock('../../hooks/useCopilotChat', () => ({
  clearStoredChatHistory: jest.fn(() => { mockCalls.push('clearChat'); return Promise.resolve(); }),
}));

const navigation = {
  canGoBack: jest.fn().mockReturnValue(true),
  goBack: jest.fn(),
  navigate: jest.fn(),
} as unknown as NativeStackNavigationProp<RootStackParamList, 'Settings'>;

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
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <SettingsScreen navigation={navigation} route={{ key: 'settings', name: 'Settings' }} />
      </SafeAreaProvider>,
    );
    mounted.push(component);
    await Promise.resolve();
  });
  return component!;
};

const has = (c: renderer.ReactTestRenderer, testID: string) => c.root.findAll((n) => n.props && n.props.testID === testID).length > 0;
const byLabel = (c: renderer.ReactTestRenderer, label: string) => c.root.findAllByType(Button).find((b) => b.props.accessibilityLabel === label);

describe('account deletion: a running Play subscription, and the local chat history', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCalls.length = 0;
    mockIsPro = false;
    mockPurchase = false;
    mockUnknown = false;
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
    (supabase.auth.signOut as jest.Mock).mockImplementation(() => { mockCalls.push('signOut'); return Promise.resolve({ error: null }); });
    (supabase.from as jest.Mock).mockReturnValue({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { search_frequency: 'weekly', last_scan_at: null, next_scan_at: null }, error: null }),
      update: jest.fn(),
    });
  });

  it('a purchase: the delete card says the account deletion does not cancel the Play subscription, before the delete button', async () => {
    mockIsPro = true;
    mockPurchase = true;
    const c = await render();
    expect(has(c, 'delete-account-pro-warning')).toBe(true);
    expect(JSON.stringify(c.toJSON())).toContain(DELETE_PRO_WARNING);
    const card = c.root.findByProps({ testID: 'delete-account-card' });
    const ids = card.findAll((n) => n.props && typeof n.props.testID === 'string').map((n) => n.props.testID);
    expect(ids.indexOf('delete-account-pro-warning')).toBeLessThan(ids.indexOf('delete-account-open'));
  });

  it('the button opens Play\'s subscription page for this app and product', async () => {
    mockIsPro = true;
    mockPurchase = true;
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const c = await render();
    await act(async () => { byLabel(c, MANAGE_SUBSCRIPTION_LABEL)!.props.onPress(); });
    expect(open).toHaveBeenCalledWith(PLAY_SUBSCRIPTIONS_URL);
    expect(PLAY_SUBSCRIPTIONS_URL).toBe('https://play.google.com/store/account/subscriptions?sku=psearch_pro_monthly&package=com.pohankaestarsa.psearch');
  });

  // Round 12-10, A1: the trial is Pro without a purchase; the card told a user who never gave a card that Play keeps
  // charging it.
  it('a running trial (Pro without a purchase): no warning, no subscription button', async () => {
    mockIsPro = true;
    const c = await render();
    expect(has(c, 'delete-account-card')).toBe(true);
    expect(has(c, 'delete-account-pro-warning')).toBe(false);
    expect(byLabel(c, MANAGE_SUBSCRIPTION_LABEL)).toBeUndefined();
  });

  it('a purchase on record while isPro is false (phone, RevenueCat silent, no running trial): warning and button shown', async () => {
    mockIsPro = false;
    mockPurchase = true;
    const c = await render();
    expect(has(c, 'delete-account-pro-warning')).toBe(true);
    expect(byLabel(c, MANAGE_SUBSCRIPTION_LABEL)).toBeDefined();
  });

  it('the subscription could not be read: the way to Play and the retry, no claim either way', async () => {
    mockUnknown = true;
    const c = await render();
    const text = JSON.stringify(c.toJSON());
    expect(text).not.toContain(DELETE_PRO_WARNING);
    expect(byLabel(c, MANAGE_SUBSCRIPTION_LABEL)).toBeDefined();
    const entry = c.root.findAll((n) => n.props.testID === 'settings-pro-entry')[0];
    expect([entry.props.description, entry.props.accessibilityLabel]).toEqual([undefined, 'P-Search Pro']);
    expect(text).not.toContain('Naponta (Pro)');
    for (const id of ['settings-tier-retry', 'delete-account-tier-retry']) {
      mockReload.mockClear();
      await act(async () => { c.root.findAllByType(Button).find((b) => b.props.testID === id)!.props.onPress(); });
      expect(mockReload).toHaveBeenCalledTimes(1);
    }
    // the account can be deleted all the same
    expect(has(c, 'delete-account-open')).toBe(true);
  });

  it('the subscription is still being read: no offer and no claim, and nothing to retry', async () => {
    mockUnknown = true;
    mockReading = true;
    const c = await render();
    mockReading = false;
    expect(c.root.findAll((n) => n.props.testID === 'settings-pro-entry')[0].props.description).toBeUndefined();
    expect([has(c, 'settings-tier-retry'), has(c, 'delete-account-tier-retry')]).toEqual([false, false]);
    expect(byLabel(c, MANAGE_SUBSCRIPTION_LABEL)).toBeDefined();
  });

  it('free account: no warning, no subscription button', async () => {
    const c = await render();
    expect(has(c, 'delete-account-pro-warning')).toBe(false);
    expect(byLabel(c, MANAGE_SUBSCRIPTION_LABEL)).toBeUndefined();
  });

  it('a successful deletion clears the local chat history, then signs out', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { deleted: true }, error: null });
    const c = await render();
    await act(async () => { byLabel(c, 'Fiók törlésének indítása')!.props.onPress(); });
    const word = c.root.findAllByType(TextInput).find((t) => t.props.testID === 'delete-account-word')!;
    await act(async () => { word.props.onChangeText(DELETE_CONFIRM_WORD); });
    await act(async () => { await byLabel(c, 'Fiók végleges törlése')!.props.onPress(); });
    expect(mockCalls).toEqual(['clearChat', 'signOut']);
  });

  it('a failed deletion keeps the chat history (nothing was deleted on the server)', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: new Error('server down') });
    const c = await render();
    await act(async () => { byLabel(c, 'Fiók törlésének indítása')!.props.onPress(); });
    const word = c.root.findAllByType(TextInput).find((t) => t.props.testID === 'delete-account-word')!;
    await act(async () => { word.props.onChangeText(DELETE_CONFIRM_WORD); });
    await act(async () => { await byLabel(c, 'Fiók végleges törlése')!.props.onPress(); });
    expect(clearStoredChatHistory).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });
});
