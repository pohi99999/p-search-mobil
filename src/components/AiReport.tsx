import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button, RadioButton, Surface, Text, TextInput } from 'react-native-paper';
import { MAX_REPORT_NOTE, reportedText, sendAiReport, type AiReportReason, type AiReportSubject } from '../services/aiReports';
import { logger } from '../utils/logger';
import { tokens } from '../config/tokens';

// Google Play asks an app that writes with AI for a report button that does not lead out of the app (Marveen 13740).
const WORDS: Record<AiReportSubject['surface'], { about: string; button?: string; title: string; sent: string }> = {
  copilot: {
    about: 'a válaszban',
    title: 'Hibás vagy kifogásolható válasz',
    sent: 'A beszélgetés többi részét nem küldjük el.',
  },
  action_plan: {
    about: 'az akciótervben',
    button: 'Hiba a tervben',
    title: 'Hibás vagy kifogásolható akcióterv',
    sent: 'A jelentéssel az akcióterv azonosítóját küldjük el, az akcióterv szövegét nem.',
  },
  document: {
    about: 'a dokumentumban',
    button: 'Hiba a dokumentumban',
    title: 'Hibás vagy kifogásolható dokumentum',
    sent: 'A jelentéssel az akcióterv azonosítóját küldjük el, a dokumentum szövegét nem.',
  },
  recommendation: {
    about: 'az indoklásban',
    title: 'Hibás vagy kifogásolható indoklás',
    sent: 'A jelentéssel a találat azonosítóját küldjük el, az indoklás szövegét nem.',
  },
};

/**
 * "Indoklás jelentése" also means "what the reasoning means", so the button says what the user does. The plan and its
 * document have their buttons side by side, and two of these did not say which is about what (round 12-31): those two
 * name it on the button (`button` above).
 */
export const REPORT_LABEL = 'Hibát jelzek';

const REASONS: { value: AiReportReason; label: string }[] = [
  { value: 'wrong', label: 'Téves vagy félrevezető' },
  { value: 'harmful', label: 'Sértő vagy káros' },
  { value: 'off_topic', label: 'Nem ide tartozik' },
  { value: 'other', label: 'Más ok' },
];

/** The quiet report button under something the AI wrote, and its dialog. */
export function AiReport({ subject, style }: { subject: AiReportSubject; style?: StyleProp<ViewStyle> }) {
  const [open, setOpen] = useState(false);
  const words = WORDS[subject.surface];
  return (
    <>
      <Button
        mode="text"
        compact
        icon="flag-outline"
        textColor={tokens.ink2}
        onPress={() => setOpen(true)}
        style={style}
        contentStyle={styles.target44}
        labelStyle={styles.buttonLabel}
        // The spoken name starts with the words on the button, so voice control finds it by them.
        accessibilityLabel={words.button ? `${words.button}: jelzés küldése` : `${REPORT_LABEL} ${words.about}`}
        testID={`ai-report-${subject.surface}`}
      >
        {words.button ?? REPORT_LABEL}
      </Button>
      {/* Mounted only while open, so every report starts empty. */}
      {open ? <AiReportDialog subject={subject} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AiReportDialog({ subject, onClose }: { subject: AiReportSubject; onClose: () => void }) {
  const [reason, setReason] = useState<AiReportReason | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'edit' | 'sending' | 'failed' | 'sent'>('edit');
  const words = WORDS[subject.surface];
  const sending = state === 'sending';

  const send = async () => {
    if (!reason || sending) return;
    setState('sending');
    try {
      await sendAiReport(subject, reason, note);
      setState('sent');
    } catch (e: unknown) {
      logger.warn('AI report not sent:', e);
      setState('failed');
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Surface style={styles.box} elevation={4} testID="ai-report-dialog">
          <Text role="heading" aria-level={2} variant="titleMedium" style={styles.title}>{words.title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroll}>
            {state === 'sent' ? (
              <Text variant="bodyLarge" accessibilityLiveRegion="polite" testID="ai-report-thanks">
                Köszönjük, megkaptuk a jelentésedet.
              </Text>
            ) : (
              <>
                <RadioButton.Group value={reason ?? ''} onValueChange={(v) => setReason(v as AiReportReason)}>
                  {REASONS.map((r) => (
                    <RadioButton.Item
                      key={r.value}
                      value={r.value}
                      label={r.label}
                      position="leading"
                      mode="android"
                      color={tokens.heading}
                      disabled={sending}
                      labelStyle={styles.reasonLabel}
                      style={styles.reason}
                      testID={`ai-report-reason-${r.value}`}
                    />
                  ))}
                </RadioButton.Group>
                <TextInput
                  mode="outlined"
                  label="Megjegyzés (nem kötelező)"
                  value={note}
                  onChangeText={setNote}
                  maxLength={MAX_REPORT_NOTE}
                  multiline
                  disabled={sending}
                  style={styles.note}
                  testID="ai-report-note"
                />
                <Text variant="bodySmall" style={styles.noteHint}>Személyes adatot ne írj ide.</Text>
                {subject.surface === 'copilot' ? (
                  <>
                    <Text variant="bodyMedium" style={styles.sentLine}>Ezt a választ küldjük el a jelentéssel:</Text>
                    <ScrollView style={styles.quote} nestedScrollEnabled testID="ai-report-text">
                      <Text variant="bodyMedium" style={styles.quoteText}>{reportedText(subject.text)}</Text>
                    </ScrollView>
                  </>
                ) : null}
                <Text variant="bodyMedium" style={styles.sentLine}>{words.sent}</Text>
              </>
            )}
          </ScrollView>
          {/* Under the scrolled part: on a small phone the buttons and a failure must be in sight. */}
          {state === 'failed' ? (
            <Text variant="bodyMedium" style={styles.failed} accessibilityLiveRegion="polite" testID="ai-report-failed">
              Nem sikerült elküldeni. Kérlek, próbáld újra.
            </Text>
          ) : null}
          <View style={styles.actions}>
            {state === 'sent' ? (
              <Button mode="contained" onPress={onClose} contentStyle={styles.target44} testID="ai-report-done">Rendben</Button>
            ) : (
              <>
                <Button onPress={onClose} disabled={sending} contentStyle={styles.target44} testID="ai-report-cancel">Mégsem</Button>
                <Button
                  mode="contained"
                  onPress={send}
                  disabled={!reason || sending}
                  loading={sending}
                  contentStyle={styles.target44}
                  testID="ai-report-send"
                >
                  Jelentés küldése
                </Button>
              </>
            )}
          </View>
        </Surface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // 44 px: the smallest comfortable touch target (Ellenőr 10530).
  target44: { minHeight: 44 },
  buttonLabel: { fontSize: 13, marginVertical: 0 },
  // The same frame as ProfileCompletionDialog.
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 },
  box: { width: '100%', maxWidth: 560, alignSelf: 'center', borderRadius: 12, padding: 16, maxHeight: '90%', backgroundColor: tokens.surface },
  title: { fontWeight: 'bold', marginBottom: 8 },
  reason: { minHeight: 44, paddingVertical: 2, paddingHorizontal: 0 },
  reasonLabel: { textAlign: 'left', color: tokens.ink },
  note: { marginTop: 8, maxHeight: 120 },
  noteHint: { color: tokens.ink2, marginTop: 4, marginBottom: 12 },
  sentLine: { color: tokens.ink2, marginBottom: 8 },
  quote: { maxHeight: 120, borderRadius: 8, padding: 10, marginBottom: 8, backgroundColor: tokens.surface2 },
  quoteText: { color: tokens.ink },
  scroll: { flexGrow: 0, flexShrink: 1 },
  failed: { color: tokens.bad, marginTop: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8, flexWrap: 'wrap' },
});
