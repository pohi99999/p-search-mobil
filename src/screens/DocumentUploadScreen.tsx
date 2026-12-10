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
} from 'react-native-paper';
import { supabase } from '../lib/supabase';
import { useProfile } from '../context/ProfileContext';
import { logger } from '../utils/logger';
import { track } from '../services/events';
import { getErrorMessage } from '../utils/error';
import type { DocumentUploadScreenProps } from '../types/navigation';
import { tokens } from '../config/tokens';

// The process-master-document cap (supabase/functions/_shared/input-limits.ts MAX_DOCUMENT_BYTES):
// a bigger file is refused with 413 anyway, so say why before uploading it (SECURITY_AUDIT.md H1).
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_TOO_LARGE_MESSAGE = 'A dokumentum legfeljebb 10 MB lehet. Tölts fel kisebb fájlt (például tömörített PDF-et vagy kisebb felbontású fotót).';

type ExtractionConfidence = 'high' | 'medium' | 'low';

type ExtractedFinancialData = {
  net_revenue: number | null;
  ebitda: number | null;
  equity: number | null;
  employee_count: number | null;
  document_year: number | null;
  extraction_confidence: ExtractionConfidence | null;
  notes: string | null;
};

type ProcessMasterDocumentResponse = {
  success: boolean;
  document_id: string | null;
  message: string;
  extracted_data: ExtractedFinancialData;
  error?: string;
};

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

const formatCurrency = (value: number | null) =>
  value === null ? 'Nem talált' : `${value.toLocaleString('hu-HU')} Ft`;

const formatNumber = (value: number | null) =>
  value === null ? 'Nem talált' : value.toLocaleString('hu-HU');

const formatConfidence = (value: ExtractionConfidence | null) => {
  switch (value) {
    case 'high':
      return 'Magas';
    case 'medium':
      return 'Közepes';
    case 'low':
      return 'Alacsony';
    default:
      return 'Nem ismert';
  }
};

export function DocumentUploadScreen({ navigation }: DocumentUploadScreenProps) {
  const { profile, loading: profileLoading, refreshProfile } = useProfile();
  const [uploading, setUploading] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [extractedData, setExtractedData] = useState<ExtractedFinancialData | null>(null);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [lowConfidenceVisible, setLowConfidenceVisible] = useState(false);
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
      setLowConfidenceVisible(false);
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

      setStatusText('AI OCR feldolgozás folyamatban...');
      const { data, error } = await supabase.functions.invoke<ProcessMasterDocumentResponse>(
        'process-master-document',
        {
          body: {
            business_profile_id: profile.id,
            file_base64: fileBase64,
            mime_type: mimeType,
            file_name: asset.name,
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

      setExtractedData(data.extracted_data);
      setLowConfidenceVisible(data.extracted_data.extraction_confidence === 'low');
      track('document_uploaded', { ok: true });
      await refreshProfile();
      showSnackbar('Dokumentum sikeresen feldolgozva.');
    } catch (err: unknown) {
      logger.error('DocumentUploadScreen feltöltési hiba:', getErrorMessage(err));
      track('document_uploaded', { ok: false });
      setErrorText(GENERIC_ERROR);
    } finally {
      setUploading(false);
      setStatusText('');
    }
  };

  if (profileLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={tokens.accentInk} />
        <Text style={styles.loadingText}>Cégprofil betöltése...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          testID="document-upload-back-button"
          style={styles.iconTarget44}
          accessibilityLabel="Vissza a főoldalra"
        />
        <Text role="heading" aria-level={1} variant="titleLarge" style={styles.headerTitle}>
          Dokumentum feltöltése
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

      {/* Mounted only while shown: a hidden Paper Banner keeps its text and action in the accessibility tree. */}
      {lowConfidenceVisible ? (
        <Banner
          visible
          actions={[
            {
              label: 'Újra fotózom',
              onPress: () => setLowConfidenceVisible(false),
            },
          ]}
          icon="alert"
        >
          A dokumentum minősége nem megfelelő. Kérjük, tölts fel egy tisztább, olvashatóbb mérleget vagy főkönyvet!
        </Banner>
      ) : null}

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Card style={styles.card} mode="elevated">
          <Card.Title
            title="Pénzügyi beszámoló feltöltése"
            subtitle="Tölts fel mérleget, főkönyvet vagy éves beszámolót."
            subtitleNumberOfLines={2}
            // Card [J]: a 2-line subtitle no longer fits Card.Title's fixed 72 px row without padding.
            style={styles.cardTitle}
          />
          <Card.Content>
            <Text variant="bodyMedium" style={styles.description}>
              Az AI kiolvassa a fő pénzügyi mutatókat, és frissíti velük a cégprofilodat.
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
            <Button
              mode="contained"
              icon="file-upload"
              onPress={handlePickAndUpload}
              loading={uploading}
              disabled={uploading || !profile}
              style={styles.primaryButton}
              contentStyle={styles.target44}
              accessibilityLabel="Pénzügyi dokumentum kiválasztása és feltöltése"
            >
              Dokumentum kiválasztása
            </Button>
            {!profile && (
              <Text variant="bodySmall" style={styles.missingProfileText}>
                A feltöltéshez először cégprofil szükséges.
              </Text>
            )}
          </Card.Content>
        </Card>

        {extractedData && (
          <Card style={styles.card} mode="elevated">
            <Card.Title title="Kinyert pénzügyi adatok" />
            <Card.Content>
              <ResultRow label="Nettó árbevétel" value={formatCurrency(extractedData.net_revenue)} />
              <ResultRow label="EBITDA" value={formatCurrency(extractedData.ebitda)} />
              <ResultRow label="Saját tőke" value={formatCurrency(extractedData.equity)} />
              <ResultRow label="Létszám" value={formatNumber(extractedData.employee_count)} />
              <ResultRow label="Dokumentum éve" value={formatNumber(extractedData.document_year)} />
              <ResultRow
                label="Kinyerés megbízhatósága"
                value={formatConfidence(extractedData.extraction_confidence)}
              />
              {extractedData.notes && (
                <Text variant="bodySmall" style={styles.notes}>
                  Megjegyzés: {extractedData.notes}
                </Text>
              )}
            </Card.Content>
          </Card>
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
  resultValue: {
    flex: 1,
    textAlign: 'right',
    fontWeight: '600',
    color: tokens.ink,
    marginLeft: 16,
  },
  notes: {
    marginTop: 12,
    color: tokens.ink2,
  },
});
