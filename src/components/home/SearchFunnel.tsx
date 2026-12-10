import React from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import type { Funnel, FunnelStep } from '../../lib/searchFunnel';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { AppearIn } from '../AppearIn';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

/** The steps share the width, so a large system font may grow them this much; the note below grows freely. */
export const MAX_STEP_FONT_SCALE = 1.15;

/** Read at render: the platform is a constant in the app, and the tests set it. */
const webOnly = <T,>(value: T): T | undefined => (Platform.OS === 'web' ? value : undefined);

/**
 * The top of the match list (round 12-10, A4): the search as a narrowing funnel, in large saffron Fraunces on night
 * blue. While the search runs only the open count is a number; the others come with the server's answer.
 */
export function SearchFunnel({ funnel }: { funnel: Funnel }) {
  const { state, steps, note, spoken } = funnel;
  const open = steps.find((s) => s.key === 'open');
  const label = [open ? `${open.value} ${open.label}.` : null, spoken].filter(Boolean).join(' ');
  return (
    <View
      style={styles.box}
      accessible
      accessibilityLabel={label}
      // `accessible` makes it one sentence on a phone. A browser needs a role for the label, and the numbers hidden, or
      // it reads them one by one as well (Ellenőr 11462; measured in Chrome's accessibility tree).
      role={webOnly('img')}
      testID="home-funnel"
    >
      <View style={styles.shape} aria-hidden importantForAccessibility="no-hide-descendants" testID="home-funnel-shape">
        <View style={[styles.edge, styles.edgeTop]} />
        <View style={[styles.edge, styles.edgeBottom]} />
      </View>
      <View style={styles.steps} aria-hidden={webOnly(true)}>
        {steps.map((step, i) => (
          <React.Fragment key={step.key}>
            {i > 0 ? (
              <Text style={styles.arrow} maxFontSizeMultiplier={MAX_STEP_FONT_SCALE} aria-hidden>
                ›
              </Text>
            ) : null}
            <View style={styles.step} testID={`home-funnel-${step.key}`}>
              {/* The numbers that came with the answer rise in one after the other; the open count was there before. */}
              {state === 'done' && step.key !== 'open' ? (
                <AppearIn index={i}>
                  <Step step={step} />
                </AppearIn>
              ) : (
                <Step step={step} />
              )}
            </View>
          </React.Fragment>
        ))}
      </View>
      {note ? (
        <Text variant="bodyMedium" style={styles.note} aria-hidden={webOnly(true)} testID="home-funnel-note">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

function Step({ step }: { step: FunnelStep }) {
  const unknown = step.value === 'unknown';
  return (
    <>
      {step.value === 'running' ? (
        <Running />
      ) : (
        <Text style={[styles.number, unknown && styles.dim]} maxFontSizeMultiplier={MAX_STEP_FONT_SCALE}>
          {unknown ? '?' : step.value}
        </Text>
      )}
      <Text style={[styles.label, unknown && styles.dim]} maxFontSizeMultiplier={MAX_STEP_FONT_SCALE}>
        {step.label}
      </Text>
    </>
  );
}

/** Turning while the search runs; a still icon when the system asks for less motion. */
function Running() {
  const reduceMotion = useReduceMotion();
  return (
    <View style={styles.running} testID="home-funnel-running">
      {reduceMotion ? <Icon source="progress-clock" size={28} color={tokens.accent} /> : <ActivityIndicator size={28} color={tokens.accent} />}
    </View>
  );
}

const NUMBER_LINE = 46;
const SHAPE_TOP = 6;
const SHAPE_HEIGHT = 72;

const styles = StyleSheet.create({
  box: {
    marginHorizontal: 16,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 10,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: tokens.hero,
  },
  // The funnel's body: a lighter band whose upper and lower edges are cut by two slightly turned strips in the box's
  // own colour, so it narrows to the right. Plain views: the app has no SVG package and needs no new one for this.
  shape: { position: 'absolute', left: 0, right: 0, top: SHAPE_TOP, height: SHAPE_HEIGHT, overflow: 'hidden', backgroundColor: tokens.heroShape },
  edge: { position: 'absolute', left: '-10%', width: '120%', height: 40, backgroundColor: tokens.hero },
  edgeTop: { top: -32, transform: [{ rotate: '3deg' }] },
  edgeBottom: { bottom: -32, transform: [{ rotate: '-3deg' }] },
  steps: { flexDirection: 'row', alignItems: 'flex-start' },
  step: { flex: 1, minWidth: 0, alignItems: 'center' },
  number: { fontFamily: FONT.title, fontWeight: 'normal', fontSize: 38, lineHeight: NUMBER_LINE, textAlign: 'center', color: tokens.accent },
  label: { fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 13, lineHeight: 17, textAlign: 'center', color: tokens.onHero },
  dim: { color: tokens.onHero2 },
  running: { height: NUMBER_LINE, justifyContent: 'center', alignItems: 'center' },
  arrow: { width: 14, fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 20, lineHeight: NUMBER_LINE, textAlign: 'center', color: tokens.onHero2 },
  note: { marginTop: 6, color: tokens.onHero },
});
