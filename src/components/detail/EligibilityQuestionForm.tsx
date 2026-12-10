import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, Text, TextInput, TouchableRipple } from 'react-native-paper';
import { parseAnswer, saveEligibilityAnswers, type EligibilityAnswers, type EligibilityQuestion } from '../../lib/eligibilityData';
import type { BusinessProfile } from '../../types/database';
import { tokens } from '../../config/tokens';

export const SAVE_FAILED = 'Nem sikerült menteni, próbáld újra.';
const UNIT: Partial<Record<EligibilityQuestion['field'], string>> = { avg_headcount: 'fő', closed_years: 'év', operating_result: 'Ft' };

function invalidText(q: EligibilityQuestion): string {
  if (q.number?.decimals) return 'Számot írj, például 12 vagy 12,5.';
  return q.number?.negative ? 'Egész számot írj forintban, például 5 000 000 vagy -300 000.' : 'Egész számot írj, például 3.';
}

interface Props {
  question: EligibilityQuestion;
  profile: BusinessProfile;
  onSaved: (p: BusinessProfile) => void;
}

/** One question of the quick check under its condition: a number with a save button, or options where a tap is the answer. */
export function EligibilityQuestionForm({ question, profile, onSaved }: Props) {
  const stored = profile[question.field] ?? null;
  const [text, setText] = useState(() => (question.number && stored !== null ? String(stored).replace('.', ',') : ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (value: string | number | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const saved = await saveEligibilityAnswers(profile.id, { [question.field]: value } as EligibilityAnswers);
    setSaving(false);
    if (saved) onSaved(saved);
    else setError(SAVE_FAILED);
  };
  const saveNumber = () => {
    const n = parseAnswer(question, text);
    if (n === undefined || n === null) setError(invalidText(question));
    else void save(n);
  };

  return (
    <View style={styles.box} testID={`eligibility-question-${question.field}`}>
      <Text variant="bodyLarge" style={styles.question}>
        {question.question}
      </Text>
      <Text variant="bodyMedium" style={styles.hint}>
        {question.hint}
      </Text>
      {question.number ? (
        <TextInput
          mode="outlined"
          value={text}
          onChangeText={(t) => {
            setText(t);
            setError(null);
          }}
          onSubmitEditing={saveNumber}
          // The numeric pads have no minus sign, and an operating loss is a valid answer.
          keyboardType={question.number.negative ? 'numbers-and-punctuation' : question.number.decimals ? 'decimal-pad' : 'number-pad'}
          autoFocus
          error={!!error}
          right={<TextInput.Affix text={UNIT[question.field] ?? ''} />}
          accessibilityLabel={`${question.question} ${question.hint}`}
          style={styles.input}
          testID="eligibility-input"
        />
      ) : (
        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={question.question}>
          {question.options.map((o) => {
            const on = stored === o.value;
            return (
              <TouchableRipple
                key={o.value}
                onPress={() => void save(o.value)}
                borderless
                style={[styles.option, on && styles.optionOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, busy: saving }}
                aria-checked={on}
                testID={`eligibility-option-${o.value}`}
              >
                <Text variant="labelLarge" style={on ? styles.optionOnText : styles.optionText}>
                  {o.label}
                </Text>
              </TouchableRipple>
            );
          })}
        </View>
      )}
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <HelperText type="error" visible testID="eligibility-error">
            {error}
          </HelperText>
        </View>
      ) : null}
      <View style={styles.actions}>
        {question.number ? (
          <Button mode="contained" onPress={saveNumber} loading={saving} contentStyle={styles.target} accessibilityState={{ busy: saving }} testID="eligibility-save">
            Mentés
          </Button>
        ) : null}
        {stored !== null ? (
          <Button mode="text" onPress={() => void save(null)} contentStyle={styles.target} textColor={tokens.accentInk} accessibilityLabel="Nem tudom, a válaszom törlése" testID="eligibility-clear">
            Nem tudom
          </Button>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 4, padding: 12, borderRadius: 14, backgroundColor: tokens.surface2, gap: 8 },
  question: { color: tokens.ink },
  hint: { color: tokens.ink2 },
  input: { backgroundColor: tokens.surface },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Not Paper's Chip: that one cuts a long county or legal form at a large font, here the text wraps.
  option: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: tokens.lineStrong },
  optionOn: { backgroundColor: tokens.fill, borderColor: tokens.fill },
  optionText: { color: tokens.ink },
  optionOnText: { color: tokens.onFill },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  target: { minHeight: 44 },
});
