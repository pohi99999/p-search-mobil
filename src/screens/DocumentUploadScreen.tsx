import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import {
  ActivityIndicator,
  Banner,
  Button,
  Card,
  IconButton,
  Snackbar,
  Text,
  HelperText,
} from 'react-native-paper';
import { supabase } from '../lib/supabase';
import { useProfile } from '../context/ProfileContext';
import { logger } from '../utils/logger';
import { track } from '../services/events';
import { getErrorMessage } from '../utils/error';
import { profileFlags } from '../services/eventMeta';
import type { BusinessProfile } from '../types/database';
import { StatementReview } from '../components/StatementReview';
import { differingStatementRevenue, formatWhole, hasFinancials, statementFromProfile, type ReviewUpdates, type Statement, type StatementWarning } from '../lib/statementReview';
import type { DocumentUploadScreenProps } from '../types/navigation';
import { TAB_PAGE_HEADINGS } from '../config/screenTitles';
import { tokens } from '../config/tokens';
import { EBITDA_MEANING } from '../lib/glossary';
import { LOAD_RETRY_LABEL } from '../lib/loadRetry';
import { MENU_PAGE_HEADER } from '../components/SideMenu';
import { useLayoutMode } from '../lib/layoutMode';

// The process-master-document cap (supabase/functions/_shared/input-limits.ts MAX_DOCUMENT_BYTES):
// a bigger file is refused with 413 anyway, so say why before uploading it (SECURITY_AUDIT.md H1).
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_TOO_LARGE_MESSAGE = 'A dokumentum legfeljebb 10 MB lehet. Tölts fel kisebb fájlt (például tömörített PDF-et vagy kisebb felbontású fotót).';

type ProcessMasterDocumentResponse = {
  success: boolean;
  document_id: string | null;
  message: string;
  extracted_data: Statement;
  /** The company named on the document, only to show it here. */
  document_company?: string | null;
  warnings?: StatementWarning[];
  error?: string;
};

type Review = { id: string; mode?: 'edit'; statement: Statement; company: string | null; warnings: StatementWarning[] };

const SAVE_ERROR = 'A mentés nem sikerült, a cégprofilod nem változott. Próbáld újra.';
const GENERIC_ERROR = 'Nem sikerült feldolgozni a dokumentumot. Kérjük, próbáld újra később.';
const DAILY_CAP_ERROR = 'Mára elérted a dokumentumfeltöltések keretét. Holnap újra feltölthetsz.';

/** In a browser expo-document-picker's `base64` is a whole data URL ("data:application/pdf;base64,JVBE..."). */
export const bareBase64 = (value: string): string => value.replace(/^data:[^,]{0,200},/, '');

/**
 * What to tell the user about a refused upload. The function's own Hungarian text is shown only when it comes with
 * a `code` (the daily cap has one too): an answer without it can carry an internal error text.
 */
async function uploadErrorText(error: unknown): Promise<string> {
  const context = (error as { context?: { status?: number; json?: () => Promise<{ error?: unknown; code?: unknown } | null> } } | null)?.context;
  let body: { error?: unknown; code?: unknown } | null = null;
  try {
    body = (await context?.json?.()) ?? null;
  } catch { /* not JSON: the default texts below */ }
  const text = typeof body?.error === 'string' ? body.error.trim() : '';
  if (text && typeof body?.code === 'string') return text;
  return context?.status === 429 ? DAILY_CAP_ERROR : GENERIC_ERROR;
}

const acceptedMimeTypes = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

const inferMimeType = (fileName: string) => {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
};

export function DocumentUploadScreen({ navigation }: DocumentUploadScreenProps) {
  const { profile, loading: profileLoading, failed: profileFailed, refreshProfile, setProfile } = useProfile();
  // Beside the side menu of a wide window: no back arrow, and the title in line with the cards (round 12-10).
  const besideMenu = useLayoutMode() === 'wide';
  const [uploading, setUploading] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  // An error stays on the screen until the user closes it or tries again (a 3-second snackbar was easy to miss).
  const [errorText, setErrorText] = useState<string | null>(null);

  const showSnackbar = (message: string) => {
    setSnackbarMessage(message);
    setSnackbarVisible(true);
  };

  const handlePickAndUpload = async () => {
    if (!profile?.id) {
      setErrorText('A dokumentum feltöltéséhez először töltsd ki a cégprofilt.');
      return;
    }

    try {
      setStatusText('Dokumentum kiválasztása...');
      const result = await DocumentPicker.getDocumentAsync({
        type: acceptedMimeTypes,
        multiple: false,
        copyToCacheDirectory: true,
        base64: true,
      });

      if (result.canceled) {
        setStatusText('');
        return;
      }

      setErrorText(null);
      const asset = result.assets[0];
      const mimeType = asset.mimeType ?? inferMimeType(asset.name);

      if (!acceptedMimeTypes.includes(mimeType)) {
        setErrorText('Nem támogatott fájltípus. PDF, JPEG, PNG vagy WebP dokumentumot tölts fel.');
        setStatusText('');
        return;
      }

      if (typeof asset.size === 'number' && asset.size > MAX_DOCUMENT_BYTES) {
        setErrorText(DOCUMENT_TOO_LARGE_MESSAGE);
        setStatusText('');
        return;
      }

      setUploading(true);
      setSelectedFileName(asset.name);
      setStatusText('Dokumentum előkészítése...');

      const fileBase64 = asset.base64 ? bareBase64(asset.base64) : (await new File(asset.uri).base64());

      setStatusText('Olvassuk a beszámolódat…');
      const { data, error } = await supabase.functions.invoke<ProcessMasterDocumentResponse>(
        'process-master-document',
        {
          body: {
            business_profile_id: profile.id,
            file_base64: fileBase64,
            mime_type: mimeType,
            file_name: asset.name,
            // Only read it: the profile is written by the user's Save below, not by the function.
            review: true,
          },
        }
      );

      if (error) {
        logger.error('DocumentUploadScreen feltöltési hiba:', getErrorMessage(error));
        track('document_uploaded', { ok: false });
        setErrorText(await uploadErrorText(error));
        return;
      }
      if (!data || !data.success || data.error) {
        throw new Error(data?.error ?? 'A dokumentum feldolgozása sikertelen.');
      }

      track('document_uploaded', { ok: true });
      setJustSaved(false);
      setSaveError(null);
      setReview({
        id: data.document_id ?? asset.name,
        statement: data.extracted_data,
        company: data.document_company ?? null,
        warnings: data.warnings ?? [],
      });
    } catch (err: unknown) {
      logger.error('DocumentUploadScreen feltöltési hiba:', getErrorMessage(err));
      track('document_uploaded', { ok: false });
      setErrorText(GENERIC_ERROR);
    } finally {
      setUploading(false);
      setStatusText('');
    }
  };

  const saveFigures = async (updates: Partial<ReviewUpdates>) => {
    if (!profile) return;
    setSaving(true);
    setSaveError(null);
    try {
      // RLS: own profile only. The returned row proves the write: an update that matches no row is not an error.
      const { data, error } = await supabase.from('business_profiles').update(updates).eq('id', profile.id).select();
      if (error) throw error;
      if (!data?.length) throw new Error('No profile row was updated.');
      // What the screens show from here on is the stored row, not what we meant to store.
      setProfile(data[0] as BusinessProfile);
    } catch (err: unknown) {
      logger.error('DocumentUploadScreen mentési hiba:', getErrorMessage(err));
      setSaveError(SAVE_ERROR);
      return;
    } finally {
      setSaving(false);
    }
    track('profile_updated', profileFlags({ ...profile, ...updates }));
    setJustSaved(true);
    setSelectedFileName(null);
    setReview(null);
    showSnackbar('Elmentve a cégprofilodba.');
  };

  const handleEdit = () => {
    if (!profile) return;
    setSaveError(null);
    setJustSaved(false);
    setReview({ id: 'edit', mode: 'edit', statement: statementFromProfile(profile), company: null, warnings: [] });
  };

  const known = profile && hasFinancials(profile) ? statementFromProfile(profile) : null;
  const other = known && profile ? differingStatementRevenue(profile) : null;

  // A background refresh of a loaded profile (a renewed session) must not unmount a half-corrected review.
  if (profileLoading && !profile) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={tokens.accentInk} />
        <Text style={styles.loadingText}>Cégprofil betöltése...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.header, besideMenu && MENU_PAGE_HEADER]}>
        {besideMenu ? null : (
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          testID="document-upload-back-button"
          style={styles.iconTarget44}
          accessibilityLabel="Vissza a főoldalra"
        />
        )}
        <Text role="heading" aria-level={1} variant="titleLarge" style={styles.headerTitle}>
          {TAB_PAGE_HEADINGS.DocumentUpload}
        </Text>
      </View>

      {errorText ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="assertive" testID="document-upload-error">
          <Banner
            visible
            icon="alert-circle-outline"
            actions={[
              { label: 'Bezárom', onPress: () => setErrorText(null), contentStyle: styles.target44 },
              { label: 'Újra próbálom', onPress: handlePickAndUpload, disabled: uploading, contentStyle: styles.target44 },
            ]}
          >
            {errorText}
          </Banner>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {review && profile ? (
          <StatementReview
            key={review.id}
            mode={review.mode}
            statement={review.statement}
            documentCompany={review.company}
            warnings={review.warnings}
            profile={profile}
            saving={saving}
            saveError={saveError}
            onSave={saveFigures}
            onCancel={() => {
              setReview(null);
              setSaveError(null);
            }}
          />
        ) : (
          <>
            {known ? (
              <Card style={styles.card} mode="elevated" testID="company-figures">
                <Card.Title title="Amit a cégedről tudunk" />
                <Card.Content>
                  <ResultRow label="Nettó árbevétel" value={figure(known.net_revenue, 'Ft')} />
                  {other ? (
                    <View style={styles.otherRevenue} testID="statement-revenue-differs">
                      <Text variant="bodySmall" style={styles.otherRevenueText}>{`${other.from} ${figure(other.value, 'Ft')}-ot olvastunk ki.`}</Text>
                      <Button
                        mode="text"
                        onPress={() => saveFigures({ yearly_revenue: other.value, net_revenue: null })}
                        disabled={saving || uploading}
                        contentStyle={styles.target44}
                        accessibilityLabel={`Átveszem az árbevételt: ${figure(other.value, 'Ft')}`}
                        testID="take-statement-revenue"
                      >
                        Átveszem
                      </Button>
                    </View>
                  ) : null}
                  {other && saveError ? (
                    <View accessibilityRole="alert" accessibilityLiveRegion="assertive" testID="take-statement-revenue-error">
                      <HelperText type="error" visible>{saveError}</HelperText>
                    </View>
                  ) : null}
                  {typeof known.operating_result === 'number' ? <ResultRow label="Üzemi eredmény" value={figure(known.operating_result, 'Ft')} /> : null}
                  <ResultRow label="EBITDA" value={figure(known.ebitda, 'Ft')} />
                  {/* P5 (2026-12-29): the one abbreviation of this page, said in plain words where it stands. */}
                  <Text variant="bodySmall" style={styles.resultNote} testID="company-figures-ebitda-note">{`EBITDA: ${EBITDA_MEANING}.`}</Text>
                  <ResultRow label="Saját tőke" value={figure(known.equity, 'Ft')} />
                  <ResultRow label="Létszám" value={figure(known.employee_count, 'fő')} />
                  {known.document_year !== null ? <ResultRow label="Melyik évről szól" value={String(known.document_year)} /> : null}
                  {justSaved ? (
                    <Button
                      mode="contained"
                      icon="magnify"
                      onPress={() => navigation.popTo('Home', { search: true })}
                      style={styles.searchButton}
                      contentStyle={styles.target44}
                      testID="search-with-new-figures"
                    >
                      Keresés az új adatokkal
                    </Button>
                  ) : null}
                  <Button mode="text" icon="pencil" onPress={handleEdit} disabled={uploading || saving} style={styles.editButton} contentStyle={styles.target44} testID="edit-figures">
                    Javítom az adatokat
                  </Button>
                </Card.Content>
              </Card>
            ) : null}
            <Card style={styles.card} mode="elevated">
              <Card.Title
                title={known ? 'Frissítés új beszámolóval' : 'Pénzügyi beszámoló feltöltése'}
                subtitle="Tölts fel mérleget, főkönyvet vagy éves beszámolót."
                subtitleNumberOfLines={2}
                // Card [J]: a 2-line subtitle no longer fits Card.Title's fixed 72 px row without padding.
                style={styles.cardTitle}
              />
              <Card.Content>
                <Text variant="bodyMedium" style={styles.description}>
                  Kiolvassuk belőle a fő pénzügyi adatokat. Te nézed át őket, és csak a Mentés után kerülnek a cégprofilodba.
                </Text>
                {selectedFileName && (
                  <Text variant="bodySmall" style={styles.fileName}>
                    Kiválasztott fájl: {selectedFileName}
                  </Text>
                )}
                {uploading && (
                  <View style={styles.progressContainer}>
                    <ActivityIndicator size="small" color={tokens.accentInk} />
                    <Text variant="bodyMedium" style={styles.statusText}>
                      {statusText}
                    </Text>
                  </View>
                )}
                {/* A failed read of the company does not say that the account has none (#451, #454): the read is offered again. */}
                {!profile && profileFailed ? (
                  <Button
                    mode="contained"
                    onPress={() => { void refreshProfile(); }}
                    style={styles.primaryButton}
                    contentStyle={styles.target44}
                    testID="document-upload-profile-retry"
                  >
                    {LOAD_RETRY_LABEL}
                  </Button>
                ) : (
                  <Button
                    mode={known ? 'outlined' : 'contained'}
                    icon="file-upload"
                    onPress={handlePickAndUpload}
                    loading={uploading}
                    disabled={uploading || !profile}
                    style={known ? undefined : styles.primaryButton}
                    contentStyle={styles.target44}
                    accessibilityLabel="Pénzügyi dokumentum kiválasztása és feltöltése"
                  >
                    {known ? 'Frissítem új beszámolóval' : 'Dokumentum kiválasztása'}
                  </Button>
                )}
                {!profile && !profileFailed && (
                  <Text variant="bodySmall" style={styles.missingProfileText}>
                    A feltöltéshez először cégprofil szükséges.
                  </Text>
                )}
              </Card.Content>
            </Card>
          </>
        )}

      </ScrollView>

      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => setSnackbarVisible(false)}
        duration={3000}
      >
        {snackbarMessage}
      </Snackbar>
    </View>
  );
}

const figure = (value: number | null, unit: string): string => (value === null ? 'nincs megadva' : `${formatWhole(value)} ${unit}`);

function ResultRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.resultRow}>
      <Text variant="bodyMedium" style={styles.resultLabel}>
        {label}
      </Text>
      <Text variant="bodyMedium" style={styles.resultValue}>
        {value}
      </Text>
    </View>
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
  cardTitle: {
    paddingVertical: 8,
  },
  // Wraps on a narrow phone: the button then stands under the sentence.
  otherRevenue: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  otherRevenueText: {
    flexShrink: 1,
    color: tokens.ink2,
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
  },
  centerContainer: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: tokens.bg,
  },
  loadingText: {
    marginTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    backgroundColor: tokens.surface,
    elevation: 2,
    marginBottom: 8,
  },
  headerTitle: {
    flex: 1,
    fontWeight: 'bold',
    color: tokens.heading,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  card: {
    marginBottom: 16,
  },
  searchButton: {
    marginTop: 12,
    backgroundColor: tokens.fill,
  },
  editButton: {
    marginTop: 8,
  },
  description: {
    color: tokens.ink2,
    marginBottom: 16,
  },
  fileName: {
    color: tokens.ink2,
    marginBottom: 12,
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  statusText: {
    marginLeft: 12,
    color: tokens.heading,
  },
  primaryButton: {
    backgroundColor: tokens.fill,
  },
  missingProfileText: {
    marginTop: 12,
    color: tokens.bad,
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  resultLabel: {
    color: tokens.ink2,
  },
  resultNote: {
    color: tokens.ink2,
    marginTop: -4,
    marginBottom: 4,
  },
  resultValue: {
    flex: 1,
    textAlign: 'right',
    fontWeight: '600',
    color: tokens.ink,
    marginLeft: 16,
  },
});
