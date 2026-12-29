import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, TextInput as RNTextInput, type TextInputKeyPressEvent } from 'react-native';
import { TextInput, Button, Text, HelperText, Icon } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../lib/legalLinks';
import { AuthHero, AuthProLine } from '../components/auth/AuthHero';
import { AuthModeTabs, type AuthMode } from '../components/auth/AuthModeTabs';
import { AuthTrustFooter } from '../components/auth/AuthTrustFooter';
import { AuthTextButton } from '../components/auth/AuthTextButton';
import { LegalLink } from '../components/LegalLink';
import { notify } from '../lib/notify';
import { forgetAccountDeleted, wasAccountDeleted } from '../lib/accountDeleted';
import { bringIntoView } from '../lib/bringIntoView';
import { isSubmitEnter } from '../lib/enterKey';
import { useAutofilled } from '../hooks/useAutofilled';
import { useLayoutMode } from '../lib/layoutMode';
import { FREE_DAILY_SEARCHES } from '../lib/planLimits';
import { rememberSignedIn, useSignedInBefore } from '../lib/signedInBefore';
import { FONT } from '../config/fonts';
import { tokens } from '../config/tokens';

/** What is free, over the sign-up fields. The number is the server's (planLimits = entitlement.ts, owner line GO 17591). */
export const AUTH_FREE_LINE = `Ingyenes: regisztráció, napi ${FREE_DAILY_SEARCHES} AI-keresés, heti automatikus figyelés.`;
export const SIGN_UP_BUTTON = 'Regisztrálok ingyen';
export const SIGN_IN_BUTTON = 'Bejelentkezés';
/** After the account was deleted in the settings, which leads here. */
export const ACCOUNT_DELETED = 'A fiókodat töröltük.';

/** The minimum the sign-up check below enforces; shown under the password field before the user types. */
export const PASSWORD_MIN_LENGTH = 8;

/** True when Supabase reports the e-mail is already registered (empty identities, no mail sent). */
export function isRepeatedSignUp(user: { identities?: unknown[] | null } | null | undefined): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}

/**
 * Round 6 (Lumen P1-4): what is wrong with a field is said under that field, in red, not in a dialog that stood
 * over the form and hid the field it was about. The messages, by field.
 */
export const FIELD_ERRORS = {
  emailMissing: 'Add meg az e-mail címed.',
  emailInvalid: 'Kérlek, valós e-mail címet adj meg.',
  passwordMissing: 'Add meg a jelszavad.',
  passwordShort: `A jelszónak legalább ${PASSWORD_MIN_LENGTH} karakter hosszúnak kell lennie.`,
  resetNeedsEmail: 'Add meg a fiókod e-mail címét, és utána kérd a jelszó-visszaállítást.',
} as const;

/** The first problem of each field, or null. Sign-in and sign-up check the same. */
export function fieldErrors(email: string, password: string): { email: string | null; password: string | null } {
  const emailError = !email ? FIELD_ERRORS.emailMissing : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? FIELD_ERRORS.emailInvalid : null;
  const passwordError = !password ? FIELD_ERRORS.passwordMissing : password.length < PASSWORD_MIN_LENGTH ? FIELD_ERRORS.passwordShort : null;
  return { email: emailError, password: passwordError };
}

/**
 * P-Search kör 12-03 (Marveen 10136): signing in to an account whose e-mail is not confirmed yet. Supabase answers
 * the right password with error code 'email_not_confirmed' ("Email not confirmed"); until now the screen said
 * "Érvénytelen e-mail cím vagy jelszó", so the user doubted the password, and there was no way to get a new
 * confirmation mail (the first one often lands in spam, measured 11-25).
 */
export function isEmailNotConfirmed(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message ?? '');
}
/**
 * A Supabase Auth rate limit: HTTP 429, one of the over_*_rate_limit codes, or a message that says so (Ellenőr 10154:
 * matching only the message missed a 429 'over_email_send_rate_limit' whose text has neither "rate limit" nor
 * "too many", e.g. the per-address wait "For security purposes, you can only request this after N seconds").
 */
export function isRateLimited(
  error: { status?: number; code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.status === 429) return true;
  if (typeof error.code === 'string' && /^over_.*_rate_limit$/.test(error.code)) return true;
  return /rate limit|too many|for security purposes/i.test(error.message ?? '');
}
export const UNCONFIRMED_TITLE = 'Még nem erősítetted meg az e-mail-címed';
export const UNCONFIRMED_MESSAGE =
  'A regisztrációkor küldött levélben lévő linkkel erősítsd meg, utána be tudsz lépni. Ha nem találod, nézd meg a spam mappát is, vagy kérj új levelet.';
export const RESEND_BUTTON = 'Megerősítő levél újraküldése';
export const resendSentMessage = (address: string) =>
  `Elküldtük újra a megerősítő levelet ide: ${address}. Nézd meg a spam mappát is.`;
export const RESEND_TOO_MANY = 'Túl sok kérés érkezett rövid idő alatt. Próbáld újra kicsit később.';
export const RESEND_FAILED = 'Nem sikerült elküldeni a levelet. Kérlek, próbáld újra később.';

/** The password-reset confirmation (same text whether or not the account exists). */
export const RESET_SENT_TITLE = 'Ellenőrizd az e-mailed';
export const RESET_SENT_MESSAGE = 'Ha van ilyen fiók, elküldtük a jelszó-visszaállító linket. A link egy óráig érvényes.';

/**
 * Sign-up and sign-in. Round 12-10 (Péter 20774): two panels in a wide browser (sample matches left, the form right),
 * the same two one under the other on a phone; sign-up comes first, so a new visitor's main button is the free one.
 */
export function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Paper lifts the label of a field that has a value. For a text only the browser knows of, it gets a space to lift the
  // label for, and the input itself keeps the app's value: writing into it would wipe what the browser filled in.
  const emailFilled = useAutofilled('auth-email');
  const passwordFilled = useAutofilled('auth-password');
  const [loading, setLoading] = useState(false);
  // Sign-up first, except on a device that has been signed in before; once the user picks a tab, that counts.
  const signedInBefore = useSignedInBefore();
  const [chosenMode, setChosenMode] = useState<AuthMode | null>(null);
  const isLogin = (chosenMode ?? (signedInBefore ? 'signin' : 'signup')) === 'signin';
  const [showPassword, setShowPassword] = useState(false);
  // Web only: react-native-web's Alert.alert shows nothing, so the reset confirmation is shown on the screen.
  const [resetNotice, setResetNotice] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  // Sign-in to an unconfirmed account: the reason and the resend button under the sign-in button.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resendStatus, setResendStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const emailRef = useRef<RNTextInput>(null);
  const passwordRef = useRef<RNTextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const unconfirmedRef = useRef<View>(null);
  const [accountDeleted] = useState(wasAccountDeleted);
  useEffect(forgetAccountDeleted, []);
  useEffect(() => { if (unconfirmed) bringIntoView(unconfirmedRef.current, scrollRef.current); }, [unconfirmed]);
  const wide = useLayoutMode() === 'wide';
  const insets = useSafeAreaInsets();

  const isValidEmail = (email: string) => fieldErrors(email, 'x'.repeat(PASSWORD_MIN_LENGTH)).email === null;

  function changeMode(mode: AuthMode) {
    setChosenMode(mode);
    setEmailError(null);
    setPasswordError(null);
    setUnconfirmed(false);
    setResendStatus(null);
  }

  /** Marks the wrong fields and puts the focus on the first one; true when both are fine. */
  const validateInputs = () => {
    const errors = fieldErrors(email, password);
    setEmailError(errors.email);
    setPasswordError(errors.password);
    if (errors.email) emailRef.current?.focus();
    else if (errors.password) passwordRef.current?.focus();
    return !errors.email && !errors.password;
  };

  async function signInWithEmail() {
    if (!validateInputs()) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email,
      password: password,
    });

    if (isEmailNotConfirmed(error)) {
      setUnconfirmed(true);
      setResendStatus(null);
    } else if (error) {
      setUnconfirmed(false);
      notify('Hiba bejelentkezéskor', 'Érvénytelen e-mail cím vagy jelszó.');
    }
    setLoading(false);
  }

  /** Sends the sign-up confirmation mail again (the same mail the sign-up sent). */
  async function resendConfirmation() {
    setLoading(true);
    setResendStatus(null);
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    setLoading(false);
    if (error) {
      setResendStatus({ ok: false, text: isRateLimited(error) ? RESEND_TOO_MANY : RESEND_FAILED });
      return;
    }
    setResendStatus({ ok: true, text: resendSentMessage(email) });
  }

  async function signUpWithEmail() {
    if (!validateInputs()) return;
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: email,
      password: password,
    });

    if (error) {
      notify('Hiba regisztrációkor', 'A regisztráció során hiba lépett fel. Kérlek, próbáld újra.');
    } else if (isRepeatedSignUp(data.user)) {
      // Supabase answers a sign-up for an already registered, confirmed e-mail with
      // HTTP 200 and an empty `identities` array ("user_repeated_signup") and sends
      // NO e-mail, so the "check your inbox" message would be misleading here.
      notify(
        'Ezzel az e-mail címmel már van fiók',
        'Nem küldtünk új megerősítő levelet. Jelentkezz be a jelszavaddal.',
        [{ text: 'Bejelentkezés', onPress: () => changeMode('signin') }],
      );
    } else if (data.session == null) {
      // The way back is a sign-in: after the confirmation mail this device opens on that tab.
      void rememberSignedIn();
      changeMode('signin');
      notify('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
    }
    // vc23 (Lumen L8): with a session the app goes on to the company profile by itself; the bare
    // "Sikeres regisztráció!" modal only stood over that form and had to be closed first.
    setLoading(false);
  }

  const submit = isLogin ? signInWithEmail : signUpWithEmail;

  /** Enter does what the button does (in a browser only, see isSubmitEnter), and like the button it rests during a request. */
  function submitOnEnter(e: TextInputKeyPressEvent) {
    if (!isSubmitEnter(e)) return;
    e.preventDefault();
    if (!loading) void submit();
  }

  /** In the e-mail field with no password yet, Enter goes on to the password. */
  function nextOnEnter(e: TextInputKeyPressEvent) {
    if (password || !isSubmitEnter(e)) {
      submitOnEnter(e);
      return;
    }
    e.preventDefault();
    passwordRef.current?.focus();
  }

  /** Where the recovery mail's link lands: the static reset page shipped with the web build. */
  const RESET_PASSWORD_URL = 'https://p-search-mobil.vercel.app/reset-password';

  async function sendPasswordReset() {
    if (!email || !isValidEmail(email)) {
      setEmailError(FIELD_ERRORS.resetNeedsEmail);
      emailRef.current?.focus();
      return;
    }
    setResetNotice(false);
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: RESET_PASSWORD_URL });
    setLoading(false);
    if (error) {
      const tooMany = isRateLimited(error);
      notify(
        'Nem sikerült a kérés',
        tooMany ? 'Túl sok kérés érkezett rövid idő alatt. Próbáld újra kicsit később.' : 'Kérlek, próbáld újra később.',
      );
      return;
    }
    // Same message whether or not the address exists: no account enumeration.
    if (Platform.OS === 'web') {
      setResetNotice(true);
    } else {
      notify(RESET_SENT_TITLE, RESET_SENT_MESSAGE);
    }
  }

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, wide && styles.scrollContentWide]}
        keyboardShouldPersistTaps="handled"
        testID="auth-scroll"
        ref={scrollRef}
      >
      <AuthHero wide={wide} insets={insets} />
      <View style={[styles.panel, wide && styles.panelWide, { paddingBottom: insets.bottom + (wide ? 32 : 12) }]} testID="auth-panel">
        <View style={[styles.form, wide && styles.formWide]} testID="auth-form">
          {accountDeleted && (
            <Text variant="bodyMedium" style={styles.notice} role="status" accessibilityLiveRegion="polite" testID="auth-account-deleted">
              {ACCOUNT_DELETED}
            </Text>
          )}
          <AuthModeTabs mode={isLogin ? 'signin' : 'signup'} onChange={changeMode} />
          {!isLogin && (
            <View style={styles.free} testID="auth-free-line">
              <Icon source="gift-outline" size={20} color={tokens.good} />
              <Text style={styles.freeText}>{AUTH_FREE_LINE}</Text>
            </View>
          )}
          <TextInput
            label="E-mail cím"
            onChangeText={(text) => {
              setEmail(text);
              if (emailError) setEmailError(null);
              // another address: the "not confirmed" note was about the previous one
              if (unconfirmed) { setUnconfirmed(false); setResendStatus(null); }
            }}
            value={email || (emailFilled ? ' ' : '')}
            render={(props) => <RNTextInput {...props} value={email} />}
            onKeyPress={nextOnEnter}
            ref={emailRef}
            error={!!emailError}
            aria-invalid={!!emailError}
            aria-describedby={emailError ? 'auth-email-error' : undefined}
            placeholder="ceged@pelda.hu"
            autoCapitalize={'none'}
            // Round 3 (Lumen P1): the e-mail keyboard and the password manager's autofill on phones.
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            autoCorrect={false}
            mode="outlined"
            style={styles.input}
            outlineStyle={styles.inputOutline}
            testID="auth-email"
          />
          {emailError ? (
            <HelperText type="error" visible nativeID="auth-email-error" id="auth-email-error" role="alert" accessibilityLiveRegion="polite" style={styles.fieldError} testID="auth-email-error">
              {emailError}
            </HelperText>
          ) : null}
          <TextInput
            label="Jelszó"
            onChangeText={(text) => {
              setPassword(text);
              if (passwordError) setPasswordError(null);
            }}
            value={password || (passwordFilled ? ' ' : '')}
            render={(props) => <RNTextInput {...props} value={password} />}
            onKeyPress={submitOnEnter}
            ref={passwordRef}
            error={!!passwordError}
            aria-invalid={!!passwordError}
            aria-describedby={passwordError ? 'auth-password-error' : undefined}
            secureTextEntry={!showPassword}
            placeholder="Jelszó"
            autoCapitalize={'none'}
            autoCorrect={false}
            // A new account gets the password manager's "suggest a strong password", sign-in its saved one.
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            textContentType={isLogin ? 'password' : 'newPassword'}
            right={
              <TextInput.Icon
                icon={showPassword ? 'eye-off' : 'eye'}
                onPress={() => setShowPassword(!showPassword)}
                accessibilityLabel={showPassword ? 'Jelszó elrejtése' : 'Jelszó megjelenítése'}
                // 44 px target (Paper's default box is 40; Lumen review 12-03 #10, Kenshin 10196).
                style={styles.toggle44}
                testID="auth-password-toggle"
              />
            }
            mode="outlined"
            style={styles.input}
            outlineStyle={styles.inputOutline}
            testID="auth-password"
          />
          {passwordError ? (
            <HelperText type="error" visible nativeID="auth-password-error" id="auth-password-error" role="alert" accessibilityLiveRegion="polite" style={styles.fieldError} testID="auth-password-error">
              {passwordError}
            </HelperText>
          ) : null}
          {/* The rule before typing; once the password is wrong, its error line says the same, so the rule steps aside. */}
          {!isLogin && !passwordError && (
            <Text variant="bodySmall" style={styles.hint} testID="auth-password-rule">
              {`Legalább ${PASSWORD_MIN_LENGTH} karakter.`}
            </Text>
          )}

          <Button
            mode="contained"
            disabled={loading}
            onPress={submit}
            style={styles.button}
            contentStyle={styles.buttonContent}
            labelStyle={styles.buttonLabel}
            testID="auth-submit"
          >
            {isLogin ? SIGN_IN_BUTTON : SIGN_UP_BUTTON}
          </Button>

          {isLogin && unconfirmed && (
            <View style={styles.unconfirmed} ref={unconfirmedRef} testID="auth-unconfirmed">
              <Text variant="bodyMedium" role="alert" accessibilityLiveRegion="polite" style={styles.unconfirmedText} testID="auth-unconfirmed-text">
                <Text style={styles.noticeTitle}>{UNCONFIRMED_TITLE}</Text>
                {`\n${UNCONFIRMED_MESSAGE}`}
              </Text>
              <Button
                mode="outlined"
                onPress={resendConfirmation}
                disabled={loading}
                style={styles.resendButton}
                contentStyle={styles.resendContent}
                testID="auth-resend"
              >
                {RESEND_BUTTON}
              </Button>
              {resendStatus && (
                <Text
                  variant="bodyMedium"
                  role="status"
                  accessibilityLiveRegion="polite"
                  style={resendStatus.ok ? styles.resendOk : styles.resendError}
                  testID="auth-resend-status"
                >
                  {resendStatus.text}
                </Text>
              )}
            </View>
          )}

          {!isLogin && (
            // Round 3 (Lumen P1): the sign-up names the terms and the privacy notice, with links.
            <Text variant="bodySmall" style={styles.consent} testID="auth-consent">
              {'A regisztrációval elfogadod az '}
              <LegalLink url={TERMS_URL} style={styles.link} testID="auth-terms-link">
                ÁSZF
              </LegalLink>
              {'-et és az '}
              <LegalLink url={PRIVACY_POLICY_URL} style={styles.link} testID="auth-privacy-link">
                Adatkezelési tájékoztatót
              </LegalLink>
              {'.'}
            </Text>
          )}

          {/* The wide window has it in the blue panel; the phone app must not say it (AuthHero). */}
          {!isLogin && !wide && Platform.OS === 'web' && <AuthProLine onPage />}

          {isLogin && (
            <AuthTextButton
              onPress={sendPasswordReset}
              disabled={loading}
              accessibilityLabel="Elfelejtett jelszó, visszaállító levél kérése"
              testID="auth-forgot-password"
            >
              Elfelejtett jelszó?
            </AuthTextButton>
          )}

          {isLogin && resetNotice && (
            <Text
              variant="bodyMedium"
              style={styles.notice}
              accessibilityLiveRegion="polite"
              role="status"
              testID="auth-reset-notice"
            >
              <Text style={styles.noticeTitle}>{RESET_SENT_TITLE}</Text>
              {`\n${RESET_SENT_MESSAGE}`}
            </Text>
          )}
        </View>
        <AuthTrustFooter />
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hint: {
    marginTop: -8,
    color: tokens.ink3,
  },
  // Under its field, in the form's 16 px gap. Paper's error red #B3261E on white is 6.5:1.
  fieldError: {
    marginTop: -12,
    paddingHorizontal: 4,
  },
  // Inline links stay in the sentence (WCAG 2.5.8 inline exception, Kenshin 10196); a 24 px line makes them easier
  // to hit, and the 44 px ÁSZF / privacy links stand under the card as well (AuthTrustFooter).
  consent: {
    color: tokens.ink2,
    textAlign: 'center',
    lineHeight: 24,
  },
  toggle44: {
    width: 44,
    height: 44,
    margin: 0,
  },
  notice: {
    color: tokens.good,
    backgroundColor: tokens.goodSoft,
    padding: 12,
    borderRadius: 8,
  },
  noticeTitle: {
    fontWeight: 'bold',
  },
  // the unconfirmed-account note: the amber of a warning, text AA on its background (#5D4037 on #FFF8E1)
  unconfirmed: {
    marginTop: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: tokens.warnSoft,
  },
  unconfirmedText: {
    color: tokens.warn,
  },
  resendButton: {
    marginTop: 10,
  },
  resendContent: {
    minHeight: 44,
  },
  resendOk: {
    marginTop: 8,
    color: tokens.good,
  },
  resendError: {
    marginTop: 8,
    color: tokens.bad,
  },
  link: {
    color: tokens.accentInk,
    textDecorationLine: 'underline',
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
  },
  scrollContent: {
    flexGrow: 1,
  },
  // Side by side; each panel is as tall as the window, or as the taller one.
  scrollContentWide: {
    flexDirection: 'row',
  },
  panel: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 18,
    justifyContent: 'space-between',
    gap: 8,
  },
  panelWide: {
    flex: 1,
    paddingHorizontal: 56,
    paddingTop: 32,
  },
  free: {
    flexDirection: 'row',
    gap: 10,
    marginVertical: 2,
  },
  freeText: {
    flex: 1,
    fontFamily: FONT.semibold,
    fontWeight: 'normal',
    fontSize: 14,
    lineHeight: 20,
    color: tokens.good,
  },
  // On a laptop the fields filled the window (a 1192 px wide button at 1280, 2026-11-13), so the form has a width.
  form: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    gap: 12,
  },
  // Centred by the height of sign-up with both field errors, so the tabs stay in place between the two forms and
  // when an error line appears.
  formWide: {
    maxWidth: 408,
    minHeight: 470,
    marginVertical: 'auto',
    gap: 16,
  },
  input: {
    backgroundColor: tokens.bg,
  },
  inputOutline: {
    borderRadius: 10,
  },
  button: {
    marginTop: 4,
    borderRadius: 14,
  },
  buttonContent: {
    minHeight: 56,
  },
  buttonLabel: {
    fontFamily: FONT.semibold,
    fontSize: 17,
    lineHeight: 24,
  },
});
