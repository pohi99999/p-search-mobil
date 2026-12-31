import React, { useEffect, useRef, useState } from 'react';
import { ProfileStrength } from '../components/ProfileStrength';
import { PROFILE_EXAMPLES, companyFormNumber, companyNumberProblem, profileFieldLabel, profileRevenue, type ProfileNumberKey } from '../lib/profileCompleteness';
import { View, StyleSheet, ScrollView, type AlertButton } from 'react-native';
import { TextInput, Button, Text, Surface, HelperText, IconButton } from 'react-native-paper';
import { supabase } from '../lib/supabase';
import { huTaxNumberWarning, normalizeHuTaxNumber } from '../lib/taxNumber';
import { AdBanner } from '../components/AdBanner';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import type { RouteProp } from '@react-navigation/native';
import { useProfile } from '../context/ProfileContext';
import type { BusinessProfile } from '../types/database';

import { getErrorMessage } from '../utils/error';
import { logger } from '../utils/logger';
import { profileFlags, track } from '../services/events';
import { notify } from '../lib/notify';
import { scoredKey } from '../lib/searchedProfile';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '../config/tokens';

type OnboardingScreenNavigationProp = NativeStackNavigationProp<RootStackParamList, 'Onboarding'>;

type OnboardingScreenRouteProp = RouteProp<RootStackParamList, 'Onboarding'>;

const FORM_KEYS = ['company_name', 'tax_number', 'industry_code', 'employee_count', 'yearly_revenue', 'goals'] as const;
type CompanyForm = Record<(typeof FORM_KEYS)[number], string>;

// What was typed into the form of a stored company and not saved when the form was left (round 12-31: with the menu
// beside it one click leads away). Opening the form again gives it back. In memory only, and for the same company only.
// `filled` is what the form was opened with: only the fields that differ from it were typed.
let unsaved: { profileId: string; form: CompanyForm; filled: CompanyForm } | null = null;
export const forgetUnsavedForTest = () => { unsaved = null; };
export const LEFT_UNSAVED = ['A módosítás nincs mentve', 'Amit a cégprofilba beírtál, megmarad, amíg nyitva van a P-Search. A Cégprofilban mentheted el.'] as const;
export const UNSAVED_NOTE = 'A legutóbb beírt adataidat látod. Még nincsenek mentve.';

export function OnboardingScreen({ navigation, route }: { navigation: OnboardingScreenNavigationProp; route?: OnboardingScreenRouteProp }) {
  // Card fa68ea84: the same form edits an existing profile (Settings -> Cégprofil szerkesztése).
  // Until now a profile could be filled once (onboarding or the profile gate) and never corrected.
  const { profile: existingProfile, refreshProfile } = useProfile();
  const editRequested = route?.params?.edit === true;
  const editMode = editRequested && !!existingProfile;
  // Opened as an edit while the context holds no profile (its fetch failed or has not finished): the screen loads the
  // user's own row itself. Until that has worked the form stays unsaveable, so an empty form can never overwrite a
  // stored profile (PR #249 review, Péter 11611).
  const needsOwnLoad = editRequested && !existingProfile;
  type OwnLoad =
    | { state: 'idle' | 'none' } // idle = the load is pending
    | { state: 'ready'; profile: BusinessProfile }
    | { state: 'error'; message: string };
  const [ownLoad, setOwnLoad] = useState<OwnLoad>({ state: 'idle' });
  const editing = editMode || ownLoad.state === 'ready';
  const saveBlocked = needsOwnLoad && ownLoad.state !== 'ready' && ownLoad.state !== 'none';
  // Edge-to-edge: when no banner is shown (Pro, or the ad failed), the button must still clear the navigation bar.
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Field-level errors: one message under the field it belongs to (until now a bad number gave the generic
  // "Hiba történt a mentés során." at the top of the form, far from the button and naming no field).
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const clearFieldError = (key: keyof FieldErrors) =>
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));

  const [form, setForm] = useState<CompanyForm>({
    company_name: '',
    tax_number: '',
    industry_code: '',
    employee_count: '',
    yearly_revenue: '',
    goals: '',
  });
  const formFrom = (p: BusinessProfile) => ({
    company_name: p.company_name ?? '',
    tax_number: p.tax_number ?? '',
    industry_code: p.industry_code ?? '',
    employee_count: p.employee_count != null ? String(p.employee_count) : '',
    yearly_revenue: String(profileRevenue(p) ?? ''),
    goals: p.goals ?? '',
  });
  const [broughtBack, setBroughtBack] = useState(false);
  const [filled, setFilled] = useState<CompanyForm | null>(null);
  const fillFrom = (p: BusinessProfile) => {
    const now = formFrom(p);
    const kept = unsaved?.profileId === p.id ? unsaved : null;
    // Only what was typed comes back, over the company as it is now: a statement read on "Iratok" in the meantime may
    // have given it a new revenue. Where the same field was changed there too, the newer stored value stays.
    const typed = kept ? FORM_KEYS.filter((k) => kept.form[k] !== kept.filled[k] && now[k] === kept.filled[k]) : [];
    setForm({ ...now, ...Object.fromEntries(typed.map((k) => [k, kept!.form[k]])) });
    setFilled(now);
    setBroughtBack(typed.length > 0);
  };
  const stored = editMode ? existingProfile : ownLoad.state === 'ready' ? ownLoad.profile : null;
  // What to keep when the screen goes: nothing without a change, after "Mégse", or while a save runs (it leaves by itself).
  const cancelled = useRef(false);
  const toKeep = useRef<typeof unsaved>(null);
  useEffect(() => {
    const changed = filled !== null && FORM_KEYS.some((k) => filled[k] !== form[k]);
    toKeep.current = stored && changed && !loading ? { profileId: stored.id, form, filled } : null;
  });
  useEffect(() => () => {
    unsaved = cancelled.current ? null : toKeep.current;
    if (unsaved) notify(...LEFT_UNSAVED);
  }, []);
  useEffect(() => {
    if (!editMode || !existingProfile) return;
    fillFrom(existingProfile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editMode, existingProfile?.id]);
  // The fallback load: the user's own row (RLS: own profile only), the whole row, to prefill the form.
  useEffect(() => {
    if (!needsOwnLoad) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) throw new Error('Nincs bejelentkezett felhasználó!');
        const { data: ownRow, error: loadError } = await supabase
          .from('business_profiles')
          .select('*')
          .eq('user_id', session.user.id)
          .limit(1)
          .maybeSingle();
        if (loadError) throw loadError;
        if (cancelled) return;
        if (ownRow) {
          fillFrom(ownRow as BusinessProfile);
          setOwnLoad({ state: 'ready', profile: ownRow as BusinessProfile });
        } else {
          setOwnLoad({ state: 'none' });
        }
      } catch (e: unknown) {
        if (!cancelled) setOwnLoad({ state: 'error', message: getErrorMessage(e) || 'ismeretlen hiba' });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsOwnLoad]);
  const [viesHint, setViesHint] = useState<string | null>(null);
  // A malformed tax number only warns, and only once the user left the field or pressed save (not mid-typing).
  const [taxTouched, setTaxTouched] = useState(false);
  const taxWarning = taxTouched ? huTaxNumberWarning(form.tax_number) : null;
  const [viesLookedUp, setViesLookedUp] = useState<string | null>(null);

  // VIES pre-fill (kanban eeac42d8, B2/3): once the tax number is whole and looks right (the first 8 digits alone were
  // looked up and called wrong at the same time, 12-24), ask the vies-check function for the registered name/address and
  // fill ONLY an empty company-name field. A miss or an outage changes nothing.
  const lookupVies = async (taxNumber: string, currentCompanyName: string) => {
    const vat8 = normalizeHuTaxNumber(taxNumber);
    if (!vat8 || vat8 === viesLookedUp || huTaxNumberWarning(taxNumber)) return;
    setViesLookedUp(vat8);
    try {
      const { data, error: fnError } = await supabase.functions.invoke('vies-check', { body: { tax_number: vat8 } });
      if (fnError || !data?.found) {
        setViesHint(null);
        return;
      }
      setViesHint(`VIES: ${data.name ?? ''}${data.address ? `, ${data.address}` : ''}`);
      if (!currentCompanyName.trim() && data.name) {
        setForm((prev) => (prev.company_name.trim() ? prev : { ...prev, company_name: data.name }));
      }
    } catch (e: unknown) {
      logger.warn('VIES lekérdezés hiba:', getErrorMessage(e));
    }
  };


  const handleSave = async () => {
    if (saveBlocked) {
      setError(ownLoad.state === 'error'
        ? 'A cégprofil betöltése nem sikerült, ezért a mentés le van tiltva. Lépj vissza, és nyisd meg újra.'
        : 'A cégprofil betöltése még tart, a mentés a betöltés után lehetséges.');
      return;
    }
    setTaxTouched(true);
    // "8 fő", "120.000.000" and "120 000 000 Ft" are numbers too (profileCompleteness.ts); anything else is reported at its field.
    const errors = validateProfileForm(form.company_name, form.employee_count, form.yearly_revenue);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) throw new Error('Nincs bejelentkezett felhasználó!');

      const values = {
        company_name: form.company_name,
        tax_number: form.tax_number,
        industry_code: form.industry_code,
        employee_count: numberOrNull(form.employee_count, 'employee_count'),
        yearly_revenue: numberOrNull(form.yearly_revenue, 'yearly_revenue'),
        // One revenue: the form was filled from it (profileRevenue), so an older net_revenue must not come back.
        net_revenue: null,
        goals: form.goals,
      };

      // The row to update: the context's profile, or the one the fallback load found (the form was prefilled from it);
      // none at all (the user never saved a profile) is a first save, an insert.
      const editId = editMode && existingProfile ? existingProfile.id : ownLoad.state === 'ready' ? ownLoad.profile.id : null;

      if (editId) {
        // Edit: update the user's own row (RLS: own profile only), refresh the context, go back.
        const { error: updateError } = await supabase
          .from('business_profiles')
          .update(values)
          .eq('id', editId);
        if (updateError) throw updateError;
        track('profile_updated', profileFlags(values));
        await refreshProfile();
        if (navigation.canGoBack()) navigation.goBack(); else navigation.replace('Home');
        // Round 6 (live 2026-11-25, item 8): the save went back without a word. The note is shown after leaving,
        // so however it is closed, nobody is left on the form.
        // Round 12-31 (Stratéga 2): the search is offered where the data changed, and only when it reads something new; it
        // is the ordinary one, counted in the day's searches. `navigate`, not popTo: this screen is gone by the press.
        const before = editMode && existingProfile ? existingProfile : ownLoad.state === 'ready' ? ownLoad.profile : null;
        const searchable = before !== null && scoredKey(before) !== scoredKey({ ...before, ...values });
        notify('A cégprofil mentve', 'A következő AI-keresés már az új adatokkal fut.', ...(searchable ? [[
          { text: 'Rendben', style: 'cancel' },
          { text: 'Keresés most', onPress: () => navigation.navigate('Home', { search: true }, { pop: true }) },
        ] satisfies AlertButton[]] : []));
        return;
      }

      const { data: newProfile, error: dbError } = await supabase
        .from('business_profiles')
        .insert([{ user_id: session.user.id, ...values }])
        .select()
        .single();

      // The context cached "no profile" at login, so without a refresh the Copilot sent business_profile_id: null
      // for the rest of the session (live chat test 2026-10-25, Marveen 4938). A failed refresh must not block Home.
      const refreshAndGoHome = async () => {
        try {
          await refreshProfile();
        } catch (err) {
          logger.warn('Profil-frissítés hiba:', err);
        }
        navigation.replace('Home');
      };

      // The unique index on user_id: this user already has a profile (a double tap, another device, or a read that failed and
      // opened the empty form). What was typed goes into that row; a field left empty says nothing about what is stored there.
      if (dbError?.code === '23505') {
        const typed = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && String(v).trim() !== ''));
        const { error: typedError } = await supabase
          .from('business_profiles')
          .update('yearly_revenue' in typed ? { ...typed, net_revenue: null } : typed)
          .eq('user_id', session.user.id);
        if (typedError) throw typedError;
        await refreshAndGoHome();
        return;
      }
      if (dbError) throw dbError;
      track('onboarding_done', profileFlags(values));

      // Keresés indítása edge functionön keresztül (Fire and forget, nem várjuk meg)
      if (newProfile) {
        supabase.functions.invoke('trigger-n8n-webhook', {
          body: {
            business_id: newProfile.id,
            action: 'new_profile_created'
          }
        }).catch(err => logger.warn('Edge function hívás hiba:', err));
      }

      // Siker esetén navigálás a Home oldalra
      await refreshAndGoHome();
    } catch (e: unknown) {
      setError((getErrorMessage(e)) || 'Hiba történt a mentés során.');
    } finally {
      setLoading(false);
    }
  };

  const title = editRequested && ownLoad.state !== 'none' ? 'Cégprofil szerkesztése' : 'Cégprofil létrehozása';
  return (
    <View style={{ flex: 1, backgroundColor: tokens.bg }}>
      {/* Round 2, Lumen P2-3: opened from Settings, the editor had no way back but the system back button. */}
      {editRequested ? (
        <View style={styles.header}>
          <IconButton
            icon="arrow-left"
            size={24}
            onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Settings'))}
            accessibilityLabel="Vissza a beállításokhoz"
            testID="onboarding-back"
            style={styles.iconTarget44}
          />
          <Text role="heading" aria-level={1} variant="titleLarge" style={styles.headerTitle}>
            {title}
          </Text>
        </View>
      ) : null}
      <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 16 + insets.bottom }} testID="onboarding-scroll">
        <Surface style={styles.surface} elevation={2}>
          {/* The edit has its title in the header; it stood there twice (round 12-31). */}
          {editRequested ? null : <Text role="heading" aria-level={2} variant="headlineMedium" style={styles.title}>{title}</Text>}
          <Text variant="bodyMedium" style={styles.subtitle}>
            {editRequested && ownLoad.state !== 'none'
              ? 'Javítsd vagy egészítsd ki a cég adatait. A mentés után a következő AI keresés már az új adatokkal fut.'
              : 'Kérjük, add meg a cég alapvető adatait, hogy az AI megkereshesse számodra a leginkább megfelelő pályázatokat!'}
          </Text>
          {/* Péter's test 2026-11-07 (P2-5): nothing said that the company name is the only required field. */}
          <Text variant="bodySmall" style={styles.requiredNote} testID="onboarding-required-note">
            Csak a csillaggal jelölt cégnév kötelező. Minél több adatot adsz meg, annál pontosabb a találat.
          </Text>
          {broughtBack && stored ? (
            <View style={styles.broughtBack} testID="onboarding-brought-back">
              <Text variant="bodyMedium" style={styles.broughtBackText}>{UNSAVED_NOTE}</Text>
              <Button
                mode="text"
                onPress={() => { const now = formFrom(stored); setForm(now); setFilled(now); setFieldErrors({}); setBroughtBack(false); }}
                contentStyle={styles.target44}
                testID="onboarding-back-to-stored"
              >
                Vissza a mentett adatokhoz
              </Button>
            </View>
          ) : null}
          <ProfileStrength form={form} />

          <TextInput
            label="Cégnév *"
            accessibilityLabel="Cégnév"
            value={form.company_name}
            onChangeText={(text) => {
              setForm({ ...form, company_name: text });
              clearFieldError('company_name');
            }}
            style={styles.input}
            mode="outlined"
            error={!!fieldErrors.company_name}
          />
          <FieldError message={fieldErrors.company_name} />

          <TextInput
            label="Adószám"
            accessibilityLabel="Adószám"
            value={form.tax_number}
            onChangeText={(text) => {
              setForm({ ...form, tax_number: text });
              lookupVies(text, form.company_name);
            }}
            onBlur={() => {
              setTaxTouched(true);
              lookupVies(form.tax_number, form.company_name);
            }}
            style={styles.input}
            mode="outlined"
            keyboardType="numeric"
          />
          {taxWarning ? (
            <HelperText type="info" visible style={styles.taxWarning} testID="onboarding-tax-warning">
              {taxWarning}
            </HelperText>
          ) : null}
          {viesHint ? (
            <Text variant="bodySmall" style={styles.viesHint} accessibilityLabel="VIES találat">
              {viesHint}
            </Text>
          ) : null}

          <TextInput
            label={profileFieldLabel('industry_code')}
            accessibilityLabel={profileFieldLabel('industry_code')}
            value={form.industry_code}
            onChangeText={(text) => setForm({ ...form, industry_code: text })}
            style={styles.input}
            mode="outlined"
          />
          <Text variant="bodySmall" style={styles.fieldNote} testID="onboarding-teaor-hint">
            {`Például ${PROFILE_EXAMPLES.industry_code}. Ha nem tudod a kódot, írd le, mivel foglalkozik a cég.`}
          </Text>

          <TextInput
            label={profileFieldLabel('employee_count')}
            accessibilityLabel={profileFieldLabel('employee_count')}
            value={form.employee_count}
            onChangeText={(text) => {
              setForm({ ...form, employee_count: text });
              clearFieldError('employee_count');
            }}
            style={styles.input}
            keyboardType="numeric"
            mode="outlined"
            error={!!fieldErrors.employee_count}
          />
          <FieldError message={fieldErrors.employee_count} />
          {fieldErrors.employee_count ? null : (
            <Text variant="bodySmall" style={styles.fieldNote} testID="onboarding-employees-hint">{`Számmal, például ${PROFILE_EXAMPLES.employee_count}`}</Text>
          )}

          <TextInput
            label={profileFieldLabel('yearly_revenue')}
            accessibilityLabel={profileFieldLabel('yearly_revenue')}
            value={form.yearly_revenue}
            onChangeText={(text) => {
              setForm({ ...form, yearly_revenue: text });
              clearFieldError('yearly_revenue');
            }}
            style={styles.input}
            keyboardType="numeric"
            mode="outlined"
            error={!!fieldErrors.yearly_revenue}
          />
          <FieldError message={fieldErrors.yearly_revenue} />
          {fieldErrors.yearly_revenue ? null : (
            <Text variant="bodySmall" style={styles.fieldNote} testID="onboarding-revenue-hint">{`Számmal, például ${PROFILE_EXAMPLES.yearly_revenue}`}</Text>
          )}

          <TextInput
            // Péter's test 2026-11-07 (P2-5): the long label was cut at "pl. gépbeszer..."; the example is the placeholder now.
            label={profileFieldLabel('goals')}
            accessibilityLabel={profileFieldLabel('goals')}
            placeholder={`pl. ${PROFILE_EXAMPLES.goals}`}
            value={form.goals}
            onChangeText={(text) => setForm({ ...form, goals: text })}
            style={styles.input}
            multiline
            numberOfLines={3}
            mode="outlined"
          />

          {/* Next to the button the user just pressed: a summary when a field is wrong, or the save error. */}
          {Object.keys(fieldErrors).some((k) => fieldErrors[k as keyof FieldErrors]) ? (
            <HelperText type="error" visible testID="onboarding-fix-fields">
              Javítsd a pirossal jelölt mezőt, és mentsd újra.
            </HelperText>
          ) : null}
          {needsOwnLoad && ownLoad.state === 'idle' ? (
            <HelperText type="info" visible testID="onboarding-own-loading">A cégprofil betöltése folyamatban…</HelperText>
          ) : null}
          {ownLoad.state === 'error' ? (
            <HelperText type="error" visible testID="onboarding-own-load-error">
              A cégprofil betöltése nem sikerült: {ownLoad.message}. A mentés le van tiltva, hogy az üres űrlap ne írja felül a tárolt adatokat. Lépj vissza, és nyisd meg újra.
            </HelperText>
          ) : null}
          {error && <HelperText type="error" visible={true}>{error}</HelperText>}

          <Button 
            mode="contained" 
            onPress={handleSave} 
            loading={loading}
            disabled={loading || saveBlocked}
            style={styles.button}
            contentStyle={styles.target44}
            testID="onboarding-save"
          >
            {editing ? 'Mentés' : 'Mentés és keresés indítása'}
          </Button>
          {editRequested ? (
            <Button
              mode="text"
              onPress={() => {
                cancelled.current = true;
                if (navigation.canGoBack()) navigation.goBack(); else navigation.navigate('Settings');
              }}
              disabled={loading}
              style={styles.cancelButton}
              contentStyle={styles.target44}
              testID="onboarding-cancel"
            >
              Mégse
            </Button>
          ) : null}
        </Surface>
      </ScrollView>
      <AdBanner />
    </View>
  );
}

type FieldErrors = Partial<Record<'company_name' | 'employee_count' | 'yearly_revenue', string>>;

/** The number to save from a field that passed validateProfileForm; an empty field is null. */
const numberOrNull = (raw: string, field: ProfileNumberKey): number | null => {
  const digits = companyFormNumber(raw, field);
  return digits === null ? null : Number(digits);
};

/** Field-level validation of the company form, on the numbers as they were typed. */
export function validateProfileForm(companyName: string, employeeCount: string, yearlyRevenue: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!companyName.trim()) errors.company_name = 'A cégnév megadása kötelező!';
  // The same rule the profile bar counts by (companyFormNumber, vc23 L8), with its upper limits (card 7a7cfa69).
  const employees = employeeCount.trim() ? companyNumberProblem(employeeCount, 'employee_count') : null;
  const revenue = yearlyRevenue.trim() ? companyNumberProblem(yearlyRevenue, 'yearly_revenue') : null;
  if (employees === 'notNumber') errors.employee_count = `Csak számot írj, például ${PROFILE_EXAMPLES.employee_count}.`;
  if (employees === 'tooLarge') errors.employee_count = 'Legfeljebb 1 000 000 főt írhatsz.';
  if (revenue === 'notNumber') errors.yearly_revenue = `Csak számot írj forintban, például ${PROFILE_EXAMPLES.yearly_revenue}.`;
  if (revenue === 'tooLarge') errors.yearly_revenue = 'Legfeljebb 15 számjegyű összeget írhatsz.';
  return errors;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <HelperText type="error" visible style={styles.fieldError}>
      {message}
    </HelperText>
  );
}

const styles = StyleSheet.create({
  // 44 px: the smallest comfortable touch target (Ellenőr 10530: the Paper button was 38-40 px tall here).
  target44: {
    minHeight: 44,
  },
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    // As on the full list: 64 px (it was 88).
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  headerTitle: {
    flex: 1,
    color: tokens.heading,
  },
  broughtBack: {
    alignItems: 'center',
    marginBottom: 16,
  },
  broughtBackText: {
    textAlign: 'center',
    color: tokens.warn,
  },
  cancelButton: {
    marginTop: 8,
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
    padding: 16,
  },
  surface: {
    padding: 20,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    marginBottom: 40,
  },
  title: {
    textAlign: 'center',
    marginBottom: 8,
    fontWeight: 'bold',
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: 8,
    color: tokens.ink2,
  },
  requiredNote: {
    textAlign: 'center',
    marginBottom: 24,
    color: tokens.ink3,
  },
  fieldNote: {
    color: tokens.ink3,
    marginTop: -8,
    marginBottom: 12,
  },
  input: {
    marginBottom: 16,
  },
  fieldError: {
    marginTop: -14,
    marginBottom: 8,
  },
  taxWarning: {
    color: tokens.warn,
    marginTop: -14,
    marginBottom: 8,
  },
  viesHint: {
    color: tokens.good,
    marginTop: -6,
    marginBottom: 10,
  },
  button: {
    marginTop: 8,
    paddingVertical: 6,
  },
});
