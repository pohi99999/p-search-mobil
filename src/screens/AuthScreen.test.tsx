import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  AuthScreen, FIELD_ERRORS, PASSWORD_MIN_LENGTH, RESET_SENT_MESSAGE, RESET_SENT_TITLE, fieldErrors,
  isEmailNotConfirmed, isRateLimited, UNCONFIRMED_TITLE, RESEND_BUTTON, RESEND_TOO_MANY, RESEND_FAILED, resendSentMessage,
} from './AuthScreen';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../lib/legalLinks';
import { supabase } from '../lib/supabase';
import { Alert, Linking, Platform, TextInput as RNTextInput } from 'react-native';
import { contrastRatio, textColor } from '../test-utils/contrast';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { tokens } from '../config/tokens';
import { AuthTextButton } from '../components/auth/AuthTextButton';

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

jest.spyOn(Alert, 'alert').mockImplementation(() => {});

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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });
    expect(component.toJSON()).toBeTruthy();
  });

  it('prevents sign in with invalid email', async () => {
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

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
      let component: any;
      act(() => {
        component = renderer.create(<AuthScreen />);
      });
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
      let component;
      act(() => {
        component = renderer.create(<AuthScreen />);
      });
      await press(component, 'Bejelentkezés');
      expect(fieldError(component, 'auth-email-error')).toBe(FIELD_ERRORS.emailMissing);
      expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordMissing);
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled();
    });

    it('sign-up checks the same, and the error names the field for assistive technology', async () => {
      let component;
      act(() => {
        component = renderer.create(<AuthScreen />);
      });
      await press(component, 'Nincs még fiókod? Regisztrálj!');
      const inputs = component.root.findAllByType(TextInput);
      act(() => {
        inputs[0].props.onChangeText('rossz-cim');
        inputs[1].props.onChangeText('rov');
      });
      await press(component, 'Regisztráció');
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
      let component;
      act(() => {
        component = renderer.create(<AuthScreen />);
      });
      await press(component, 'Bejelentkezés');
      act(() => {
        component.root.findAllByType(TextInput)[0].props.onChangeText('a');
      });
      expect(fieldError(component, 'auth-email-error')).toBeNull();
      expect(fieldError(component, 'auth-password-error')).toBe(FIELD_ERRORS.passwordMissing);
    });

    it('switching between sign-in and sign-up clears the errors', async () => {
      let component;
      act(() => {
        component = renderer.create(<AuthScreen />);
      });
      await press(component, 'Bejelentkezés');
      await press(component, 'Nincs még fiókod? Regisztrálj!');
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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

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

    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');

    await act(async () => {
      switchBtn.props.onPress();
    });

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztráció');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Hiba regisztrációkor', 'A regisztráció során hiba lépett fel. Kérlek, próbáld újra.');
  });

  it('handles successful signUp with null session (email confirmation required)', async () => {
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: null },
      error: null,
    });

    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');

    await act(async () => {
      switchBtn.props.onPress();
    });

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztráció');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
  });

  it('tells an already registered e-mail to sign in instead of waiting for a mail', async () => {
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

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

    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');
    await act(async () => {
      switchBtn.props.onPress();
    });
    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztráció');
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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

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

    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');
    await act(async () => {
      switchBtn.props.onPress();
    });
    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztráció');
    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalledWith('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
    expect(Alert.alert).not.toHaveBeenCalledWith('Ezzel az e-mail címmel már van fiók', expect.anything(), expect.anything());
  });

  it('forgot password: needs a valid e-mail, then asks Supabase with the reset-page redirect', async () => {
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });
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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });
    const textInputs = component.root.findAllByType(TextInput);
    act(() => { textInputs[0].props.onChangeText('user@example.com'); });
    (supabase.auth.resetPasswordForEmail as jest.Mock).mockResolvedValueOnce({ data: null, error: { message: 'email rate limit exceeded' } });
    const forgot = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Elfelejtett jelszó?');
    await act(async () => { await forgot.props.onPress(); });
    expect(Alert.alert).toHaveBeenCalledWith('Nem sikerült a kérés', expect.stringContaining('Túl sok kérés'));
  });

  // Ellenőr 10695 (C11, C12, C13): holes the whole suite let through.
  describe('the two text links (Ellenőr 10695)', () => {
    const links = (c) => c.root.findAllByType(AuthTextButton).map((b) => b.props.children);
    const forgotOf = (c) => c.root.findAllByType(AuthTextButton).find((b) => b.props.children === 'Elfelejtett jelszó?');

    it('the mode switch says the other mode, and back (C11)', async () => {
      let c;
      act(() => { c = renderer.create(<AuthScreen />); });
      expect(links(c)).toContain('Nincs még fiókod? Regisztrálj!');
      const sw = () => c.root.findAllByType(AuthTextButton).find((b) => b.props.testID === 'auth-mode-switch');
      await act(async () => { sw().props.onPress(); });
      expect(sw().props.children).toBe('Már van fiókod? Lépj be!');
      expect(links(c)).not.toContain('Nincs még fiókod? Regisztrálj!');
      await act(async () => { sw().props.onPress(); });
      expect(sw().props.children).toBe('Nincs még fiókod? Regisztrálj!');
    });

    it('"Elfelejtett jelszó?" is named for assistive technology (C13) and disabled while its request runs (C12)', async () => {
      let c;
      act(() => { c = renderer.create(<AuthScreen />); });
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
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });
    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');
    await act(async () => { switchBtn.props.onPress(); });
    expect(component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Elfelejtett jelszó?')).toBeUndefined();
  });

  it('handles successful signUp with session', async () => {
    let component;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });

    const textInputs = component.root.findAllByType(TextInput);
    act(() => {
      textInputs[0].props.onChangeText('test@example.com');
      textInputs[1].props.onChangeText('password123');
    });

    (supabase.auth.signUp as jest.Mock).mockResolvedValueOnce({
      data: { session: { user: { id: '123' } } },
      error: null,
    });

    const switchBtn = component.root.findAllByType(AuthTextButton).find(b => b.props.children === 'Nincs még fiókod? Regisztrálj!');

    await act(async () => {
      switchBtn.props.onPress();
    });

    const actionBtn = component.root.findAllByType(Button).find(b => b.props.children === 'Regisztráció');

    await act(async () => {
      await actionBtn.props.onPress();
    });

    expect(supabase.auth.signUp).toHaveBeenCalled();
    // vc23 (Lumen L8): with a session the app moves on to the company profile; no modal stands over it.
    expect(Alert.alert).not.toHaveBeenCalledWith('Sikeres regisztráció!');
    expect(Alert.alert).not.toHaveBeenCalledWith('Sikeres regisztráció!', expect.anything());
  });

  // vc23 (Lumen L8): the sign-in screen says what the app does before it asks for the e-mail.
  it('shows the three promise lines above the form, in both modes', async () => {
    const { AUTH_PROMISE_LINES } = require('./AuthScreen');
    let component: any;
    act(() => {
      component = renderer.create(<AuthScreen />);
    });
    const text = () => JSON.stringify(component.toJSON());
    expect(AUTH_PROMISE_LINES).toHaveLength(3);
    for (const line of AUTH_PROMISE_LINES) expect(text()).toContain(line.title);
    for (const line of AUTH_PROMISE_LINES) expect(text()).toContain(line.text);
    expect(text().indexOf(AUTH_PROMISE_LINES[0].title)).toBeLessThan(text().indexOf('ceged@pelda.hu'));
    const switchBtn = component.root.findAllByType(AuthTextButton).find((b: any) => b.props.children === 'Nincs még fiókod? Regisztrálj!');
    await act(async () => { switchBtn.props.onPress(); });
    for (const line of AUTH_PROMISE_LINES) expect(text()).toContain(line.text);
  });

  // Ellenőr #273 (K1): the lines may only promise what the app does now, so the exact words are pinned here. A changed
  // promise has to change this test too, on purpose (the app does not submit anything, it has no deadline reminder).
  // UX round 2026-12-03 (Marveen 10147, Stratéga v3): new copy, changed here on purpose.
  it('the promise lines are exactly these, and the text and icons are readable', () => {
    const { authPromiseLines, AUTH_TAGLINE, WEEKLY_EMAIL_LIVE, WEEKLY_EMAIL_SENTENCE } = require('./AuthScreen');
    const { contrastRatio, textColor } = require('../test-utils/contrast');
    const lines = (p: string, w = false) => authPromiseLines(p, w).map((l: { title: string; text: string }) => `${l.title} ${l.text}`);
    expect(lines('android')).toEqual([
      'Percek alatt indulsz. Add meg a vállalkozásod adatait, és az első keresés magától elindul: látod a hozzád illő pályázatokat és hiteleket, határidővel és a hivatalos kiírás linkjével.',
      // Marveen 10249: no number and no notification promise (the code marks days < 14 with a colour, it sends nothing)
      'Mindig nálad. A követett pályázataid határidejét egy helyen látod, és kiemeljük a hamarosan lejárókat.',
      'Pro, ha komolyra fordul. Akcióterv és dokumentumvázlat a beadáshoz; előfizetés egy koppintással az appban, bármikor lemondható.',
    ]);
    // the web has no store packages: Pro is named as the mobile app's
    expect(lines('web')[2]).toBe('Pro, ha komolyra fordul. Akcióterv és dokumentumvázlat a beadáshoz, 14 napig ingyen, kártya nélkül.');
    // the weekly e-mail sentence only once #302 is live
    expect(WEEKLY_EMAIL_LIVE).toBe(false);
    expect(lines('android').join(' ')).not.toMatch(/hetente e-mailben/i);
    expect(WEEKLY_EMAIL_SENTENCE).toBe('Hetente e-mailben szólunk az új találatokról.');
    expect(lines('android', true)[1]).toBe('Mindig nálad. Telefonon és gépen ugyanaz a fiók: a követett pályázataidat és a határidőket egy helyen látod, és hetente e-mailben szólunk az új találatokról.');
    expect(AUTH_TAGLINE).toBe('Pályázatok és hitelek a vállalkozásodhoz illesztve, telefonon és weben: megtalálod, követed és felkészülsz a beadásra.');
    const joined = [AUTH_TAGLINE, ...lines('android'), ...lines('web')].join(' ');
    expect(joined).not.toMatch(/beadjuk|helyetted|emlékeztet|garant|azonnal|push|értesítünk|minden pályázat|jogosult/i);
    let component: any;
    act(() => { component = renderer.create(<AuthScreen />); });
    const promise = component.root.findAll((n: any) => n.props.testID === 'auth-promise')[0];
    const texts = promise.findAll((n: any) => typeof n.props.children === 'string' && n.props.style && n.props.children.length > 20);
    expect(texts.length).toBeGreaterThanOrEqual(3);
    for (const t of texts) expect(contrastRatio(textColor(t.props.style), tokens.surface)).toBeGreaterThanOrEqual(4.5);
    const icons = promise.findAll((n: any) => n.props.name && n.props.color);
    expect(icons.length).toBeGreaterThanOrEqual(3);
    for (const i of icons) expect(contrastRatio(i.props.color, tokens.surface)).toBeGreaterThanOrEqual(3);
  });

  // Round 3 (Lumen P1, 2026-11-03): mobile field types, a visible password rule, and the legal links at sign-up.
  describe('round 3 sign-up pack', () => {
    const render = () => {
      let c: any;
      act(() => { c = renderer.create(<AuthScreen />); });
      return c;
    };
    const toSignUp = (c: any) => {
      const sw = c.root.findAllByType(AuthTextButton).find((b: any) => b.props.children === 'Nincs még fiókod? Regisztrálj!');
      act(() => { sw.props.onPress(); });
    };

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
      act(() => { c.root.findAllByProps({ testID: 'auth-terms-link' })[0].props.onPress(); });
      act(() => { c.root.findAllByProps({ testID: 'auth-privacy-link' })[0].props.onPress(); });
      expect(open.mock.calls.map((x) => x[0])).toEqual([TERMS_URL, PRIVACY_POLICY_URL]);
      expect(c.root.findAllByProps({ testID: 'auth-terms-link' })[0].props.accessibilityRole).toBe('link');
      open.mockRestore();
    });
  });
  // Review 2026-11-03, web: the decorative field icons were tab stops; the reset confirmation was an invisible Alert.
  describe('review 2026-11-03', () => {
    const render = () => {
      let c: any;
      act(() => { c = renderer.create(<AuthScreen />); });
      return c;
    };
    // The host element Paper's TouchableRipple renders for a TextInput.Icon (the one with role "button").
    const pressable = (c: any, testID: string) =>
      c.root.findAll((n: any) => typeof n.type === 'string' && n.props.testID === testID && n.props.accessibilityRole === 'button')[0];

    it.each(['auth-email-icon', 'auth-password-icon'])('the decorative %s is no tab stop and hidden from assistive technology', (id) => {
      const icon = pressable(render(), id);
      expect(icon).toBeDefined();
      expect(icon.props).toMatchObject({
        focusable: false,
        tabIndex: -1,
        accessible: false,
        importantForAccessibility: 'no-hide-descendants',
        'aria-hidden': true,
      });
    });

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
      let component: any;
      act(() => { component = renderer.create(<AuthScreen />); });
      await signIn(component);
      expect(Alert.alert).not.toHaveBeenCalled();
      expect(textOf(component.root.findByProps({ testID: 'auth-unconfirmed-text' }))).toContain(UNCONFIRMED_TITLE);
      expect(resendButton(component)).toBeTruthy();
    });

    it('a wrong password still says "Érvénytelen e-mail cím vagy jelszó", and no resend button', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
      let component: any;
      act(() => { component = renderer.create(<AuthScreen />); });
      await signIn(component);
      expect(Alert.alert).toHaveBeenCalledWith('Hiba bejelentkezéskor', 'Érvénytelen e-mail cím vagy jelszó.');
      expect(shown(component, 'auth-unconfirmed')).toBe(false);
      expect(resendButton(component)).toBeUndefined();
    });

    it('the button sends the sign-up confirmation again to the typed address and says so', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      (supabase.auth.resend as jest.Mock).mockResolvedValue({ error: null });
      let component: any;
      act(() => { component = renderer.create(<AuthScreen />); });
      await signIn(component, 'uj@example.org');
      await act(async () => { await resendButton(component).props.onPress(); });
      expect(supabase.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'uj@example.org' });
      expect(textOf(component.root.findByProps({ testID: 'auth-resend-status' }))).toBe(resendSentMessage('uj@example.org'));
    });

    it('a rate limit and any other failure have their own message', async () => {
      (supabase.auth.signInWithPassword as jest.Mock).mockResolvedValue({ error: { code: 'email_not_confirmed', message: 'Email not confirmed' } });
      let component: any;
      act(() => { component = renderer.create(<AuthScreen />); });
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
      let component: any;
      act(() => { component = renderer.create(<AuthScreen />); });
      await signIn(component);
      expect(shown(component, 'auth-unconfirmed')).toBe(true);
      act(() => { component.root.findAllByType(TextInput)[0].props.onChangeText('masik@example.org'); });
      expect(shown(component, 'auth-unconfirmed')).toBe(false);

      await signIn(component);
      expect(shown(component, 'auth-unconfirmed')).toBe(true);
      const toggle = component.root.findAllByType(AuthTextButton).find((b: any) => typeof b.props.children === 'string' && /regisztr/i.test(b.props.children));
      act(() => { toggle.props.onPress(); });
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
  it('order: title, intro, e-mail field, footer; in sign-in and in sign-up', () => {
    let c!: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<AuthScreen />); });
    const order = () => {
      const ids = c.root.findAll((n) => typeof n.type === 'string' && typeof n.props.testID === 'string').map((n) => n.props.testID);
      return ['auth-intro', 'auth-email', 'auth-trust-footer'].map((id) => ids.indexOf(id));
    };
    const o = order();
    expect(o.every((i) => i >= 0)).toBe(true);
    expect([...o].sort((a, b) => a - b)).toEqual(o);
    const toSignUp = c.root.findAllByType(AuthTextButton).find((b) => b.props.children === 'Nincs még fiókod? Regisztrálj!')!;
    act(() => toSignUp.props.onPress());
    const o2 = order();
    expect(o2.every((i) => i >= 0)).toBe(true);
    expect([...o2].sort((a, b) => a - b)).toEqual(o2);
  });
});

// Lumen review 12-03 #10 / Kenshin 10196: the password toggle is a 44 px target; the consent links stay inline.
describe('AuthScreen, 44 px targets', () => {
  const { StyleSheet } = require('react-native');
  it('the password toggle is 44 x 44, with its name and testID unchanged', () => {
    let c!: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<AuthScreen />); });
    const tog = c.root.findAll((n) => n.props.testID === 'auth-password-toggle' && n.props.accessibilityLabel)[0];
    expect(tog.props.accessibilityLabel).toBe('Jelszó megjelenítése');
    const st = StyleSheet.flatten(tog.props.style);
    expect(st.width).toBeGreaterThanOrEqual(44);
    expect(st.height).toBeGreaterThanOrEqual(44);
  });

  it('the consent links stay inside the sentence, on a 24 px line', () => {
    let c!: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<AuthScreen />); });
    const toSignUp = c.root.findAllByType(AuthTextButton).find((b) => b.props.children === 'Nincs még fiókod? Regisztrálj!')!;
    act(() => toSignUp.props.onPress());
    const consent = c.root.findAll((n) => n.props.testID === 'auth-consent' && n.props.style)[0];
    expect(StyleSheet.flatten(consent.props.style).lineHeight).toBeGreaterThanOrEqual(24);
    const inside = consent.findAll((n) => n.props.testID === 'auth-terms-link' || n.props.testID === 'auth-privacy-link');
    expect(inside.length).toBeGreaterThanOrEqual(2);
  });
});

// Marveen 10699 (12-05): at 360x780 the sign-in button ended at 792 px, 12 px under the first screen (measured, live
// too). 26 px came out of the gaps above it (button at 766 px, measured in the browser). A layout cannot be measured
// here, so this keeps the vertical spacing above the button from growing back: before it was 106 px, now 80.
describe('AuthScreen, the sign-in button in the first screen', () => {
  const { StyleSheet } = require('react-native');
  it('the vertical spacing above the button stays within 80 px; the side paddings are unchanged (no new wraps)', () => {
    let c!: renderer.ReactTestRenderer;
    act(() => { c = renderer.create(<AuthScreen />); });
    const flat = (testID: string, prop = 'style') => StyleSheet.flatten(c.root.findAll((n) => n.props.testID === testID && n.props[prop] !== undefined)[0].props[prop]);
    const scroll = flat('auth-scroll', 'contentContainerStyle');
    const surface = StyleSheet.flatten(c.root.findAll((n) => typeof n.type === 'string' && n.findAll((x) => x.props.testID === 'auth-header').length > 0 && StyleSheet.flatten(n.props.style)?.maxWidth === 440)[0].props.style);
    const header = flat('auth-header');
    const promise = flat('auth-promise');
    const form = flat('auth-form');
    const button = StyleSheet.flatten(c.root.findAllByType(Button).find((b: any) => b.props.children === 'Bejelentkezés')!.props.style);
    const top = (s: any) => s.paddingTop ?? s.paddingVertical ?? s.padding ?? 0;
    // two gaps in the form above the button: e-mail -> password -> button
    const above = top(scroll) + top(surface) + header.marginBottom + promise.marginBottom + 2 * form.gap + (button.marginTop ?? 0);
    expect(above).toBeLessThanOrEqual(80);
    expect(scroll.paddingHorizontal ?? scroll.padding).toBe(20);
    expect(surface.padding).toBe(20);
  });
});
