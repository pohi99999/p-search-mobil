import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LogoMark } from '../brand/LogoMark';
import { scorePillColors } from '../MatchPills';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

/**
 * Round 12-10, the new sign-in screen (Péter 20774): what the app does, before the form. The words are the approved
 * picture's. Each says only what the app does today: it finds, follows and prepares; it submits nothing.
 */
export const AUTH_HEADLINE = 'Pályázatok és hitelek a\u00a0vállalkozásodhoz illesztve';
export const AUTH_SUBLINE = 'Megtalálod, követed és felkészülsz a beadásra.';
export const AUTH_SAMPLE_LABEL = 'Így néznek ki a találataid (minta)';
/**
 * On the web only, beside the form or under it: the trial without a card is the web's, the phone app sells through the
 * store and must not say this.
 */
export const AUTH_PRO_TITLE = 'Pro, ha komolyra fordul.';
export const AUTH_PRO_TEXT = 'Akcióterv és dokumentumvázlat a beadáshoz, 14\u00a0napig ingyen, kártya nélkül.';

/** `onPage`: under the form on the light page, instead of on the blue panel. */
export function AuthProLine({ onPage = false }: { onPage?: boolean }) {
  return (
    <View style={[styles.pro, onPage && styles.proOnPage]} testID="auth-pro-line">
      <MaterialCommunityIcons name="file-document-edit-outline" size={22} color={onPage ? tokens.accentInk : tokens.accent} />
      <Text style={[styles.proText, onPage && styles.proTextOnPage]}>
        <Text style={[styles.proTitle, onPage && styles.proTitleOnPage]}>{AUTH_PRO_TITLE}</Text>
        {` ${AUTH_PRO_TEXT}`}
      </Text>
    </View>
  );
}

type Sample = { title: string; days: number; score: number; dot: string; dayColor: string };

/**
 * Sample matches in the list card's look, said to be samples, with no real programme, amount or date: a title like a
 * real one would be a claim about a grant that may not exist. The phone shows the middle one alone.
 */
export const AUTH_SAMPLES: Sample[] = [
  { title: 'Energetikai felújítás támogatása', days: 12, score: 74, dot: tokens.warn, dayColor: tokens.warn },
  { title: 'Eszközbeszerzési támogatás', days: 45, score: 87, dot: tokens.accent, dayColor: tokens.ink },
  { title: 'Kedvezményes beruházási hitel', days: 110, score: 71, dot: tokens.ink3, dayColor: tokens.ink },
];

/** [text, background] pairs, each at least 4.5:1 (AuthHero test). */
export const AUTH_HERO_COLORS = {
  headline: [tokens.onHero, tokens.hero],
  quiet: [tokens.onHero2, tokens.hero],
  cardTitle: [tokens.ink, tokens.surface],
  cardQuiet: [tokens.ink2, tokens.surface],
  dayQuiet: [tokens.ink2, tokens.surface2],
  proOnPage: [tokens.ink2, tokens.bg],
  proTitleOnPage: [tokens.ink, tokens.bg],
} as const;

function SampleCard({ sample, timeline }: { sample: Sample; timeline: boolean }) {
  const score = scorePillColors(sample.score).fg;
  return (
    <View style={timeline && styles.onLine}>
      {timeline ? <View style={[styles.dot, { backgroundColor: sample.dot }]} /> : null}
      <View
        style={styles.card}
        accessible
        accessibilityLabel={`Minta találat: ${sample.title}, egyezés ${sample.score} százalék, beadás még ${sample.days} nap`}
        testID="auth-sample-card"
      >
        <View style={styles.dayBox}>
          <Text style={[styles.dayNumber, { color: sample.dayColor }]}>{String(sample.days)}</Text>
          <Text style={styles.daySmall}>nap</Text>
        </View>
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} testID="auth-sample-title">{sample.title}</Text>
          <View style={styles.scoreRow}>
            <Text style={[styles.score, { color: score }]}>{`${sample.score}%`}</Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${sample.score}%`, backgroundColor: score }]} />
            </View>
            <Text style={styles.scoreWord}>egyezés</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * The sample stands between the headline and the form, so it may stay only while the sign-up button is still on the
 * first screen. Measured at 360 px (12-10): down to the button's bottom edge 610 dp at the normal font, 689 at x1.18
 * and 742 at x1.3, between the system bars; that is 171 + 439 x the font scale. On a smaller screen it steps aside.
 */
export const showsSample = (room: number, fontScale: number) => room >= 175 + 440 * (fontScale || 1);

/** `insets`: the phone's system bars; the blue runs up behind the status bar, the content starts below it. */
export function AuthHero({ wide, insets }: { wide: boolean; insets: { top: number; bottom: number } }) {
  const { height, fontScale } = useWindowDimensions();
  // The height at opening: in a phone's browser the keyboard shrinks it later, and the form must not jump under the
  // finger that has just tapped a field. The insets are followed, a browser tells them after the first frame only.
  const [openHeight] = useState(height);
  const sampleFits = showsSample(openHeight - insets.top - insets.bottom, fontScale);
  const samples = wide ? AUTH_SAMPLES : sampleFits ? AUTH_SAMPLES.slice(1, 2) : [];
  return (
    <View style={[styles.hero, wide ? styles.heroWide : styles.heroCompact, { paddingTop: insets.top + (wide ? 40 : 14) }]} testID="auth-hero">
      <View style={[styles.content, wide && styles.contentWide]}>
        <View style={styles.brand}>
          <LogoMark background={tokens.bg} />
          <Text style={styles.name}>P-Search</Text>
        </View>
        <Text role="heading" aria-level={1} accessibilityRole="header" style={[styles.headline, wide && styles.headlineWide]} testID="auth-headline">
          {AUTH_HEADLINE}
        </Text>
        {wide ? <Text style={styles.subline}>{AUTH_SUBLINE}</Text> : null}
        {samples.length > 0 ? (
          <>
            <Text style={[styles.sampleLabel, wide && styles.sampleLabelWide]}>{AUTH_SAMPLE_LABEL}</Text>
            <View style={wide && styles.timeline}>
              {wide ? <View style={styles.line} /> : null}
              {samples.map((s) => <SampleCard key={s.title} sample={s} timeline={wide} />)}
            </View>
          </>
        ) : null}
        {wide ? <AuthProLine /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: tokens.hero },
  heroCompact: { paddingHorizontal: 16, paddingBottom: 18, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  heroWide: { flex: 1.15, paddingHorizontal: 56, paddingBottom: 36 },
  // On a tablet-wide browser the phone's column stays a column, in line with the form under it.
  content: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  contentWide: { flex: 1, maxWidth: 560, alignSelf: 'flex-start' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1, fontFamily: FONT.title, fontWeight: 'normal', fontSize: 22, lineHeight: 28, color: tokens.onHero },
  headline: { marginTop: 14, fontFamily: FONT.title, fontWeight: 'normal', fontSize: 23, lineHeight: 30, color: tokens.onHero },
  headlineWide: { marginTop: 44, fontSize: 38, lineHeight: 46 },
  subline: { marginTop: 12, fontSize: 18, lineHeight: 28, color: tokens.onHero2 },
  sampleLabel: { marginTop: 14, marginBottom: 6, fontSize: 13, lineHeight: 18, color: tokens.onHero2 },
  sampleLabelWide: { marginTop: 32, marginBottom: 12, fontSize: 14, lineHeight: 20 },
  timeline: { gap: 12 },
  onLine: { paddingLeft: 32, justifyContent: 'center' },
  line: { position: 'absolute', left: 5, top: 42, bottom: 42, width: 2, backgroundColor: tokens.onHero2, opacity: 0.35 },
  dot: { position: 'absolute', left: 0, width: 12, height: 12, borderRadius: 6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, paddingRight: 14, borderRadius: 16, backgroundColor: tokens.surface },
  // Spacing in dp, the text in sp, as on the list card: at a large font the box grows with its number.
  dayBox: { minWidth: 64, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 12, alignItems: 'center', backgroundColor: tokens.surface2 },
  dayNumber: { fontFamily: FONT.title, fontWeight: 'normal', fontSize: 26, lineHeight: 30 },
  daySmall: { fontSize: 13, lineHeight: 16, color: tokens.ink2 },
  cardBody: { flex: 1, gap: 4 },
  cardTitle: { fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 15, lineHeight: 21, color: tokens.ink },
  scoreRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  score: { fontFamily: FONT.bold, fontWeight: 'normal', fontSize: 14, lineHeight: 20 },
  scoreWord: { fontSize: 14, lineHeight: 20, color: tokens.ink2 },
  track: { width: 64, height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: tokens.lineStrong },
  fill: { height: 6, borderRadius: 3 },
  // Pushed to the bottom of the panel when there is room for it.
  pro: { flexDirection: 'row', gap: 12, marginTop: 'auto', paddingTop: 28 },
  proText: { flex: 1, fontSize: 15, lineHeight: 24, color: tokens.onHero2 },
  proTitle: { fontFamily: FONT.semibold, fontWeight: 'normal', fontSize: 15, lineHeight: 24, color: tokens.onHero },
  proOnPage: { marginTop: 4, paddingTop: 0 },
  proTextOnPage: { fontSize: 14, lineHeight: 20, color: tokens.ink2 },
  proTitleOnPage: { fontSize: 14, lineHeight: 20, color: tokens.ink },
});
