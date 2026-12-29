import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, Text, TextInput } from 'react-native-paper';
import type { BusinessProfile } from '../types/database';
import { tokens } from '../config/tokens';
import { profileRevenue } from '../lib/profileCompleteness';
import { EBITDA_MEANING } from '../lib/glossary';
import {
  formatWhole,
  formFromStatement,
  hasOperatingRow,
  reviewUpdates,
  statementTitle,
  warningText,
  type ReviewErrors,
  type ReviewField,
  type ReviewUpdates,
  type Statement,
  type StatementWarning,
} from '../lib/statementReview';

/** The meaning as a sentence's start: "Üzemi eredmény + értékcsökkenés". */
const EBITDA_SAID = EBITDA_MEANING.charAt(0).toUpperCase() + EBITDA_MEANING.slice(1);

interface Props {
  /** 'edit': the figures are the profile's own (statementFromProfile), not a freshly read document's. */
  mode?: 'review' | 'edit';
  statement: Statement;
  documentCompany: string | null;
  warnings: StatementWarning[];
  profile: BusinessProfile;
  saving: boolean;
  saveError: string | null;
  onSave: (updates: ReviewUpdates) => void;
  onCancel: () => void;
}

// "Is this right?": the figures read from a statement, editable, next to what the profile holds now (B1). The same
// form edits the profile's own figures later (B2).
export function StatementReview({ mode = 'review', statement, documentCompany, warnings, profile, saving, saveError, onSave, onCancel }: Props) {
  const [form, setForm] = useState(() => formFromStatement(statement));
  const [errors, setErrors] = useState<ReviewErrors>({});
  const read = formFromStatement(statement);
  const editing = mode === 'edit';
  const operating = hasOperatingRow(statement, profile);

  const fields: { key: ReviewField; label: string; now: number | null | undefined; unit: string }[] = [
    { key: 'revenue', label: 'Nettó árbevétel (Ft)', now: profileRevenue(profile), unit: ' Ft' },
    ...(operating ? [{ key: 'operating' as const, label: 'Üzemi eredmény (Ft)', now: profile.operating_result, unit: ' Ft' }] : []),
    { key: 'ebitda', label: 'EBITDA (Ft)', now: profile.ebitda, unit: ' Ft' },
    { key: 'equity', label: 'Saját tőke (Ft)', now: profile.equity, unit: ' Ft' },
    { key: 'employees', label: 'Létszám (fő)', now: profile.employee_count, unit: ' fő' },
    { key: 'year', label: 'Melyik évről szól?', now: null, unit: '' },
  ];

  const save = () => {
    const result = reviewUpdates(form, statement, new Date(), { edited: editing ? profile : undefined, operating });
    if ('errors' in result) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSave(result.updates);
  };

  const notes = warnings.flatMap((code) => {
    const note = warningText(code, statement, documentCompany, profile);
    return note ? [{ code, ...note }] : [];
  });

  return (
    <Card style={styles.card} mode="elevated" testID="statement-review">
      <Card.Content>
        <Text role="heading" aria-level={2} variant="titleLarge" style={styles.title}>
          {editing ? 'Pénzügyi adatok javítása' : 'Ezeket olvastuk ki. Jó így?'}
        </Text>
        {editing ? null : (
          <Text variant="bodyMedium" style={styles.document} testID="statement-review-document">
            {statementTitle(statement, documentCompany)}
          </Text>
        )}
        <Text variant="bodyMedium" style={styles.lead}>
          {editing
            ? 'Forintban írd be az összegeket. Amit üresen hagysz, azt kivesszük a cégprofilodból.'
            : 'Ha valami nem stimmel, javítsd. Csak a Mentés után kerül a cégprofilodba.'}
        </Text>

        {notes.map((w) => (
          <View key={w.code} style={[styles.note, w.serious ? styles.noteSerious : null]} testID={`statement-warning-${w.code}`}>
            <Icon source={w.serious ? 'alert-outline' : 'information-outline'} size={20} color={w.serious ? tokens.warn : tokens.ink2} />
            <Text variant="bodyMedium" style={[styles.noteText, w.serious ? styles.noteTextSerious : null]}>
              {w.text}
            </Text>
          </View>
        ))}

        {fields.map((f) => {
          const hint = editing ? '' : [
            // P5 (2026-12-29): what the EBITDA is stands under its field always, not only when we computed it.
            f.key === 'ebitda'
              ? (statement.ebitda_computed && form.ebitda === read.ebitda ? `${EBITDA_SAID}, számolt érték.` : `${EBITDA_SAID}.`)
              : '',
            f.key !== 'year' && read[f.key] === '' ? 'Ebben az iratban nem találtuk. Ha üresen hagyod, nem változik.' : '',
            typeof f.now === 'number' ? `Most a profilodban: ${formatWhole(f.now)}${f.unit}` : '',
          ].filter(Boolean).join(' ');
          return (
            <View key={f.key} style={styles.field}>
              <TextInput
                label={f.label}
                accessibilityLabel={f.label}
                value={form[f.key]}
                onChangeText={(text) => {
                  setForm((prev) => ({ ...prev, [f.key]: text }));
                  setErrors((prev) => ({ ...prev, [f.key]: undefined, form: undefined }));
                }}
                mode="outlined"
                keyboardType="numeric"
                style={styles.input}
                error={!!errors[f.key]}
                disabled={saving}
                testID={`statement-field-${f.key}`}
              />
              {errors[f.key] ? (
                <HelperText type="error" visible testID={`statement-error-${f.key}`}>{errors[f.key]}</HelperText>
              ) : null}
              {hint ? (
                <Text variant="bodySmall" style={styles.hint} testID={`statement-hint-${f.key}`}>{hint}</Text>
              ) : null}
            </View>
          );
        })}

        {errors.form || saveError ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
            <HelperText type="error" visible testID="statement-save-error">{errors.form ?? saveError}</HelperText>
          </View>
        ) : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving} style={styles.save} contentStyle={styles.target44} testID="statement-save">
          {warnings.includes('other_company') ? 'Mégis mentem' : 'Mentés'}
        </Button>
        <Button mode="text" onPress={onCancel} disabled={saving} contentStyle={styles.target44} testID="statement-cancel">
          {editing ? 'Mégsem' : 'Nem mentem'}
        </Button>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 16 },
  title: { color: tokens.heading, fontWeight: 'bold' },
  document: { color: tokens.ink, marginTop: 4 },
  lead: { color: tokens.ink2, marginTop: 4, marginBottom: 12 },
  note: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    marginBottom: 8,
    borderRadius: 10,
    backgroundColor: tokens.surface2,
  },
  noteSerious: { backgroundColor: tokens.warnSoft },
  noteText: { flex: 1, color: tokens.ink2 },
  noteTextSerious: { color: tokens.ink },
  field: { marginTop: 10 },
  input: { backgroundColor: tokens.surface },
  hint: { color: tokens.ink2, marginTop: 4, marginLeft: 12 },
  save: { marginTop: 16, backgroundColor: tokens.fill },
  target44: { minHeight: 44 },
});
