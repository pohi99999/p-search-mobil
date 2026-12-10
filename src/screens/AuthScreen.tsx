import React, { useRef, useState } from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform, Linking, ScrollView, type TextInput as RNTextInput } from 'react-native';
import { TextInput, Button, Text, Surface, HelperText, useTheme } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { PRIVACY_POLICY_URL, TERMS_URL } from '../lib/legalLinks';
import { AuthIntro } from '../components/auth/AuthIntro';
import { AuthTrustFooter } from '../components/auth/AuthTrustFooter';
import { AuthTextButton } from '../components/auth/AuthTextButton';
import { logger } from '../utils/logger';
import { notify } from '../lib/notify';
import { tokens } from '../config/tokens';

/** The minimum the sign-up check below enforces; shown under the password field before the user types. */
export const PASSWORD_MIN_LENGTH = 8;

/** True when Supabase reports the e-mail is already registered (empty identities, no mail sent). */
export function isRepeatedSignUp(user: { identities?: unknown[] | null } | null | undefined): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}

/**
 * Review 2026-11-03: the envelope and padlock in front of the fields only decorate. Paper renders every
 * TextInput.Icon as a button, so on web each was a tab stop with no readable name. These props take
 * them out of the tab order and hide them from assistive technology; the eye button keeps its own.
 */
const DECORATIVE_ICON_PROPS = {
  focusable: false,
  tabIndex: -1,
  accessible: false,
  importantForAccessibility: 'no-hide-descendants',
  'aria-hidden': true,
} as const;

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
 * UX round 2026-12-03 (Marveen 10159, the final v3 of Stratéga's pozicionalas.md, Péter 19601: mobile and web):
 * the one-sentence promise under the name and three reasons. Each says only what the app does today:
 * - the first search starts by itself once the profile is saved (useHomeData), with deadline and the official link;
 * - followed grants and their deadlines in one place, the ones within 14 days marked (deadline.ts DEADLINE_SOON_DAYS,
 *   followedGrants on the server); no push, no instant alert, no eligibility check, not "every grant";
 * - Pro: plan and document; bought in the mobile app (the web has no store packages, so the web says so).
 */
export const AUTH_TAGLINE = 'Pályázatok és hitelek a vállalkozásodhoz illesztve, telefonon és weben: megtalálod, követed és felkészülsz a beadásra.';

/** The weekly e-mail (#302) is not live yet: its sentence shows only once this is switched on. */
export const WEEKLY_EMAIL_LIVE = false;
export const WEEKLY_EMAIL_SENTENCE = 'Hetente e-mailben szólunk az új találatokról.';
const WEEKLY_EMAIL_SENTENCE_INLINE = 'hetente e-mailben szólunk az új találatokról.';

type PromiseLine = { icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']; title: string; text: string };

export function authPromiseLines(platform: string = Platform.OS, weeklyEmailLive: boolean = WEEKLY_EMAIL_LIVE): PromiseLine[] {
  return [
    {
      icon: 'rocket-launch-outline',
      title: 'Percek alatt indulsz.',
      text: 'Add meg a vállalkozásod adatait, és az első keresés magától elindul: látod a hozzád illő pályázatokat és hiteleket, határidővel és a hivatalos kiírás linkjével.',
    },
    {
      icon: 'calendar-clock',
      title: 'Mindig nálad.',
      text: weeklyEmailLive
        ? `Telefonon és gépen ugyanaz a fiók: a követett pályázataidat és a határidőket egy helyen látod, és ${WEEKLY_EMAIL_SENTENCE_INLINE}`
        : 'A követett pályázataid határidejét egy helyen látod, és kiemeljük a hamarosan lejárókat.',
    },
    platform === 'web'
      ? { icon: 'file-document-edit-outline', title: 'Pro, ha komolyra fordul.', text: 'Akcióterv és dokumentumvázlat a beadáshoz, 14 napig ingyen, kártya nélkül.' }
      : {
          icon: 'file-document-edit-outline',
          title: 'Pro, ha komolyra fordul.',
          text: 'Akcióterv és dokumentumvázlat a beadáshoz; előfizetés egy koppintással az appban, bármikor lemondható.',
        },
  ];
}

/** The lines on this platform (kept as a constant name for the tests and callers). */
export const AUTH_PROMISE_LINES: PromiseLine[] = authPromiseLines();

export function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [isLogin, setIsLogin] = useState(true);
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
  const theme = useTheme();

  const isValidEmail = (email: string) => fieldErrors(email, 'x'.repeat(PASSWORD_MIN_LENGTH)).email === null;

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
        [{ text: 'Bejelentkezés', onPress: () => setIsLogin(true) }],
      );
    } else if (data.session == null) {
      notify('Sikeres regisztráció!', 'Kérlek ellenőrizd az e-mail fiókodat a megerősítő linkért.');
    }
    // vc23 (Lumen L8): with a session the app goes on to the company profile by itself; the bare
    // "Sikeres regisztráció!" modal only stood over that form and had to be closed first.
    setLoading(false);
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
      {/* vc23 (Lumen L8): with the promise lines the card is taller than a 360x640 screen; centred in a plain View
          its top was cut off (web, measured). A ScrollView keeps it centred when it fits and scrollable when not. */}
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" testID="auth-scroll">
      <Surface style={styles.surface} elevation={4}>
        <View style={styles.header} testID="auth-header">
          <Text variant="headlineMedium" role="heading" aria-level={1} style={{ fontWeight: 'bold', color: theme.colors.primary }}>
            P-Search
          </Text>
          <Text variant="bodyMedium" style={styles.tagline} testID="auth-tagline">
            {AUTH_TAGLINE}
          </Text>
        </View>

        <AuthIntro />

        {/* vc23 (Lumen L8): what the app does, before the e-mail field. Only what it really does today. */}
        <View style={styles.promise} testID="auth-promise">
          {AUTH_PROMISE_LINES.map(({ icon, title, text }) => (
            <View key={icon} style={styles.promiseRow}>
              <MaterialCommunityIcons name={icon} size={20} color={tokens.accentInk} />
              <Text variant="bodyMedium" style={styles.promiseText}>
                <Text style={styles.promiseTitle}>{title}</Text>
                {` ${text}`}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.form} testID="auth-form">
          <TextInput
            label="E-mail cím"
            left={<TextInput.Icon icon={(props) => <MaterialCommunityIcons name="email" {...props} />} {...DECORATIVE_ICON_PROPS} testID="auth-email-icon" />}
            onChangeText={(text) => {
              setEmail(text);
              if (emailError) setEmailError(null);
              // another address: the "not confirmed" note was about the previous one
              if (unconfirmed) { setUnconfirmed(false); setResendStatus(null); }
            }}
            value={email}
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
            testID="auth-email"
          />
          {emailError ? (
            <HelperText type="error" visible nativeID="auth-email-error" id="auth-email-error" role="alert" accessibilityLiveRegion="polite" style={styles.fieldError} testID="auth-email-error">
              {emailError}
            </HelperText>
          ) : null}
          <TextInput
            label="Jelszó"
            left={<TextInput.Icon icon={(props) => <MaterialCommunityIcons name="lock" {...props} />} {...DECORATIVE_ICON_PROPS} testID="auth-password-icon" />}
            onChangeText={(text) => {
              setPassword(text);
              if (passwordError) setPasswordError(null);
            }}
            value={password}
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
            onPress={isLogin ? signInWithEmail : signUpWithEmail}
            style={styles.button}
            contentStyle={{ paddingVertical: 8 }}
          >
            {isLogin ? 'Bejelentkezés' : 'Regisztráció'}
          </Button>

          {isLogin && unconfirmed && (
            <View style={styles.unconfirmed} testID="auth-unconfirmed">
              <Text variant="bodyMedium" role="alert" accessibilityLiveRegion="polite" style={styles.unconfirmedText} testID="auth-unconfirmed-text">
                <Text style={styles.noticeTitle}>{UNCONFIRMED_TITLE}</Text>
                {`\n${UNCONFIRMED_MESSAGE}`}
              </Text>
              <Button
                mode="outlined"
                onPress={resendConfirmation}
                disabled={loading}
                style={styles.resendButton}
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
              <Text
                style={styles.link}
                accessibilityRole="link"
                onPress={() => openLegal(TERMS_URL)}
                testID="auth-terms-link"
              >
                ÁSZF
              </Text>
              {'-et és az '}
              <Text
                style={styles.link}
                accessibilityRole="link"
                onPress={() => openLegal(PRIVACY_POLICY_URL)}
                testID="auth-privacy-link"
              >
                Adatkezelési tájékoztatót
              </Text>
              {'.'}
            </Text>
          )}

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

          {/* Wraps instead of being cut at a large font (Marveen 10693): AuthTextButton. */}
          <AuthTextButton
            onPress={() => {
              setIsLogin(!isLogin);
              setEmailError(null);
              setPasswordError(null);
              setUnconfirmed(false);
              setResendStatus(null);
            }}
            testID="auth-mode-switch"
          >
            {isLogin ? 'Nincs még fiókod? Regisztrálj!' : 'Már van fiókod? Lépj be!'}
          </AuthTextButton>
        </View>
      </Surface>
      <AuthTrustFooter />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function openLegal(url: string) {
  Linking.openURL(url).catch((err) => logger.error('A jogi oldal nem nyílt meg:', err));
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
  // Marveen 10699 (12-05): at 360x780 the sign-in button ended at 792 px, 12 px under the first screen (measured, live
  // too). The space comes out of the gaps above it (26 px); the side paddings stay, so no text wraps differently.
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  surface: {
    // On a laptop the card filled the window (a 1192 px wide button at 1280, 2026-11-13).
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    // 20, not 24 (round 12-03), and 16 on top (12-05): the sign-in button has to stay in the first screen at 360x780.
    padding: 20,
    paddingTop: 16,
    borderRadius: 16,
    backgroundColor: tokens.surface,
  },
  promise: {
    marginBottom: 10,
    gap: 6,
  },
  promiseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  // #424242 on white is 10.4:1.
  promiseText: {
    flex: 1,
    color: tokens.ink2,
  },
  // #263238 on white is 15.4:1.
  promiseTitle: {
    color: tokens.ink,
    fontWeight: 'bold',
  },
  // #37474F on white is 9.9:1 (the old subtitle used the theme's secondary).
  tagline: {
    color: tokens.ink,
    marginTop: 4,
    textAlign: 'center',
  },
  header: {
    alignItems: 'center',
    // 10, not 32: with the intro (round 12-03) the sign-in button has to stay in the first screen at 360x780.
    marginBottom: 10,
  },
  form: {
    gap: 12,
  },
  input: {
    backgroundColor: tokens.surface,
  },
  button: {
    marginTop: 8,
    borderRadius: 8,
  },
});
