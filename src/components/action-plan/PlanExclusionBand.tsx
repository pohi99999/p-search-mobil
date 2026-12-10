import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import { callTextSource } from '../../lib/eligibilityData';
import type { GrantEligibility } from '../../lib/matchExclusion';
import type { BusinessProfile } from '../../types/database';
import { MAX_ACTION_FONT_SCALE, questionOf } from '../detail/EligibilityPanel';
import { EligibilityQuestionForm } from '../detail/EligibilityQuestionForm';
import { unbreakableAmount } from '../detail/GrantHero';
import { tokens } from '../../config/tokens';

interface Props {
  /** The quick check of the plan's call; the band shows only when it surely rules the company out. */
  eligibility: GrantEligibility | null;
  profile: BusinessProfile;
  /** The profile as it is after an answer was saved. */
  onProfile: (p: BusinessProfile) => void;
  /** Opens the company form: the revenue and the equity are edited there. */
  onEditCompany: () => void;
}

/**
 * Round 12-10 (C3, Marveen 11394): a plan made before the check, or before the profile changed, does not know that its
 * call rules the company out. Said on top of the steps, with the same way to correct it as on the grant's details.
 */
export function PlanExclusionBand({ eligibility, profile, onProfile, onEditCompany }: Props) {
  // By condition: after an answer another reason can take its place, and its question is not open yet.
  const [open, setOpen] = useState<string | null>(null);
  const failed = eligibility?.verdict === 'excluded' ? eligibility.conditions.find((c) => c.answer === 'fails') : undefined;
  if (!eligibility || !failed) return null;
  const question = questionOf(failed);
  const opened = open === failed.condition;

  return (
    <View style={styles.band} testID="plan-exclusion">
      <View style={styles.head}>
        <Icon source="alert-circle-outline" size={22} color={tokens.warn} />
        <Text variant="bodyLarge" style={styles.text} testID="plan-exclusion-text">
          {unbreakableAmount(eligibility.text)}
        </Text>
      </View>
      <Text variant="bodySmall" style={styles.source} testID="plan-exclusion-source">
        {callTextSource(eligibility.call)}
      </Text>
      <View style={styles.correct}>
        <Text variant="bodyMedium" style={styles.ask}>
          Nem így van?
        </Text>
        <Button
          mode="text"
          compact
          onPress={() => (question ? setOpen(opened ? null : failed.condition) : onEditCompany())}
          contentStyle={styles.target}
          maxFontSizeMultiplier={MAX_ACTION_FONT_SCALE}
          textColor={tokens.accentInk}
          testID="plan-exclusion-fix"
        >
          {opened ? 'Mégse' : 'Pontosítsd a cégprofilt'}
        </Button>
      </View>
      {question && opened ? (
        <EligibilityQuestionForm
          question={question}
          profile={profile}
          onSaved={(p) => {
            setOpen(null);
            onProfile(p);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    backgroundColor: tokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.warn,
    padding: 16,
  },
  head: { flexDirection: 'row', gap: 10 },
  text: { flex: 1, color: tokens.ink },
  source: { color: tokens.ink3, marginTop: 4, marginLeft: 32 },
  correct: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, marginLeft: 32 },
  ask: { color: tokens.ink2 },
  target: { minHeight: 44 },
});
