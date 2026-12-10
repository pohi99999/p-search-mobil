import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import type { ConditionResult, EligibilityAnswer, EligibilityCondition } from '../../lib/eligibility';
import { callTextSource, ELIGIBILITY_QUESTIONS, type EligibilityQuestion } from '../../lib/eligibilityData';
import type { GrantEligibility } from '../../lib/matchExclusion';
import type { BusinessProfile } from '../../types/database';
import { EligibilityQuestionForm } from './EligibilityQuestionForm';
import { unbreakableAmount } from './GrantHero';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

/** Said on every row, so the colour is never the only sign. 'no_condition' is not a met condition: no green, no tick. */
export const ANSWER_TEXT: Record<EligibilityAnswer, string> = {
  meets: 'megfelelsz',
  fails: 'nem felelsz meg',
  unknown: 'nem tudjuk',
  no_condition: 'A felhívás nem ír elő ilyet',
};
const ANSWER_LOOK: Record<EligibilityAnswer, { icon: string; color: string }> = {
  meets: { icon: 'check', color: tokens.good },
  fails: { icon: 'alert-circle-outline', color: tokens.warn },
  unknown: { icon: 'help-circle-outline', color: tokens.accentInk },
  no_condition: { icon: 'minus', color: tokens.ink3 },
};

/**
 * The panel's long buttons grow with the system font up to this: Paper keeps a button's text on one line, and at x2
 * "Pontosítsd a cégprofilt" ran off a 360 px screen (Ellenőr 11489). The texts around them grow without a limit.
 */
export const MAX_ACTION_FONT_SCALE = 1.3;
/** The row title's narrowest width at the normal font size; with less room its button goes under it. */
const ROW_TITLE_WIDTH = 110;

/** The question behind a condition; the revenue and the equity are in the company form, so they have none here. */
const QUESTION_FIELD: Partial<Record<EligibilityCondition, EligibilityQuestion['field']>> = {
  headcount: 'avg_headcount',
  closed_years: 'closed_years',
  location: 'project_county',
  size: 'company_size',
  legal_form: 'legal_form',
  operating_result: 'operating_result',
};
export const questionOf = (c: ConditionResult) => ELIGIBILITY_QUESTIONS.find((q) => q.field === QUESTION_FIELD[c.condition]);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  eligibility: GrantEligibility;
  profile: BusinessProfile;
  /** The profile as it is after an answer was saved. */
  onProfile: (p: BusinessProfile) => void;
  /** Opens the company form: the revenue is edited there. */
  onEditCompany: () => void;
  onOpenSource: (url: string) => void;
  headingLevel: 2 | 3;
}

/**
 * Round 12-10 (C3): the hard conditions of the call against the company's data, with their source. It never says that
 * the company may apply: the verdict is one of the three sentences of eligibility.ts, and "Ezt még nézd meg" names what
 * was not looked at. A missing or wrong value is asked for where it matters, and the answer counts at once.
 */
export function EligibilityPanel({ eligibility, profile, onProfile, onEditCompany, onOpenSource, headingLevel }: Props) {
  const { call, verdict, text, conditions, checks } = eligibility;
  // 'top': opened by "Pontosítsd a cégprofilt", so the question shows under that button, not below the screen.
  const [open, setOpen] = useState<{ condition: EligibilityCondition; at: 'top' | 'row' } | null>(null);
  const [quotes, setQuotes] = useState(false);
  const { fontScale } = useWindowDimensions();
  const look = verdict === 'excluded' ? ANSWER_LOOK.fails : verdict === 'unknown' ? ANSWER_LOOK.unknown : { icon: 'information-outline', color: tokens.ink2 };

  // On the web the pressed option goes away with the form, and the keyboard focus with it: the row's button takes it.
  const panelRef = useRef<View>(null);
  const [answered, setAnswered] = useState<EligibilityCondition | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !answered || document.activeElement !== document.body) return;
    const panel = panelRef.current as unknown as HTMLElement | null;
    panel?.querySelector<HTMLElement>(`[data-testid="eligibility-edit-${answered}"]`)?.focus({ preventScroll: true });
  }, [answered, open]);

  const toggle = (c: ConditionResult, at: 'top' | 'row') => {
    if (!questionOf(c)) onEditCompany();
    else setOpen(open?.condition === c.condition && open.at === at ? null : { condition: c.condition, at });
  };
  const formFor = (c: ConditionResult, at: 'top' | 'row') => {
    const question = questionOf(c);
    if (!question || open?.condition !== c.condition || open.at !== at) return null;
    return (
      <EligibilityQuestionForm
        question={question}
        profile={profile}
        onSaved={(p) => {
          setOpen(null);
          setAnswered(c.condition);
          onProfile(p);
        }}
      />
    );
  };
  const failed = conditions.find((c) => c.answer === 'fails');
  const asked = conditions.filter((c) => c.answer !== 'no_condition');
  const notAsked = conditions.filter((c) => c.answer === 'no_condition');

  return (
    <View ref={panelRef} style={styles.panel} testID="eligibility-panel">
      <Text role="heading" aria-level={headingLevel} style={styles.title}>
        Gyors ellenőrzés
      </Text>
      <View style={styles.verdict}>
        <Icon source={look.icon} size={22} color={look.color} />
        {/* Read out again when an answer changes it. */}
        <Text variant="bodyLarge" style={styles.verdictText} accessibilityLiveRegion="polite" testID="eligibility-verdict">
          {unbreakableAmount(text)}
        </Text>
      </View>
      <Text variant="bodySmall" style={styles.source} testID="eligibility-source">
        {callTextSource(call)}
      </Text>
      {failed ? (
        <View testID="eligibility-correct">
          <View style={styles.correct}>
            <Text variant="bodyMedium" style={styles.detail}>
              Nem így van?
            </Text>
            <Button
              mode="text"
              compact
              onPress={() => toggle(failed, 'top')}
              contentStyle={styles.target}
              maxFontSizeMultiplier={MAX_ACTION_FONT_SCALE}
              textColor={tokens.accentInk}
              // No aria-expanded for the web: Paper puts it on the button's wrapper. The name says the state there.
              accessibilityState={questionOf(failed) ? { expanded: open?.at === 'top' } : undefined}
              testID="eligibility-fix"
            >
              {open?.at === 'top' ? 'Mégse' : 'Pontosítsd a cégprofilt'}
            </Button>
          </View>
          {formFor(failed, 'top')}
        </View>
      ) : null}

      <View style={styles.rows}>
        {asked.map((c) => {
          const row = ANSWER_LOOK[c.answer];
          const opened = open?.condition === c.condition && open.at === 'row';
          const action = opened ? 'Mégse' : c.ownValue === null ? 'Megadom' : 'Módosítom';
          return (
            <View key={c.condition} style={styles.row} testID={`eligibility-row-${c.condition}`}>
              <View style={styles.rowHead}>
                <View style={styles.rowIcon}>
                  <Icon source={row.icon} size={20} color={row.color} />
                </View>
                <Text variant="bodyLarge" style={[styles.rowTitle, { flexBasis: ROW_TITLE_WIDTH * fontScale }]} testID={`eligibility-answer-${c.condition}`}>
                  {`${capital(c.label)}: ${ANSWER_TEXT[c.answer]}`}
                </Text>
                <Button
                  mode="text"
                  compact
                  onPress={() => toggle(c, 'row')}
                  style={styles.rowAction}
                  contentStyle={styles.target}
                  textColor={tokens.accentInk}
                  accessibilityLabel={`${action}: ${c.label}`}
                  accessibilityState={questionOf(c) ? { expanded: opened } : undefined}                  testID={`eligibility-edit-${c.condition}`}
                >
                  {action}
                </Button>
              </View>
              {/* Under the row's head, not beside its button: on a phone that left half the width for the text. */}
              <View style={styles.rowBody}>
                <Text variant="bodyMedium" style={styles.detail}>
                  {unbreakableAmount(`A kiírásban: ${c.requirement ?? ''}`)}
                </Text>
                {c.ownValue !== null ? (
                  <Text variant="bodyMedium" style={styles.detail}>
                    {unbreakableAmount(`A profilodban: ${c.ownValue}`)}
                  </Text>
                ) : null}
                {/* With a value given, what is still missing is not the row's own name any more. */}
                {c.missing && c.ownValue !== null ? (
                  <Text variant="bodyMedium" style={styles.detail} testID={`eligibility-missing-${c.condition}`}>
                    {`Hiányzik: ${c.missing}`}
                  </Text>
                ) : null}
              </View>
              {c.derivedNote ? (
                <Text variant="bodySmall" style={styles.note} testID={`eligibility-derived-${c.condition}`}>
                  {c.derivedNote}
                </Text>
              ) : null}
              {quotes ? <Quote of={c} /> : null}
              {formFor(c, 'row')}
            </View>
          );
        })}
        {notAsked.length > 0 ? (
          <View style={styles.row} testID="eligibility-no-condition">
            <View style={styles.rowHead}>
              <View style={styles.rowIcon}>
                <Icon source={ANSWER_LOOK.no_condition.icon} size={20} color={ANSWER_LOOK.no_condition.color} />
              </View>
              <Text variant="bodyMedium" style={styles.notAsked}>
                {`${ANSWER_TEXT.no_condition}: ${notAsked.map((c) => c.label).join(', ')}.`}
              </Text>
            </View>
            {quotes ? notAsked.map((c) => <Quote key={c.condition} of={c} named />) : null}
          </View>
        ) : null}
      </View>

      {checks.length > 0 ? (
        <View style={styles.checks} testID="eligibility-checks">
          <Text role="heading" aria-level={headingLevel + 1} variant="titleSmall" style={styles.checksTitle}>
            Ezt még nézd meg
          </Text>
          {checks.map((sentence) => (
            <View key={sentence} style={styles.check}>
              <Text variant="bodyMedium" style={styles.detail} aria-hidden>
                •
              </Text>
              <Text variant="bodyMedium" style={styles.checkText}>
                {sentence}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          mode="text"
          compact
          icon={quotes ? 'chevron-up' : 'chevron-down'}
          onPress={() => setQuotes(!quotes)}
          style={styles.left}
          contentStyle={styles.target}
          maxFontSizeMultiplier={MAX_ACTION_FONT_SCALE}
          textColor={tokens.accentInk}
          accessibilityState={{ expanded: quotes }}          testID="eligibility-quotes"
        >
          {quotes ? 'Idézetek elrejtése' : 'Idézetek a felhívásból'}
        </Button>
        <Button
          mode="text"
          compact
          icon="open-in-new"
          onPress={() => onOpenSource(call.document_url)}
          contentStyle={styles.target}
          maxFontSizeMultiplier={MAX_ACTION_FONT_SCALE}
          textColor={tokens.accentInk}
          accessibilityLabel="A felhívás szövegének megnyitása a böngészőben"
          testID="eligibility-document"
        >
          A felhívás szövege
        </Button>
      </View>
    </View>
  );
}

function Quote({ of: c, named = false }: { of: ConditionResult; named?: boolean }) {
  return (
    <Text variant="bodySmall" style={styles.quote} testID={`eligibility-quote-${c.condition}`}>
      {`${named ? `${capital(c.label)}: ` : ''}„${c.quote}” (${c.page}. oldal)`}
    </Text>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: tokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.line,
    padding: 16,
  },
  title: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 20,
    lineHeight: 26,
    color: tokens.heading,
    marginBottom: 8,
  },
  verdict: { flexDirection: 'row', gap: 10 },
  verdictText: { flex: 1, color: tokens.ink },
  source: { color: tokens.ink3, marginTop: 4, marginLeft: 32 },
  left: { alignSelf: 'flex-start', marginLeft: -8 },
  target: { minHeight: 44 },
  correct: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, marginLeft: 32 },
  rows: { marginTop: 8 },
  row: { borderTopWidth: 1, borderTopColor: tokens.line, paddingTop: 2, paddingBottom: 10 },
  // The icon and the first line of the title stand level with the 44 px button.
  // At a large font the button goes under the title, still on the right.
  rowHead: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 },
  rowIcon: { paddingTop: 12 },
  rowTitle: { flexGrow: 1, flexShrink: 1, color: tokens.ink, paddingVertical: 10 },
  rowAction: { marginLeft: 'auto' },
  rowBody: { gap: 2, marginLeft: 30 },
  notAsked: { flex: 1, color: tokens.ink2, paddingVertical: 11 },
  detail: { color: tokens.ink2 },
  note: { color: tokens.ink3, marginTop: 4, marginLeft: 30 },
  quote: { color: tokens.ink2, fontStyle: 'italic', marginTop: 4, marginLeft: 30 },
  checks: { borderTopWidth: 1, borderTopColor: tokens.line, paddingTop: 12, gap: 6 },
  checksTitle: { color: tokens.ink },
  check: { flexDirection: 'row', gap: 8 },
  checkText: { flex: 1, minWidth: 0, color: tokens.ink2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, marginTop: 8 },
});
