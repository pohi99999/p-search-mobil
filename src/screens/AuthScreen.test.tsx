import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  ACCOUNT_DELETED, AUTH_FREE_LINE, AuthScreen, FIELD_ERRORS, PASSWORD_MIN_LENGTH, RESET_SENT_MESSAGE, RESET_SENT_TITLE, fieldErrors,
  isEmailNotConfirmed, isRateLimited, UNCONFIRMED_TITLE, RESEND_BUTTON, RESEND_TOO_MANY, RESEND_FAILED, resendSentMessage,
} from './AuthScreen';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../lib/legalLinks';
import { supabase } from '../lib/supabase';
import { bringIntoView } from '../lib/bringIntoView';
import { markAccountDeleted } from '../lib/accountDeleted';
import { Alert, Linking, Platform, TextInput as RNTextInput, StyleSheet } from 'react-native';
import { contrastRatio, textColor } from '../test-utils/contrast';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { tokens } from '../config/tokens';
import { FREE_DAILY_SEARCHES } from '../lib/planLimits';
import { AuthTextButton } from '../components/auth/AuthTextButton';
import { AuthModeTabs } from '../components/auth/AuthModeTabs';
import { SIGNED_IN_BEFORE_KEY } from '../lib/signedInBefore';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      resend: jest.fn(),
    },
  },
}));

jest.mock('../lib/bringIntoView', () => ({ bringIntoView: jest.fn() }));

// The real hook needs the app's provider; the insets here are zero, the hero's own test measures them.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.spyOn(Alert, 'alert').mockImplementation(() => {});

// A successful call marks the device; without this the mark of one test would open the next one's other tab.
beforeEach(() => AsyncStorage.clear());

/** Opens one of the two tabs, as the user does. */
function openTab(component, mode: 'signup' | 'signin') {
  act(() => { component.root.findByType(AuthModeTabs).props.onChange(mode); });
}
/** The screen on its sign-in tab (it opens on sign-up). */
function renderSignIn() {
  let component;
  act(() => { component = renderer.create(<AuthScreen />); });
  openTab(component, 'signin');
  return component;
}

/** The text of a field's error line, or null when it is not shown. */
function fieldError(component, testID: string): string | null {
  const found = component.root.findAll((n) => n.type === HelperText && n.props.testID === testID);
  return found.length ? String(found[0].props.children) : null;
}

describe('AuthScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders correctly', () => {
    const component = renderSignIn();
    expect(component.toJSON()).toBeTruthy();
  });

  it('prevents sign in with invalid email', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('invalidemail');
      textInputs[1].props.onChangeText('password123');
    });

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Bejelentkezés');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    // Round 6 (P1-4): under the field, not in a dialog.
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(fieldError(component, 'auth-email-error')).toBe(FIELD_ERRORS.emailInvalid);
    expect(component.root.findByProps({ testID: 'auth-email' }).props.error).toBe(true);
    expect(fieldError(component, 'auth-password-error')).toBeNull();
  });

  it('prevents sign in with short password', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('123');
    });

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Bejelentkezés');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordShort);
    expect(component.root.findByProps({ testID: 'auth-password' }).props.error).toBe(true);
    expect(fieldError(component, 'auth-email-error')).toBeNull();
  });

  // Round 6 follow-up (Ellenőr 9246 remark 1): the first wrong field gets the focus, and no jest test said so (a mutant
  // that focused the password field instead of the e-mail field stayed green). Jest's react-native mock of TextInput
  // has ONE focus jest.fn shared by all its instances, so which field was focused is read from mock.contexts (the
  // `this` of each call).
  describe('the focus goes to the first wrong field', () => {
    const mountForFocus = () => {
      const component = renderSignIn();
      const [email, password] = component.root.findAllByType(RNTextInput).map((n: any) => n.instance);
      const focused = (): string[] => (email.focus as jest.Mock).mock.contexts.map((ctx: unknown) => (ctx === email ? 'email' : ctx === password ? 'password' : 'other'));
      const press = async (label: string) => {
        const btn = [...component.root.findAllByType(Button), ...component.root.findAllByType(AuthTextButton)].find((b: any) => b.props.children === label);
        await act(async () => { await btn.props.onPress(); });
      };
      const type = (i: number, value: string) => act(() => { component.root.findAllByType(TextInput)[i].props.onChangeText(value); });
      return { component, focused, press, type, email, password };
    };

    it('the mock tells the two fields apart (the instances differ, and the focus is one shared mock)', () => {
      const { component, email, password } = mountForFocus();
      expect(email).not.toBe(password);
      expect(email.focus).toBe(password.focus);
      expect(jest.isMockFunction(email.focus)).toBe(true);
      act(() => component.unmount());
    });

    it('both wrong: the e-mail field, once, not the password field', async () => {
      const { component, focused, press } = mountForFocus();
      await press('Bejelentkezés');
      expect(focused()).toEqual(['email']);
      act(() => component.unmount());
    });

    it('only the password wrong: the password field', async () => {
      const { component, focused, press, type } = mountForFocus();
      type(0, 'teszt@pelda.test');
      type(1, 'rov');
      await press('Bejelentkezés');
      expect(focused()).toEqual(['password']);
      act(() => component.unmount());
    });

    it('both right: no focus is moved', async () => {
      const { component, focused, press, type } = mountForFocus();
      type(0, 'teszt@pelda.test');
      type(1, 'tesztjelszo1');
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValueOnce({ error: null });
      await press('Bejelentkezés');
      expect(focused()).toEqual([]);
      act(() => component.unmount());
    });

    it('"Elfelejtett jelszó" without an address: the e-mail field', async () => {
      const { component, focused, press } = mountForFocus();
      await press('Elfelejtett jelszó?');
      expect(focused()).toEqual(['email']);
      act(() => component.unmount());
    });
  });

  describe('field errors (round 6, P1-4)', () => {
    const press = async (component, label: string) => {
      const btn = [...component.root.findAllByType(Button), ...component.root.findAllByType(AuthTextButton)].find((b) => b.props.children === label);
      await act(async () => {
        await btn.props.onPress();
      });
    };

    it('both fields empty: each says what is missing, no dialog, no request', async () => {
      const component = renderSignIn();
      await press(component, 'Bejelentkezés');
      expect(fieldError(component, 'auth-email-error')).toBe(FIELD_ERRORS.emailMissing);
      expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordMissing);
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    });

    it('sign-up checks the same, and the error names the field for assistive technology', async () => {
      const component = renderSignIn();
      openTab(component, 'signup');
      const inputs = component.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('rossz-cim');
        inputs[1].props.onChangeText('rov');
      });
      await press(component, 'Regisztrálok ingyen');
      expect(supabase.auth.signUp).not.toHaveBeenCalled();
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(fieldError(component, 'auth-email-error')).toBe(FIELD_ERRORS.emailInvalid);
      expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordShort);
      const email = component.root.findByProps({ testID: 'auth-email' });
      expect(email.props['aria-invalid']).toBe(true);
      expect(email.props['aria-describedby']).toBe('auth-email-error');
      // The rule under the password steps aside while its error says the same.
      expect(component.root.findAll((n) => n.props.testID === 'auth-password-rule' && typeof n.type !== 'string')).toHaveLength(0);
    });

    it('typing in a field clears its own error only', async () => {
      const component = renderSignIn();
      await press(component, 'Bejelentkezés');
      act(() => {
        component.root.findAllByType(TextInput)[0].props.onChangeText('a');
      });
      expect(fieldError(component, 'auth-email-error')).toBeNull();
      expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordMissing);
    });

    it('switching between sign-in and sign-up clears the errors', async () => {
      const component = renderSignIn();
      await press(component, 'Bejelentkezés');
      openTab(component, 'signup');
      expect(fieldError(component, 'auth-email-error')).toBeNull();
      expect(fieldError(component, 'auth-password-error')).toBeNull();
    });

    it('fieldErrors: the first problem of each field', () => {
      expect(fieldErrors('', '')).toEqual({ email: FIELD_ERRORS.emailMissing, password: FIELD_ERRORS.passwordMissing });
      expect(fieldErrors('a@b', 'x'.repeat(PASSWORD_MIN_LENGTH))).toEqual({ email: FIELD_ERRORS.emailInvalid, password: null });
      expect(fieldErrors('a@b.hu', 'x'.repeat(PASSWORD_MIN_LENGTH - 1))).toEqual({ email: null, password: FIELD_ERRORS.passwordShort });
      expect(fieldErrors('a@b.hu', 'x'.repeat(PASSWORD_MIN_LENGTH))).toEqual({ email: null, password: null });
    });
  });

  it('handles signUp error correctly', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    const mockError = new Error('Invalid email');

    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: null },
      error: mockError,
    });

    openTab(component, 'signup');

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztrálok ingyen');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Hiba regisztrációkor', 'A regisztráció során hiba lépett fel. Kérlek, próbáld újra.');
  });

  it('handles successful signUp with null session (email confirmation required)', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });

    openTab(component, 'signup');

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztrálok ingyen');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
  });

  it('tells an already registered e-mail to sign in instead of waiting for a mail', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('existing@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    // Supabase "user_repeated_signup": 200, session null, identities [] -- no mail is sent.
    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: null, user: { id: 'u1', identities: [] } },
      error: null,
    });

    openTab(component, 'signup');
    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztrálok ingyen');
    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe('Ezzel az e-mail címmel már van fiók');
    expect(Alert.alert).not.toHaveBeenCalledWith('Sikeres regisztráció!', expect.anything());

    // The offered action switches the form back to login.
    await act(async () => {
      buttons[0].onPress();
    });
    expect(component.root.findAllByType(Button).find(b => b.props.children === 'Bejelentkezés')).toBeTruthy();
  });

  it('keeps the confirm-your-mail message for a genuinely new e-mail', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('new@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    // A real new sign-up carries the fresh identity; the confirmation mail IS sent.
    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: null, user: { id: 'u2', identities: [{ id: 'i1', provider: 'email' }] } },
      error: null,
    });

    openTab(component, 'signup');
    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztrálok ingyen');
    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledWith('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
    expect(Alert.alert).not.toHaveBeenCalledWith('Ezzel az e-mail címmel már van fiók', expect.anything(), expect.anything());
  });

  it('forgot password: needs a valid e-mail, then asks Supabase with the reset-page redirect', async () => {
    const component = renderSignIn();
    const forgot = () => component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Elfelejtett jelszó?');
    expect(forgot()).toBeDefined();

    // empty e-mail: no request, and the e-mail field says why (round 6: under the field, no dialog)
    await act(async () => { await forgot().props.onPress(); });
    expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(fieldError(component, 'auth-email-error')).toBe(FIELD_ERRORS.resetNeedsEmail);
    expect(Alert.alert).not.toHaveBeenCalled();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => { textInputs[0].props.onChangeText('user@example.com'); });
    (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValueOnce({ data: {}, error: null });
    await act(async () => { await forgot().props.onPress(); });
    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('user@example.com', {
      redirectTo: 'https://p-search-mobil.vercel.app/reset-password',
    });
    expect(Alert.alert).toHaveBeenCalledWith('Ellenőrizd az e-mailed', expect.stringContaining('Ha van ilyen fiók'));
  });

  it('forgot password: a rate-limit error gets its own message', async () => {
    const component = renderSignIn();
    const textInputs = component.root.findAllByType(TextInput);
    act(() => { textInputs[0].props.onChangeText('user@example.com'); });
    (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: 'email rate limit exceeded' } });
    const forgot = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Elfelejtett jelszó?');
    await act(async () => { await forgot.props.onPress(); });
    expect(Alert.alert).toHaveBeenCalledWith('Nem sikerült a kérés', expect.stringContaining('Túl sok kérés'));
  });

  // Ellenőr 10695 (C11, C12, C13): holes the whole suite let through.
  describe('the two text links (Ellenőr 10695)', () => {
    const forgotOf = (c) => c.root.findAllByType(AuthTextButton).find((b) => b.props.children === 'Elfelejtett jelszó?');

    it('the tabs switch to the other mode and back, and say which one is open (C11)', () => {
      const c: any = renderSignIn();
      const tab = (mode: string) => c.root.findAll((n: any) => n.props.testID === `auth-tab-${mode}` && typeof n.props.onPress === 'function')[0];
      const open = () => ['signup', 'signin'].filter((m) => tab(m).props['aria-selected'] === true && tab(m).props.accessibilityState.selected === true);
      const submit = () => c.root.findAllByType(Button).find((b: any) => b.props.testID === 'auth-submit').props.children;
      expect([open(), submit()]).toEqual([['signin'], 'Bejelentkezés']);
      act(() => { tab('signup').props.onPress(); });
      expect([open(), submit()]).toEqual([['signup'], 'Regisztrálok ingyen']);
      act(() => { tab('signin').props.onPress(); });
      expect([open(), submit()]).toEqual([['signin'], 'Bejelentkezés']);
    });

    it('"Elfelejtett jelszó?" is named for assistive technology (C13) and disabled while its request runs (C12)', async () => {
      const c: any = renderSignIn();
      expect(forgotOf(c).props.accessibilityLabel).toBe('Elfelejtett jelszó, visszaállító levél kérése');
      expect(forgotOf(c).props.disabled).toBe(false);
      act(() => { c.root.findAllByType(TextInput)[0].props.onChangeText('user@example.com'); });
      let finish: (v: unknown) => void = () => {};
      (supabase.auth.resetPasswordForEmail as jest.Mock).mockReturnValueOnce(new Promise((r) => { finish = r; }));
      let pending: Promise<unknown> = Promise.resolve();
      await act(async () => { pending = forgotOf(c).props.onPress(); });
      expect(forgotOf(c).props.disabled).toBe(true);
      await act(async () => { finish({ data: {}, error: null }); await pending; });
      expect(forgotOf(c).props.disabled).toBe(false);
      expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
    });
  });

  it('forgot password button is hidden in sign-up mode', async () => {
    const component = renderSignIn();
    openTab(component, 'signup');
    expect(component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Elfelejtett jelszó?')).toBeUndefined();
  });

  it('handles successful signUp with session', async () => {
    const component = renderSignIn();

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: { user: { id: '123' } } },
      error: null,
    });

    openTab(component, 'signup');

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztrálok ingyen');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    // vc23 (Lumen L8): with a session the app moves on to the company profile; no modal stands over it.
    expect(Alert.alert).not.toHaveBeenCalledWith('Sikeres regisztráció!');
    expect(Alert.alert).not.toHaveBeenCalledWith('Sikeres regisztráció!', expect.anything());
  });

  // Round 3 (Lumen P1, 2026-11-03): mobile field types, a visible password rule, and the legal links at sign-up.
  describe('round 3 sign-up pack', () => {
    const render = () => {
      const c: any = renderSignIn();
      return c;
    };
    const toSignUp = (c: any) => openTab(c, 'signup');

    it('the e-mail field asks for the e-mail keyboard and autofill', () => {
      const c = render();
      const email = c.root.findByProps({ testID: 'auth-email' });
      expect(email.props).toMatchObject({ keyboardType: 'email-address', autoComplete: 'email', textContentType: 'emailAddress', autoCorrect: false });
    });

    it('the password field autofills the saved password at sign-in and suggests a new one at sign-up', () => {
      const c = render();
      expect(c.root.findByProps({ testID: 'auth-password' }).props).toMatchObject({ autoComplete: 'current-password', textContentType: 'password' });
      toSignUp(c);
      expect(c.root.findByProps({ testID: 'auth-password' }).props).toMatchObject({ autoComplete: 'new-password', textContentType: 'newPassword' });
    });

    it('the eye button shows and hides the password', () => {
      const c = render();
      expect(c.root.findByProps({ testID: 'auth-password' }).props.secureTextEntry).toBe(true);
      const eye = c.root.findAllByProps({ testID: 'auth-password-toggle' })[0];
      expect(eye.props.accessibilityLabel).toBe('Jelszó megjelenítése');
      act(() => { eye.props.onPress(); });
      expect(c.root.findByProps({ testID: 'auth-password' }).props.secureTextEntry).toBe(false);
      expect(c.root.findAllByProps({ testID: 'auth-password-toggle' })[0].props.accessibilityLabel).toBe('Jelszó elrejtése');
    });

    it('sign-up shows the password rule and the terms + privacy line; sign-in shows neither', () => {
      const c = render();
      expect(c.root.findAllByProps({ testID: 'auth-consent' })).toHaveLength(0);
      expect(c.root.findAllByProps({ testID: 'auth-password-rule' })).toHaveLength(0);
      toSignUp(c);
      expect(c.root.findAllByProps({ testID: 'auth-password-rule' })[0].props.children).toBe(`Legalább ${PASSWORD_MIN_LENGTH} karakter.`);
      const consent = c.root.findAllByProps({ testID: 'auth-consent' })[0];
      const text = (n: any): string => typeof n === 'string' ? n : Array.isArray(n) ? n.map(text).join('') : n?.props ? text(n.props.children) : '';
      expect(text(consent.props.children)).toBe('A regisztrációval elfogadod az ÁSZF-et és az Adatkezelési tájékoztatót.');
    });

    it('the two links open the terms and the privacy notice', () => {
      const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
      const c = render();
      toSignUp(c);
      const link = (id: string) => c.root.findAll((n: any) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
      act(() => { link('auth-terms-link').props.onPress(); });
      act(() => { link('auth-privacy-link').props.onPress(); });
      expect(open.mock.calls.map((x) => x[0])).toEqual([TERMS_URL, PRIVACY_POLICY_URL]);
      for (const id of ['auth-terms-link', 'auth-privacy-link']) {
        expect(link(id).props.accessibilityRole).toBe('link');
        expect(StyleSheet.flatten(link(id).props.style).textDecorationLine).toBe('underline'); // not by colour alone (Ellenőr 11589)
      }
      open.mockRestore();
    });
  });
  // Review 2026-11-03, web: the decorative field icons were tab stops; the reset confirmation was an invisible Alert.
  describe('review 2026-11-03', () => {
    const render = () => {
      const c: any = renderSignIn();
      return c;
    };
    // The host element Paper's TouchableRipple renders for a TextInput.Icon (the one with role "button").
    const pressable = (c: any, testID: string) =>
      c.root.findAll((n: any) => typeof n.type === 'string' && n.props.testID === testID && n.props.accessibilityRole === 'button')[0];

    it('the eye button stays a focusable, named button', () => {
      const eye = pressable(render(), 'auth-password-toggle');
      expect(eye.props.accessibilityLabel).toBe('Jelszó megjelenítése');
      expect(eye.props.focusable).not.toBe(false);
      expect(eye.props.tabIndex).toBeUndefined();
      expect(eye.props.accessible).not.toBe(false);
      expect(eye.props['aria-hidden']).toBeUndefined();
    });

    describe('password reset confirmation', () => {
      const originalOS = Platform.OS;
      afterEach(() => { Platform.OS = originalOS; });

      const requestReset = async () => {
        const c = render();
        act(() => { c.root.findAllByType(TextInput)[0].props.onChangeText('user@example.com'); });
        (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValueOnce({ data: {}, error: null });
        const forgot = c.root.findAllByType(AuthTextButton).find((b: any) => b.props.children === 'Elfelejtett jelszó?');
        await act(async () => { await forgot.props.onPress(); });
        return c;
      };
      const text = (n: any): string => typeof n === 'string' ? n : Array.isArray(n) ? n.map(text).join('') : n?.props ? text(n.props.children) : '';

      it('web: shows the message on the screen as a status, not through Alert', async () => {
        Platform.OS = 'web';
        const c = await requestReset();
        expect(Alert.alert).not.toHaveBeenCalled();
        const notice = c.root.findAllByProps({ testID: 'auth-reset-notice' })[0];
        expect(notice).toBeDefined();
        expect(text(notice.props.children)).toBe(`${RESET_SENT_TITLE}\n${RESET_SENT_MESSAGE}`);
        expect(notice.props.role).toBe('status');
        expect(contrastRatio(textColor(notice.props.style), tokens.goodSoft)).toBeGreaterThanOrEqual(4.5);
      });

      it('native: keeps the Alert and adds nothing to the screen', async () => {
        Platform.OS = 'android';
        const c = await requestReset();
        expect(Alert.alert).toHaveBeenCalledWith(RESET_SENT_TITLE, RESET_SENT_MESSAGE);
        expect(c.root.findAllByProps({ testID: 'auth-reset-notice' })).toHaveLength(0);
      });
    });
  });

  // P-Search kör 12-03 (Marveen 10136): an unconfirmed account gets the real reason and a way to a new mail.
  describe('sign-in to an account whose e-mail is not confirmed yet', () => {
    const textOf = (node: any): string => {
      const parts: string[] = [];
      const walk = (n: any) => { if (typeof n === 'string') parts.push(n); else if (n && n.children) n.children.forEach(walk); };
      walk(node);
      return parts.join('');
    };
    async function signIn(component: any, mail = 'uj@example.org') {
      const inputs = component.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText(mail);
        inputs[1].props.onChangeText('jelszo1234');
      });
      const btn = component.root.findAllByType(Button).find((b: any) => b.props.children === 'Bejelentkezés');
      await act(async () => { await btn.props.onPress(); });
    }
    const resendButton = (component: any) => component.root.findAllByType(Button).find((b: any) => b.props.children === RESEND_BUTTON);
    const shown = (component: any, testID: string) => component.root.findAll((n: any) => n.props && n.props.testID === testID).length > 0;

    it('isEmailNotConfirmed: the code or the message, nothing else', () => {
      expect(isEmailNotConfirmed({ code: 'email_not_confirmed', message: 'x' })).toBe(true);
      expect(isEmailNotConfirmed({ message: 'Email not confirmed' })).toBe(true);
      expect(isEmailNotConfirmed({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe(false);
      expect(isEmailNotConfirmed(null)).toBe(false);
    });

    it('isRateLimited: 429, an over_*_rate_limit code, or the message; not other errors (Ellenőr 10154)', () => {
      expect(isRateLimited({ status: 429, code: 'over_email_send_rate_limit', message: 'Please wait a bit' })).toBe(true);
      expect(isRateLimited({ code: 'over_email_send_rate_limit', message: 'Please wait a bit' })).toBe(true);
      expect(isRateLimited({ code: 'over_request_rate_limit', message: 'x' })).toBe(true);
      expect(isRateLimited({ status: 429, message: 'x' })).toBe(true);
      expect(isRateLimited({ message: 'For security purposes, you can only request this after 52 seconds.' })).toBe(true);
      expect(isRateLimited({ message: 'email rate limit exceeded' })).toBe(true);
      expect(isRateLimited({ status: 500, code: 'unexpected_failure', message: 'boom' })).toBe(false);
      expect(isRateLimited({ status: 400, code: 'validation_failed', message: 'Invalid email' })).toBe(false);
      expect(isRateLimited(null)).toBe(false);
    });

    it('says the real reason under the sign-in button, with the resend button; no "wrong password" dialog', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      const component: any = renderSignIn();
      await signIn(component);
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(textOf(component.root.findByProps({ testID: 'auth-unconfirmed-text' }))).toContain(UNCONFIRMED_TITLE);
      expect(resendButton(component)).toBeTruthy();
    });

    it('a wrong password still says "Érvénytelen e-mail cím vagy jelszó", and no resend button', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
      const component: any = renderSignIn();
      await signIn(component);
      expect(Alert.alert).toHaveBeenCalledWith('Hiba bejelentkezéskor', 'Érvénytelen e-mail cím vagy jelszó.');
      expect(shown(component, 'auth-unconfirmed')).toBe(false);
      expect(resendButton(component)).toBeUndefined();
    });

    it('the button sends the sign-up confirmation again to the typed address and says so', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      (supabase.auth.resend as jest.Mock).mockResolvedValue({ error: null });
      const component: any = renderSignIn();
      await signIn(component, 'uj@example.org');
      await act(async () => { await resendButton(component).props.onPress(); });
      expect(supabase.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'uj@example.org' });
      expect(textOf(component.root.findByProps({ testID: 'auth-resend-status' }))).toBe(resendSentMessage('uj@example.org'));
    });

    it('a rate limit and any other failure have their own message', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      const component: any = renderSignIn();
      await signIn(component);
      (supabase.auth.resend as jest.Mock).mockResolvedValue({ error: { message: 'For security purposes, you can only request this after 52 seconds. rate limit' } });
      await act(async () => { await resendButton(component).props.onPress(); });
      expect(textOf(component.root.findByProps({ testID: 'auth-resend-status' }))).toBe(RESEND_TOO_MANY);
      // A 429 by code only, the message without the words (Ellenőr 10154): still "too many", not "failed".
      (supabase.auth.resend as jest.Mock).mockResolvedValue({ error: { status: 429, code: 'over_email_send_rate_limit', message: 'Please wait a bit' } });
      await act(async () => { await resendButton(component).props.onPress(); });
      expect(textOf(component.root.findByProps({ testID: 'auth-resend-status' }))).toBe(RESEND_TOO_MANY);
      (supabase.auth.resend as jest.Mock).mockResolvedValue({ error: { message: 'boom' } });
      await act(async () => { await resendButton(component).props.onPress(); });
      expect(textOf(component.root.findByProps({ testID: 'auth-resend-status' }))).toBe(RESEND_FAILED);
    });

    it('typing another address or switching to sign-up hides the note (it was about the previous address)', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      const component: any = renderSignIn();
      await signIn(component);
      expect(shown(component, 'auth-unconfirmed')).toBe(true);
      act(() => { component.root.findAllByType(TextInput)[0].props.onChangeText('masik@example.org'); });
      expect(shown(component, 'auth-unconfirmed')).toBe(false);

      await signIn(component);
      expect(shown(component, 'auth-unconfirmed')).toBe(true);
      openTab(component, 'signup');
      expect(shown(component, 'auth-unconfirmed')).toBe(false);
      // gone for good, not only hidden with its tab
      openTab(component, 'signin');
      expect(shown(component, 'auth-unconfirmed')).toBe(false);
    });

    it('the note text is readable on its background (AA)', () => {
      // 12-05: the note's colours are token roles now (warn, good, bad on warnSoft).
      expect(contrastRatio(tokens.warn, tokens.warnSoft)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.good, tokens.warnSoft)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(tokens.bad, tokens.warnSoft)).toBeGreaterThanOrEqual(4.5);
    });
  });
});

// UX round 2026-12-03 (Lumen #1): the sample and the free line before the e-mail field, the trust footer after the card.
describe('AuthScreen, UX round 2026-12-03', () => {
  it('order: hero, e-mail field, footer; in sign-in and in sign-up', () => {
    const c: any = renderSignIn();
    const order = () => {
      const ids = c.root.findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string').map((n) => n.props.testID);
      return ['auth-hero', 'auth-email', 'auth-trust-footer'].map((id) => ids.indexOf(id));
    };
    const o = order();
    expect(o.every((i) => i >= 0)).toBe(true);
    expect([...o].sort((a, b) => a - b)).toEqual(o);
    openTab(c, 'signup');
    const o2 = order();
    expect(o2.every((i) => i >= 0)).toBe(true);
    expect([...o2].sort((a, b) => a - b)).toEqual(o2);
  });
});

// Lumen review 12-03 #10 / Kenshin 10196: the password toggle is a 44 px target; the consent links stay inline.
describe('AuthScreen, 44 px targets', () => {
  const { StyleSheet } = require('react-native');
  it('the password toggle is 44 x 44, with its name and testID unchanged', () => {
    const c: any = renderSignIn();
    const tog = c.root.findAll((n) => n.props.testID === 'auth-password-toggle' && n.props.accessibilityLabel)[0];
    expect(tog.props.accessibilityLabel).toBe('Jelszó megjelenítése');
    const st = StyleSheet.flatten(tog.props.style);
    expect(st.width).toBeGreaterThanOrEqual(44);
    expect(st.height).toBeGreaterThanOrEqual(44);
  });

  it('the consent links stay inside the sentence, on a 24 px line', () => {
    const c: any = renderSignIn();
    openTab(c, 'signup');
    const consent = c.root.findAll((n) => n.props.testID === 'auth-consent' && n.props.style)[0];
    expect(StyleSheet.flatten(consent.props.style).lineHeight).toBeGreaterThanOrEqual(24);
    const inside = consent.findAll((n) => n.props.testID === 'auth-terms-link' || n.props.testID === 'auth-privacy-link');
    expect(inside.length).toBeGreaterThanOrEqual(2);
  });
});

// Round 12-10 (Péter 20774 via Marveen 11448): the new sign-in screen.
describe('AuthScreen, round 12-10', () => {
  const os = Platform.OS;
  const realWindow = (global as any).window;
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    (Platform as { OS: string }).OS = os;
    (global as any).window = realWindow;
    jest.restoreAllMocks();
  });
  const create = () => { let c: any; act(() => { c = renderer.create(<AuthScreen />); }); return c; };
  const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const submit = (c: any) => c.root.findAllByType(Button).find((b: any) => b.props.testID === 'auth-submit');
  const fill = (c: any) => act(() => {
    c.root.findAllByType(TextInput)[0].props.onChangeText('uj@example.org');
    c.root.findAllByType(TextInput)[1].props.onChangeText('jelszo1234');
  });
  const all = (c: any) => JSON.stringify(c.toJSON());
  const size = (width: number, height = 800) =>
    jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width, height, scale: 1, fontScale: 1 });

  it('a new device opens on sign-up: the free button, the free line and the consent', async () => {
    const c = create();
    await settle();
    expect(submit(c).props.children).toBe('Regisztrálok ingyen');
    expect(AUTH_FREE_LINE).toBe(`Ingyenes: regisztráció, napi ${FREE_DAILY_SEARCHES} AI-keresés, heti automatikus figyelés.`);
    expect(all(c)).toContain(AUTH_FREE_LINE);
    expect(c.root.findAllByProps({ testID: 'auth-consent' }).length).toBeGreaterThan(0);
    // the free line is about a new account, not about signing in
    openTab(c, 'signin');
    expect(all(c)).not.toContain(AUTH_FREE_LINE);
  });

  it('a device that was signed in before opens on sign-in', async () => {
    await AsyncStorage.setItem(SIGNED_IN_BEFORE_KEY, '1');
    const c = create();
    await settle();
    expect(submit(c).props.children).toBe('Bejelentkezés');
  });

  it('the tab the user picked wins over a mark that is read later', async () => {
    await AsyncStorage.setItem(SIGNED_IN_BEFORE_KEY, '1');
    const c = create();
    openTab(c, 'signup');
    await settle();
    expect(submit(c).props.children).toBe('Regisztrálok ingyen');
  });

  it('web: the first render already has the right tab (no jump), and a refused storage means sign-up', () => {
    (Platform as { OS: string }).OS = 'web';
    (global as any).window = { ...realWindow, localStorage: { getItem: (k: string) => (k === SIGNED_IN_BEFORE_KEY ? '1' : null) } };
    expect(submit(create()).props.children).toBe('Bejelentkezés');
    (global as any).window = { ...realWindow, localStorage: { getItem: () => { throw new Error('denied'); } } };
    expect(submit(create()).props.children).toBe('Regisztrálok ingyen');
  });

  it('a sign-up that waits for its confirmation mail marks the device, with nothing personal in the mark', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({ data: { session: null, user: { id: 'u2', identities: [{ id: 'i1' }] } }, error: null });
    const c = create();
    fill(c);
    await act(async () => { await submit(c).props.onPress(); });
    expect((AsyncStorage.setItem as jest.Mock).mock.calls).toEqual([[SIGNED_IN_BEFORE_KEY, '1']]);
  });

  it('a refused sign-up or sign-in leaves no mark', async () => {
    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({ data: { session: null }, error: new Error('x') });
    (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValueOnce({ error: { code: 'invalid_credentials', message: 'x' } });
    const c = create();
    fill(c);
    await act(async () => { await submit(c).props.onPress(); });
    openTab(c, 'signin');
    await act(async () => { await submit(c).props.onPress(); });
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('the typed address and password survive a change of tab', () => {
    const c = create();
    fill(c);
    openTab(c, 'signin');
    expect(c.root.findAllByType(TextInput).map((n: any) => n.props.value)).toEqual(['uj@example.org', 'jelszo1234']);
  });

  // The trial without a card is the web's; the phone app sells through the store and must not say it.
  it('the 14-day line stands on the web, at every width, never in the phone app however wide the screen is', () => {
    const hasPro = (platform: string, width: number) => {
      (Platform as { OS: string }).OS = platform;
      size(width);
      const c = create();
      const text = all(c);
      act(() => c.unmount());
      return [/14\s*napig/.test(text), /kártya nélkül/.test(text), (text.match(/"auth-sample-card"/g) ?? []).length];
    };
    expect(hasPro('web', 1280)).toEqual([true, true, 3]);
    expect(hasPro('web', 1023)).toEqual([true, true, 1]);
    expect(hasPro('web', 360)).toEqual([true, true, 1]);
    expect(hasPro('android', 1280)).toEqual([false, false, 1]);
    expect(hasPro('android', 360)).toEqual([false, false, 1]);
  });

  it('on a phone\'s browser it stands once, under the sign-up button, and not on the sign-in tab', () => {
    (Platform as { OS: string }).OS = 'web';
    size(360);
    const c = create();
    const ids = () => c.root.findAll((n: any) => typeof n.type === 'string' && n.props.testID).map((n: any) => n.props.testID);
    expect(ids().filter((id: string) => id === 'auth-pro-line')).toHaveLength(1);
    expect(ids().indexOf('auth-pro-line')).toBeGreaterThan(ids().indexOf('auth-submit'));
    openTab(c, 'signin');
    expect(ids()).not.toContain('auth-pro-line');
  });
});

// Ellenőr's walkthrough as a new user, 12-24.
describe('AuthScreen, what comes next', () => {
  beforeEach(() => jest.clearAllMocks());
  const mode = (c) => c.root.findByType(AuthModeTabs).props.mode;
  const type = (c, email: string, password: string) => act(() => {
    c.root.findAllByType(TextInput)[0].props.onChangeText(email);
    c.root.findAllByType(TextInput)[1].props.onChangeText(password);
  });
  const submit = (c) => act(async () => { await c.root.findAllByType(Button).find((b) => b.props.testID === 'auth-submit').props.onPress(); });
  const create = () => { let c; act(() => { c = renderer.create(<AuthScreen />); }); return c; };

  it('a sign-up that waits for its mail opens the sign-in tab with what was typed; a refused one stays', async () => {
    const c = create();
    type(c, 'uj@pelda.test', 'egy-jo-jelszo');
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ data: { user: null, session: null }, error: { message: 'x' } });
    await submit(c);
    expect(mode(c)).toBe('signup');
    (supabase.auth.signUp as jest.Mock).mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null });
    await submit(c);
    expect(mode(c)).toBe('signin');
    expect(c.root.findAllByType(TextInput).map((t) => t.props.value)).toEqual(['uj@pelda.test', 'egy-jo-jelszo']);
    act(() => c.unmount());
  });

  it('scrolls to the unconfirmed note when it appears, not before', async () => {
    const c = renderSignIn();
    type(c, 'uj@pelda.test', 'egy-jo-jelszo');
    expect(bringIntoView).not.toHaveBeenCalled();
    (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed' } });
    await submit(c);
    expect(bringIntoView).toHaveBeenCalledTimes(1);
    act(() => c.unmount());
  });

  it('says once that the account was deleted, on either tab', () => {
    const said = (c) => JSON.stringify(c.toJSON()).includes(ACCOUNT_DELETED);
    expect(said(create())).toBe(false);
    markAccountDeleted();
    const c = create();
    expect(said(c)).toBe(true);
    openTab(c, 'signin');
    expect(said(c)).toBe(true);
    act(() => c.unmount());
    expect(said(create())).toBe(false);
  });
});
