import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PaywallScreen } from '../PaywallScreen';
import { useBilling } from '../../context/BillingContext';
import { useNavigation, useRoute } from '@react-navigation/native';
import { metasOutsideWhitelist, trackCalls } from '../../test-utils/events';
import { Alert } from 'react-native';
import { Button, ActivityIndicator } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { logger } from '../../utils/logger';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import { tokens } from '../../config/tokens';

jest.mock('@react-navigation/native', () => ({
  useNavigation: jest.fn(),
  useRoute: jest.fn(() => ({ params: undefined })),
}));

jest.mock('../../context/BillingContext', () => ({
  useBilling: jest.fn(),
}));

jest.mock('../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../utils/error', () => ({
  getErrorMessage: (err: any) => err.message || 'Hiba történt',
  isPurchasesError: () => false,
}));

// Mock useTheme to prevent errors if internally used by r-n-p
jest.mock('react-native-paper', () => {
  const Actual = jest.requireActual('react-native-paper');
  return {
    ...Actual,
    useTheme: () => ({ colors: { primary: '#000' } }),
  };
});

// Provide timers mock
jest.useFakeTimers();

describe('PaywallScreen', () => {
  const mockNavigation = {
    goBack: jest.fn(),
  };

  const mockBilling = {
    packages: [],
    purchasePackage: jest.fn(),
    restorePurchases: jest.fn(),
    isLoading: false,
    isPro: false,
  };

  const renderWithSafeArea = (children: React.ReactNode) => {
    return renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        {children}
      </SafeAreaProvider>
    );
  };

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    jest.clearAllMocks();
    mockBilling.purchasePackage.mockResolvedValue('purchased');
    mockBilling.restorePurchases.mockResolvedValue({ isPro: true });
    (useNavigation as jest.Mock).mockReturnValue(mockNavigation);
    (useBilling as jest.Mock).mockReturnValue(mockBilling);
    // hide unhelpful react-native-paper warnings about Surface overflow
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.clearAllTimers();
    (console.warn as jest.Mock).mockRestore();
    jest.restoreAllMocks();
  });

  it('the packages could not be read: the retry, not "the purchase is switched off"', async () => {
    const reload = jest.fn().mockResolvedValue(undefined);
    const buttons = (c: renderer.ReactTestRenderer) => c.root.findAllByType(Button).map((b) => b.props.children);
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packagesFailed: true, reload });
    let c!: renderer.ReactTestRenderer;
    await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
    expect(buttons(c)).toEqual(['Nem sikerült betölteni. Újra', 'Korábbi vásárlások visszaállítása']);
    expect(JSON.stringify(c.toJSON())).not.toContain('jelenleg nem elérhető');
    await act(async () => { c.root.findAllByType(Button)[0].props.onPress(); });
    expect(reload).toHaveBeenCalledTimes(1);
    // the store answered, and sells nothing
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packagesFailed: false, reload });
    await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
    expect(buttons(c)).toEqual(['Korábbi vásárlások visszaállítása']);
    expect(JSON.stringify(c.toJSON())).toContain('jelenleg nem elérhető');
  });

  it('the subscription could not be read: no trial, no package to buy, but the retry', async () => {
    const reload = jest.fn().mockResolvedValue(undefined);
    const packages = [{ identifier: '$rc_monthly', product: { title: 'x', priceString: '9 990 Ft' } }];
    const read = { ...mockBilling, packages, trial: { active: false, endsAt: null, available: true, introOfferEligible: true } };
    const buttons = (c: renderer.ReactTestRenderer) => c.root.findAllByType(Button).map((b) => b.props.children);
    (useBilling as jest.Mock).mockReturnValue({ ...read, unknown: true, reload });
    let c!: renderer.ReactTestRenderer;
    await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
    expect(buttons(c)).toEqual(['Nem sikerült betölteni. Újra', 'Korábbi vásárlások visszaállítása']);
    await act(async () => { c.root.findAllByType(Button)[0].props.onPress(); });
    expect(reload).toHaveBeenCalledTimes(1);
    // still being read: no offer, and nothing failed yet
    (useBilling as jest.Mock).mockReturnValue({ ...read, unknown: true, reading: true, reload });
    await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
    expect(buttons(c)).toEqual(['Korábbi vásárlások visszaállítása']);
    expect(c.root.findAllByType(ActivityIndicator).length).toBeGreaterThan(0);
    // the same account, read
    (useBilling as jest.Mock).mockReturnValue({ ...read, unknown: false, reload });
    await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
    expect(buttons(c)).toContain('Előfizetés indítása');
    expect(buttons(c)).not.toContain('Nem sikerült betölteni. Újra');
  });

  // Round 2 (Lumen P1-1): an existing Pro subscriber got "Sikeres Pro előfizetés! 🎉" on every opening, with
  // no way to manage or restore. Now: the manage view; the success screen only right after a purchase.
  describe('a Pro subscriber', () => {
    const { Linking } = require('react-native');
    const { PLAY_SUBSCRIPTIONS_URL } = require('../../components/paywall');
    const byTestID = (c: renderer.ReactTestRenderer, id: string) => c.root.findAll((n) => n.props.testID === id && typeof n.type !== 'string')[0];

    it('an existing subscriber sees the manage view, not the purchase celebration', async () => {
      (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isPro: true });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      const tree = JSON.stringify(c.toJSON());
      expect(tree).toContain('Aktív Pro előfizetés');
      expect(tree).not.toContain('Sikeres Pro előfizetés');
      await act(async () => { byTestID(c, 'active-pro-close').props.onPress(); });
      expect(mockNavigation.goBack).toHaveBeenCalled();
    });

    it('"Előfizetés kezelése" opens the Play subscription page of this app', async () => {
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isPro: true });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      await act(async () => { byTestID(c, 'active-pro-manage').props.onPress(); });
      expect(open).toHaveBeenCalledWith(PLAY_SUBSCRIPTIONS_URL);
      expect(PLAY_SUBSCRIPTIONS_URL).toBe('https://play.google.com/store/account/subscriptions?package=com.pohankaestarsa.psearch');
    });

    it('"Vásárlás visszaállítása" runs the restore with its honest message', async () => {
      const restore = jest.fn().mockResolvedValue({ isPro: true });
      (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isPro: true, restorePurchases: restore });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      await act(async () => { await byTestID(c, 'active-pro-restore').props.onPress(); });
      expect(restore).toHaveBeenCalledTimes(1);
      expect(Alert.alert).toHaveBeenCalledWith('Siker', 'Előfizetés visszaállítva.');
    });

    it('the text button and the note stay at least 4.5:1 on the page background', async () => {
      (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isPro: true });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      expect(contrastRatio(byTestID(c, 'active-pro-restore').props.textColor, tokens.bg)).toBeGreaterThanOrEqual(4.5);
      const note = c.root.findAll((n) => typeof n.props.children === 'string' && n.props.children.startsWith('A lemondás és a fizetési mód'))[0];
      expect(contrastRatio(textColor(note.props.style), tokens.bg)).toBeGreaterThanOrEqual(4.5);
    });

    it('a purchase made on this screen still gets the success screen', async () => {
      const pkg = { identifier: '$rc_monthly', product: { title: 'x', description: 'y', priceString: '2 990 Ft' } };
      const billing = { ...mockBilling, packages: [pkg], purchasePackage: jest.fn().mockResolvedValue('purchased') };
      (useBilling as jest.Mock).mockReturnValue(billing);
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      const buy = c.root.findAllByType(Button).filter((b) => b.props.children === 'Előfizetés indítása')[0];
      await act(async () => { await buy.props.onPress(); });
      // RevenueCat now reports the entitlement
      (useBilling as jest.Mock).mockReturnValue({ ...billing, isPro: true });
      await act(async () => { c.update(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><PaywallScreen /></SafeAreaProvider>); });
      const tree = JSON.stringify(c.toJSON());
      expect(tree).toContain('Sikeres Pro előfizetés! 🎉');
      expect(tree).not.toContain('Aktív Pro előfizetés');
    });

    it('a cancelled purchase does not turn into a celebration later', async () => {
      const pkg = { identifier: '$rc_monthly', product: { title: 'x', description: 'y', priceString: '2 990 Ft' } };
      const billing = { ...mockBilling, packages: [pkg], purchasePackage: jest.fn().mockResolvedValue('cancelled') };
      (useBilling as jest.Mock).mockReturnValue(billing);
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      const buy = c.root.findAllByType(Button).filter((b) => b.props.children === 'Előfizetés indítása')[0];
      await act(async () => { await buy.props.onPress(); });
      (useBilling as jest.Mock).mockReturnValue({ ...billing, isPro: true });
      await act(async () => { c.update(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><PaywallScreen /></SafeAreaProvider>); });
      expect(JSON.stringify(c.toJSON())).not.toContain('Sikeres Pro előfizetés');
    });
  });

  // Card bc8e4135, owner test 2026-10-04: the footer sat under the Android navigation bar
  // (edge-to-edge). The scroll content now clears the bottom inset.
  it('keeps the footer above the navigation-bar inset', () => {
    (useBilling as jest.Mock).mockReturnValue(mockBilling);
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 48 } }}>
          <PaywallScreen />
        </SafeAreaProvider>
      );
    });
    const scroll = tree!.root.find((n) => n.props.testID === 'paywall-scroll' && n.props.contentContainerStyle !== undefined);
    const style = [scroll.props.contentContainerStyle].flat(3).reduce((acc: Record<string, unknown>, x: Record<string, unknown>) => ({ ...acc, ...(x || {}) }), {});
    expect(style.paddingBottom).toBe(24 + 48);
  });

  it('renders loader when isLoading is true', () => {
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isLoading: true });

    let component: renderer.ReactTestRenderer;
    act(() => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const root = component!.root;
    const loader = root.findByType(ActivityIndicator);
    expect(loader).toBeDefined();
  });

  it('renders available packages and handles purchase', async () => {
    const mockPackages = [
      {
        identifier: 'test_pkg',
        product: {
          title: 'Test Pro',
          description: 'Test description',
          priceString: '1000 Ft',
        },
      },
    ];

    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packages: mockPackages });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const root = component!.root;
    const treeStr = JSON.stringify(component!.toJSON());
    // Own label from the package type; the store title ('Test Pro') is never rendered.
    expect(treeStr).toContain('P-Search Pro');
    expect(treeStr).not.toContain('Test Pro');

    const purchaseButtons = root.findAllByType(Button).filter(
      (b) => b.props.children === 'Előfizetés indítása'
    );
    expect(purchaseButtons.length).toBe(1);

    await act(async () => {
      purchaseButtons[0].props.onPress();
    });

    expect(mockBilling.purchasePackage).toHaveBeenCalledWith(mockPackages[0]);
  });

  // Card [G2]: paywall_view with where it was opened from, and purchase_done with the package id only (no price).
  it('opening the offer records paywall_view with the source of the route', async () => {
    (useRoute as jest.Mock).mockReturnValue({ params: { source: 'grant_detail' } });
    await act(async () => { renderWithSafeArea(<PaywallScreen />); });
    expect(trackCalls('paywall_view')).toEqual([['paywall_view', { source: 'grant_detail' }]]);
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  // vc23 (Lumen L7): opened from a grant, the offer names it and its deadline.
  describe('the grant the user came from', () => {
    const has = (c: renderer.ReactTestRenderer, id: string) => c.root.findAll((n) => n.props.testID === id).length > 0;
    const in20days = () => new Date(Date.now() + 20 * 864e5).toISOString();

    it('shows the title and the deadline', async () => {
      (useRoute as jest.Mock).mockReturnValue({ params: { source: 'grant_detail', grantTitle: 'KKV Digitalizációs Támogatás', deadline: in20days() } });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      const text = JSON.stringify(c.toJSON());
      expect(text).toContain('Ehhez a kiíráshoz készülsz:');
      expect(text).toContain('KKV Digitalizációs Támogatás');
      expect(has(c, 'paywall-grant-deadline')).toBe(true);
      expect(text).toMatch(/Beadás: \d{4}\. \d{2}\. \d{2}\. \((még \d+ nap|ma jár le)\)/);
      // the event stays the same: the source only, no title
      expect(trackCalls('paywall_view')).toEqual([['paywall_view', { source: 'grant_detail' }]]);
    });

    it('leaves out a deadline it does not know', async () => {
      (useRoute as jest.Mock).mockReturnValue({ params: { source: 'grant_detail', grantTitle: 'Valami kiírás', deadline: null } });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      expect(has(c, 'paywall-grant-context')).toBe(true);
      expect(has(c, 'paywall-grant-deadline')).toBe(false);
    });

    it('shows no box when opened from elsewhere', async () => {
      (useRoute as jest.Mock).mockReturnValue({ params: { source: 'settings' } });
      let c!: renderer.ReactTestRenderer;
      await act(async () => { c = renderWithSafeArea(<PaywallScreen />); });
      expect(has(c, 'paywall-grant-context')).toBe(false);
    });
  });

  it('a route without a source is recorded as other, not guessed', async () => {
    (useRoute as jest.Mock).mockReturnValue({ params: undefined });
    await act(async () => { renderWithSafeArea(<PaywallScreen />); });
    expect(trackCalls('paywall_view')).toEqual([['paywall_view', { source: 'other' }]]);
  });

  it('a Pro user sees the success view and records no paywall_view', async () => {
    (useRoute as jest.Mock).mockReturnValue({ params: { source: 'settings' } });
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, isPro: true });
    await act(async () => { renderWithSafeArea(<PaywallScreen />); });
    expect(trackCalls('paywall_view')).toEqual([]);
  });

  it('a purchase records purchase_done with the package id, never the price', async () => {
    (useRoute as jest.Mock).mockReturnValue({ params: undefined });
    const pkg = { identifier: '$rc_monthly', product: { title: 'x', description: 'y', priceString: '2 990 Ft' } };
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packages: [pkg] });
    let component: renderer.ReactTestRenderer;
    await act(async () => { component = renderWithSafeArea(<PaywallScreen />); });
    const buy = component!.root.findAllByType(Button).filter((b) => b.props.children === 'Előfizetés indítása')[0];
    await act(async () => { buy.props.onPress(); });
    expect(trackCalls('purchase_done')).toEqual([['purchase_done', { package: '$rc_monthly' }]]);
    expect(JSON.stringify(trackCalls('purchase_done'))).not.toContain('2 990');
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  it('handles purchase error and displays alert', async () => {
    const mockPackages = [
      {
        identifier: 'test_pkg',
        product: { title: 'Test', description: 'Test', priceString: '100' },
      },
    ];

    const mockError = new Error('Test purchase error');
    const failingPurchasePackage = jest.fn().mockRejectedValue(mockError);

    (useBilling as jest.Mock).mockReturnValue({
      ...mockBilling,
      packages: mockPackages,
      purchasePackage: failingPurchasePackage
    });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const purchaseButton = component!.root.findAllByType(Button).find(
      (b) => b.props.children === 'Előfizetés indítása'
    );

    await act(async () => {
      await purchaseButton!.props.onPress();
    });

    expect(failingPurchasePackage).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Vásárlási hiba történt. Kérjük, próbáld újra később.');
    expect(logger.error).toHaveBeenCalledWith('Vásárlási hiba:', 'Test purchase error');
  });

  // The empty branch used to render a hardcoded "Pro Havi Tagság / 1 990 Ft /
  // 7 napos ingyenes próba" card whose purchase button only showed an Alert.
  // Advertising a concrete price and a free trial for a product nobody can buy
  // is deceptive and a Play policy risk, so the empty state must stay silent
  // about price and offer no way to start a purchase.
  // Card [I]: the auto-renewal terms were #9E9E9E at 11 px on #FAFBFD, 2.59:1.
  it('the auto-renewal terms meet WCAG AA on the paywall background', async () => {
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packages: [] });
    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });
    const terms = component!.root.findAll(
      (n) => n.type === 'Text' && typeof n.props.children === 'string' && n.props.children.startsWith('Az előfizetés automatikusan megújul'),
    )[0];
    expect(terms).toBeDefined();
    expect(contrastRatio(textColor(terms.props.style), tokens.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows an honest empty state, with no price and no purchase button, when packages is empty', async () => {
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packages: [] });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const treeStr = JSON.stringify(component!.toJSON());
    expect(treeStr).toContain('Az előfizetés jelenleg nem elérhető');
    expect(treeStr).not.toContain('Pro Havi Tagság');
    expect(treeStr).not.toContain('1 990');
    expect(treeStr).not.toContain('ingyenes próba');

    const purchaseButton = component!.root.findAllByType(Button).find(
      (b) => b.props.children === 'Előfizetés indítása'
    );
    expect(purchaseButton).toBeUndefined();
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('handles successful restore purchases', async () => {
    (useBilling as jest.Mock).mockReturnValue(mockBilling);

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const restoreButton = component!.root.findAllByType(Button).find(
      (b) => b.props.children === 'Korábbi vásárlások visszaállítása'
    );
    expect(restoreButton).toBeDefined();

    await act(async () => {
      await restoreButton!.props.onPress();
    });

    expect(mockBilling.restorePurchases).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Siker', 'Előfizetés visszaállítva.');
  });

  // P-Search kör 2 (Kenshin P1-3): "Siker" only when a Pro subscription came back.
  it('a restore that finds no subscription says so, not "Siker"', async () => {
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, restorePurchases: jest.fn().mockResolvedValue({ isPro: false }) });
    let component: renderer.ReactTestRenderer;
    await act(async () => { component = renderWithSafeArea(<PaywallScreen />); });
    const restore = component!.root.findAllByType(Button).find((b) => b.props.children === 'Korábbi vásárlások visszaállítása');
    await act(async () => { await restore!.props.onPress(); });
    expect(Alert.alert).toHaveBeenCalledWith('Nincs előfizetés', 'Nem találtunk aktív előfizetést ehhez a fiókhoz.');
    expect(Alert.alert).not.toHaveBeenCalledWith('Siker', expect.anything());
  });

  // Kenshin P1-2: purchase_done only for a purchase that went through.
  it.each([
    ['cancelled', null],
    ['failed', ['Hiba', 'Vásárlási hiba történt. Kérjük, próbáld újra később.']],
    ['unavailable', ['Hiba', 'A vásárlás most nem érhető el. Kérjük, próbáld újra később.']],
  ])('a %s purchase records no purchase_done', async (result, alert) => {
    const pkg = { identifier: '$rc_monthly', product: { title: 'x', description: 'y', priceString: '2 990 Ft' } };
    (useBilling as jest.Mock).mockReturnValue({ ...mockBilling, packages: [pkg], purchasePackage: jest.fn().mockResolvedValue(result) });
    let component: renderer.ReactTestRenderer;
    await act(async () => { component = renderWithSafeArea(<PaywallScreen />); });
    const buy = component!.root.findAllByType(Button).filter((b) => b.props.children === 'Előfizetés indítása')[0];
    await act(async () => { await buy.props.onPress(); });
    expect(trackCalls('purchase_done')).toEqual([]);
    if (alert) expect(Alert.alert).toHaveBeenCalledWith(...(alert as [string, string]));
    else expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('handles restore purchases error', async () => {
    const failingRestore = jest.fn().mockRejectedValue(new Error('Test restore error'));
    (useBilling as jest.Mock).mockReturnValue({
      ...mockBilling,
      restorePurchases: failingRestore
    });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderWithSafeArea(<PaywallScreen />);
    });

    const restoreButton = component!.root.findAllByType(Button).find(
      (b) => b.props.children === 'Korábbi vásárlások visszaállítása'
    );

    await act(async () => {
      await restoreButton!.props.onPress();
    });

    expect(failingRestore).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Hiba', 'Visszaállítási hiba történt. Kérjük, próbáld újra később.');
    expect(logger.error).toHaveBeenCalledWith('Visszaállítási hiba:', 'Test restore error');
  });
});

// UX round 2026-12-03 (Lumen #4, #10): the comparison comes before the packages;
// the crown is decoration, not a nameless 76 px button; close and restore are 44 px targets.
describe('PaywallScreen, UX round 2026-12-03', () => {
  const { StyleSheet } = require('react-native');
  const render = async () => {
    (useNavigation as jest.Mock).mockReturnValue({ goBack: jest.fn(), navigate: jest.fn() });
    (useBilling as jest.Mock).mockReturnValue({
      isPro: false, isLoading: false, packages: [{ identifier: 'm', packageType: 'MONTHLY', product: { identifier: 'm', title: 'm', priceString: '2 990 Ft', introPrice: null, discounts: [] } }],
      purchasePackage: jest.fn(), restorePurchases: jest.fn(), refreshCustomerInfo: jest.fn(),
    });
    let c!: renderer.ReactTestRenderer;
    await act(async () => {
      c = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <PaywallScreen />
        </SafeAreaProvider>
      );
    });
    return c;
  };

  // Owner, Telegram 23026 (2027-01-01): the list under the packages said the table a second time.
  it('order: comparison (with the store price), then the packages, and nothing says the table again', async () => {
    const c = await render();
    const text = JSON.stringify(c.toJSON());
    const at = (s: string) => text.indexOf(s);
    expect(at('Havi: 2 990 Ft')).toBeGreaterThan(-1);
    expect(at('Havi: 2 990 Ft')).toBeLessThan(at('Előfizetés indítása'));
    for (const gone of ['Akcióterv és pályázati dokumentum', 'Napi automatikus figyelés', 'Hirdetésmentesség', 'Ingyen naponta 3 keresés']) expect(text).not.toContain(gone);
    for (const once of ['PDF\u2011ben', 'Automatikus figyelés', 'Új keresés', 'Ahányszor módosítod a cégprofilod']) expect(text.split(once)).toHaveLength(2 + (once === 'Automatikus figyelés' || once === 'Új keresés' ? 1 : 0));
  });

  it('the sentence about the renewal and the cancelling stands word for word', async () => {
    const text = JSON.stringify((await render()).toJSON());
    expect(text).toContain('Az előfizetés automatikusan megújul, de bármikor lemondható a Google Play Áruház fiók beállításaiban.');
  });

  it('the crown is hidden decoration, no button; close and restore are 44 px', async () => {
    const c = await render();
    const crown = c.root.findAll((n) => n.props.testID === 'paywall-crown')[0];
    expect(crown.props.accessibilityElementsHidden).toBe(true);
    expect(c.root.findAll((n) => n.props.icon === 'crown')).toHaveLength(0);
    const close = c.root.findAll((n) => n.props.testID === 'paywall-close' && n.props.accessibilityLabel === 'Bezárás')[0];
    expect(StyleSheet.flatten(close.props.style).height).toBeGreaterThanOrEqual(44);
    const restore = c.root.findAllByType(Button).find((b) => b.props.children === 'Korábbi vásárlások visszaállítása')!;
    expect(StyleSheet.flatten(restore.props.contentStyle).minHeight).toBeGreaterThanOrEqual(44);
  });
});

// P-Search kör 12-03: the 14-day trial on the paywall (Kenshin #314 fields).
describe('PaywallScreen, the 14-day trial', () => {
  const pkgM = { identifier: 'm', packageType: 'MONTHLY', product: { identifier: 'm', title: 'm', priceString: '3 990 Ft', subscriptionPeriod: 'P1M', introPrice: { priceString: '2 990 Ft', cycles: 3, periodNumberOfUnits: 1, periodUnit: 'MONTH' }, discounts: [] } };
  const base = { packages: [pkgM], purchasePackage: jest.fn(), restorePurchases: jest.fn(), isLoading: false, isPro: false };
  const trial = (over: any = {}) => ({ active: false, endsAt: null, available: false, introOfferEligible: true, ...over });
  const render = async (billing: any, navigation: object = { goBack: jest.fn(), navigate: jest.fn() }) => {
    (useNavigation as jest.Mock).mockReturnValue(navigation);
    (useBilling as jest.Mock).mockReturnValue(billing);
    let c!: renderer.ReactTestRenderer;
    await act(async () => {
      c = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <PaywallScreen />
        </SafeAreaProvider>
      );
    });
    return c;
  };
  const has = (c: renderer.ReactTestRenderer, id: string) => c.root.findAll((n) => n.props.testID === id).length > 0;

  it('available: the offer stands above the comparison; the store intro price is still offered', async () => {
    const c = await render({ ...base, trial: trial({ available: true }), startTrial: jest.fn() });
    expect(has(c, 'paywall-trial-offer')).toBe(true);
    const text = JSON.stringify(c.toJSON());
    expect(text).toContain('Kérdések az AI-segítőhöz');
    expect(text.indexOf('14 napos ingyenes próba')).toBeLessThan(text.indexOf('Kérdések az AI-segítőhöz'));
    expect(text).toContain('Első 3 hónap 2 990 Ft');
  });

  it('not available (already used, or no data): no offer', async () => {
    const c = await render({ ...base, trial: trial(), startTrial: jest.fn() });
    expect(has(c, 'paywall-trial-offer')).toBe(false);
    const old = await render({ ...base });
    expect(has(old, 'paywall-trial-offer')).toBe(false);
  });

  it('after a trial the store intro price is not offered (introOfferEligible false)', async () => {
    const c = await render({ ...base, trial: trial({ introOfferEligible: false }), startTrial: jest.fn() });
    const text = JSON.stringify(c.toJSON());
    expect(text).toContain('3 990 Ft');
    expect(text).not.toContain('Első 3 hónap');
  });

  it('pressing it: "started" shows the running trial; "used" says so under the button', async () => {
    const startTrial = jest.fn().mockResolvedValue('used');
    const c = await render({ ...base, trial: trial({ available: true }), startTrial });
    const btn = () => c.root.findAll((n) => n.props.testID === 'paywall-trial-start' && typeof n.props.onPress === 'function')[0];
    await act(async () => { await btn().props.onPress(); });
    expect(startTrial).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(c.toJSON())).toContain('Ezen a fiókon a próbát már igénybe vetted.');
  });

  // Round 12-10 (A2): after the start the only button on the screen was "Bezárás".
  const startFrom = async (params: object | undefined) => {
    const navigation = { goBack: jest.fn(), popTo: jest.fn() };
    (useRoute as jest.Mock).mockReturnValue({ params });
    const startTrial = jest.fn(async () => {
      (useBilling as jest.Mock).mockReturnValue({ ...base, isPro: true, subscribed: false, trial: trial({ active: true, endsAt: new Date(2026, 11, 24, 12) }), startTrial });
      return 'started' as const;
    });
    const c = await render({ ...base, trial: trial({ available: true }), startTrial }, navigation);
    const press = (id: string) => c.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
    expect(press('paywall-trial-next')).toBeUndefined();
    await act(async () => { await press('paywall-trial-start').props.onPress(); });
    return { c, navigation, next: press('paywall-trial-next') };
  };
  afterEach(() => { (useRoute as jest.Mock).mockReturnValue({ params: undefined }); });

  it('started from a grant: the way on is that grant\'s action plan, made on opening', async () => {
    const { c, navigation, next } = await startFrom({ source: 'grant_detail', matchId: 'm-1', deadline: '2026-12-30T00:00:00.000Z' });
    expect(JSON.stringify(c.toJSON())).toContain('Elindult a 14 napos próba.');
    expect(JSON.stringify(c.toJSON())).toContain('Elkészítem az akciótervet');
    await act(async () => { next.props.onPress(); });
    expect(navigation.popTo).toHaveBeenCalledWith('ActionPlan', { matchId: 'm-1', deadline: '2026-12-30T00:00:00.000Z', create: true });
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('started from elsewhere (Settings): back to where the user was, no plan is promised', async () => {
    const { c, navigation, next } = await startFrom({ source: 'settings' });
    expect(JSON.stringify(c.toJSON())).not.toContain('Elkészítem az akciótervet');
    await act(async () => { next.props.onPress(); });
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(navigation.popTo).not.toHaveBeenCalled();
  });

  it('a running trial (Pro, not a subscriber): the end date on top and the packages to subscribe, not the manage view', async () => {
    const c = await render({ ...base, isPro: true, subscribed: false, trial: trial({ active: true, endsAt: new Date(2026, 11, 17, 12) }), startTrial: jest.fn() });
    expect(has(c, 'paywall-active-pro')).toBe(false);
    expect(has(c, 'paywall-trial-running')).toBe(true);
    const text = JSON.stringify(c.toJSON());
    expect(text).toContain('Próba: 2026. 12. 17. 12:00-ig. ');
    // opened later, not right after the start: nothing to go on to
    expect(has(c, 'paywall-trial-next')).toBe(false);
    expect(text).toContain('Előfizetés indítása');
    expect(has(c, 'paywall-trial-offer')).toBe(false);
  });

  it('a subscriber (Pro, no running trial) still gets the manage view', async () => {
    const c = await render({ ...base, isPro: true, subscribed: true, trial: trial(), startTrial: jest.fn() });
    expect(has(c, 'paywall-active-pro')).toBe(true);
  });

  // Kenshin #314 d9eee1b: subscribed is the purchase alone.
  it('a subscriber whose trial is still within its 14 days gets the manage view, not the running trial', async () => {
    const c = await render({ ...base, isPro: true, subscribed: true, trial: trial({ active: true, endsAt: new Date(2026, 11, 17, 12) }), startTrial: jest.fn() });
    expect(has(c, 'paywall-active-pro')).toBe(true);
    expect(has(c, 'paywall-trial-running')).toBe(false);
  });

  it('a trial user who has not subscribed (subscribed false) gets the running trial', async () => {
    const c = await render({ ...base, isPro: true, subscribed: false, trial: trial({ active: true, endsAt: new Date(2026, 11, 17, 12) }), startTrial: jest.fn() });
    expect(has(c, 'paywall-trial-running')).toBe(true);
    expect(has(c, 'paywall-active-pro')).toBe(false);
  });
});
