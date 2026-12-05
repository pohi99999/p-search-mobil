import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBilling } from '../context/BillingContext';
import { useProfile } from '../context/ProfileContext';
import { useActionPlan } from '../hooks/useActionPlan';
import { formatGrantAmount } from '../lib/grantAmount';
import { STALE_MATCH_STATUS } from '../lib/matchStatus';
import { formatDeadline } from '../lib/deadline';
import { MatchPills } from '../components/MatchPills';
import { logger } from '../utils/logger';
import { scoreBand, track } from '../services/events';
import { FollowButton } from '../components/FollowButton';
import { GrantKindBadge } from '../components/GrantKindBadge';
import { MatchFeedback } from '../components/MatchFeedback';
import type { GrantDetailScreenProps, RootStackNavigationProp } from '../types/navigation';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { notify } from '../lib/notify';
import { tokens } from '../config/tokens';

// Card [B] (review 2026-10-25): "Részletek" opened the action plan, so the grant itself (deadline, official
// link, eligibility) was never on screen. Free view. Texts: Stratéga.
// vc23 (Lumen L6): the view was 1680 px on a 390x844 phone (web, measured 11-21) with the Pro offer at its very end.
// Order now: the summary (deadline, amount, why it fits), the offer while the user is deciding, then the long part
// (eligibility, the description folded, the official link).

/** A description longer than this is folded to DESCRIPTION_FOLDED_LINES lines until "Teljes leírás" is pressed. */
export const DESCRIPTION_FOLD_CHARS = 280;
export const DESCRIPTION_FOLDED_LINES = 6;

/** Only web links are opened: source_url comes from scraped data, not from us. */
export function isOpenableUrl(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url.trim());
}

export function GrantDetailScreen({ route, navigation }: GrantDetailScreenProps) {
  return <GrantDetailView match={route.params.match} rank={route.params.rank} navigation={navigation} />;
}

export interface GrantDetailViewProps {
  match: MatchWithGrant;
  rank?: number;
  navigation: Pick<RootStackNavigationProp, 'navigate' | 'canGoBack' | 'goBack'>;
  /**
   * Feature 6 (12-05): the right pane of the home screen on a wide web window. No back button (the list is beside
   * it), the heading is a level-2 heading under the home screen's, and no bottom inset (no phone edge there).
   */
  embedded?: boolean;
  /** match_open is counted for an opening the user asked for; the pane's first, automatic selection is not one. */
  trackOpen?: boolean;
}

export function GrantDetailView({ match, rank, navigation, embedded = false, trackOpen = true }: GrantDetailViewProps) {
  const insets = useSafeAreaInsets();
  const grant = match.grants;
  const { isPro } = useBilling();
  const { profile } = useProfile();
  // Only a Pro user gets the plan button, so only then is it worth asking whether a plan exists.
  const { plans } = useActionPlan(isPro ? profile?.id : undefined);
  const hasPlan = plans.some((p) => p.match_id === match.id);

  const deadline = formatDeadline(grant?.deadline);
  const expired = deadline.tone === 'expired';
  const amount = formatGrantAmount(grant?.amount_min, grant?.amount_max);
  const stale = match.status === STALE_MATCH_STATUS;
  const rawUrl = grant?.source_url;
  const sourceUrl = isOpenableUrl(rawUrl) ? rawUrl.trim() : null;
  const description = grant?.description?.trim() || '';
  const foldable = description.length > DESCRIPTION_FOLD_CHARS;
  const [descriptionOpen, setDescriptionOpen] = useState(false);

  // [G2]: one match_open per opening of the view (rank 0 = opened from somewhere other than the home list).
  useEffect(() => {
    if (!trackOpen) return;
    track('match_open', { match_id: match.id, grant_id: match.grant_id, rank: rank ?? 0, score_band: scoreBand(match.match_score) });
  }, [match.id, match.grant_id, match.match_score, rank, trackOpen]);

  const openSource = () => {
    if (!sourceUrl) return;
    track('source_link_open', { grant_id: match.grant_id });
    Linking.openURL(sourceUrl).catch((err) => {
      logger.error('A hivatalos kiírás nem nyílt meg:', err);
      notify('Hiba', 'Nem sikerült megnyitni a kiírást. Próbáld újra később.');
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {embedded ? null : (
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          accessibilityLabel="Vissza"
          testID="grant-detail-back-button"
          // UX round 2026-12-03 (Lumen #5): Paper's 40 px icon button, now a 44 px target.
          style={styles.backButton}
        />
        )}
        <Text role="heading" aria-level={embedded ? 2 : 1} variant="titleLarge" style={[styles.headerTitle, embedded && styles.headerTitleEmbedded]}>
          Részletek
        </Text>
      </View>

      <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 32 + (embedded ? 0 : insets.bottom) }]} testID="grant-detail-scroll">
        <Card style={styles.card} mode="elevated">
          <Card.Content>
            <GrantKindBadge grantType={grant?.grant_type} variant="detail" style={styles.kind} />
            <Text role="heading" aria-level={2} variant="titleLarge" style={styles.title}>
              {grant?.title || 'Ismeretlen pályázat'}
            </Text>
            {/* Feature 4 (Péter 20014, 12-05): the list card's two labels on top, so the screens speak one language. A
                stale match says its old score in the sentence, as on the card. */}
            {stale ? (
              <Text variant="bodyMedium" style={styles.staleText}>
                {`Korábbi keresés találata (egyezés akkor: ${match.match_score}%)`}
              </Text>
            ) : null}
            <MatchPills
              score={match.match_score}
              stale={stale}
              deadline={deadline}
              idPrefix="grant-detail"
              scoreText={(score) => `Egyezés a cégeddel: ${score}%`}
              style={styles.pills}
            />
            {/* Feature 4: the official listing next to "Követem", not at the bottom: it is the source of trust, and the
                user checks it before deciding. Two buttons in one row; on a narrow phone they wrap under each other. */}
            {profile?.user_id || sourceUrl ? (
            <View style={styles.actions}>
              {/* Round 11-21 (#5): follow the grant; it goes on "Saját pályázataim" with its deadline. */}
              <FollowButton
                match={match}
                userId={profile?.user_id}
                isPro={isPro}
                onOpenPaywall={() => navigation.navigate('Paywall', { source: 'grant_detail' })}
              />
              {sourceUrl ? (
                <Button
                  mode="outlined"
                  icon="open-in-new"
                  onPress={openSource}
                  contentStyle={styles.target44}
                  accessibilityLabel="A hivatalos kiírás megnyitása a böngészőben"
                  testID="grant-detail-source"
                >
                  Hivatalos kiírás
                </Button>
              ) : null}
            </View>
            ) : null}

            <Field label="Összeg">
              <Text variant="bodyLarge" style={amount ? styles.value : styles.missing}>
                {amount ?? 'Az összeget a kiírás nem adja meg egyértelműen, nézd meg a hivatalos kiírásban.'}
              </Text>
            </Field>

            {grant?.provider ? (
              <Field label="Kiíró">
                <Text variant="bodyLarge" style={styles.value}>{grant.provider}</Text>
              </Field>
            ) : null}

            {match.match_reasoning ? (
              <Field label="Miért ajánljuk">
                <Text variant="bodyMedium" style={styles.body}>{match.match_reasoning}</Text>
              </Field>
            ) : null}

            {/* [G2]: the feedback answer under the reasoning, where the user has just read why it was recommended. */}
            <MatchFeedback
              matchId={match.id}
              grantId={match.grant_id}
              score={match.match_score}
              rank={rank ?? 0}
              initial={match.feedback ?? null}
              style={styles.feedback}
            />

          </Card.Content>
        </Card>

        <Card style={styles.card} mode="elevated" testID="grant-detail-offer">
          <Card.Content>
            {expired ? (
              <Text variant="bodyMedium" style={styles.body}>
                Ez a kiírás lezárult, beadni már nem lehet. A hasonló, nyitott lehetőségeket a kezdőlapon találod.
              </Text>
            ) : (
              <>
                <Text variant="titleMedium" style={styles.offerTitle}>Készülj fel a beadásra</Text>
                {isPro ? (
                  <Button
                    mode="contained"
                    onPress={() => navigation.navigate('ActionPlan', { matchId: match.id })}
                    style={styles.primaryButton}
                    contentStyle={styles.target44}
                    testID="grant-detail-plan"
                  >
                    {hasPlan ? 'Akcióterv megnyitása' : 'Akcióterv készítése'}
                  </Button>
                ) : (
                  <>
                    <OfferLine icon="clipboard-list-outline">Lépésenkénti akcióterv ehhez a kiíráshoz</OfferLine>
                    <OfferLine icon="file-document-edit-outline">Dokumentum-vázlat a cégprofilod alapján, PDF-ben</OfferLine>
                    <Button
                      mode="contained"
                      onPress={() =>
                        navigation.navigate('Paywall', {
                          source: 'grant_detail',
                          grantTitle: grant?.title ?? undefined,
                          deadline: grant?.deadline ?? null,
                        })
                      }
                      style={styles.primaryButton}
                      contentStyle={styles.target44}
                      testID="grant-detail-upgrade"
                    >
                      Pro-ra váltok
                    </Button>
                    <Text variant="bodySmall" style={styles.offerNote}>
                      Az árat és a feltételeket a következő képernyőn látod.
                    </Text>
                  </>
                )}
              </>
            )}
            <Button
              mode="text"
              icon="robot-outline"
              onPress={() => navigation.navigate('CopilotChat', { matchId: match.id })}
              style={styles.copilotButton}
              contentStyle={styles.target44}
              accessibilityLabel="Kérdezz a Copilottól erről a találatról"
              testID="grant-detail-copilot"
            >
              {/* The longer label was cut at 360 px; the full sentence stays in the accessibility label. */}
              Kérdezz a Copilottól
            </Button>
          </Card.Content>
        </Card>
        <Card style={styles.card} mode="elevated" testID="grant-detail-more">
          <Card.Content>
            <Field label="Kinek szól" first>
              <Text variant="bodyMedium" style={grant?.eligibility_criteria ? styles.body : styles.missing}>
                {grant?.eligibility_criteria || 'A jogosultsági feltételeket a hivatalos kiírás tartalmazza.'}
              </Text>
            </Field>

            {description ? (
              <Field label="Leírás">
                <Text
                  variant="bodyMedium"
                  style={styles.body}
                  numberOfLines={foldable && !descriptionOpen ? DESCRIPTION_FOLDED_LINES : undefined}
                  testID="grant-detail-description"
                >
                  {description}
                </Text>
                {foldable ? (
                  <Button
                    mode="text"
                    compact
                    icon={descriptionOpen ? 'chevron-up' : 'chevron-down'}
                    contentStyle={styles.foldContent}
                    style={styles.foldButton}
                    onPress={() => setDescriptionOpen(!descriptionOpen)}
                    accessibilityState={{ expanded: descriptionOpen }}
                    testID="grant-detail-description-toggle"
                  >
                    {descriptionOpen ? 'Kevesebb' : 'Teljes leírás'}
                  </Button>
                ) : null}
              </Field>
            ) : null}

            <Text variant="bodySmall" style={styles.disclaimer}>
              A P-Search összefoglalja a kiírás adatait, de a beadás előtt mindig a hivatalos kiírás a mérvadó.
            </Text>
          </Card.Content>
        </Card>
      </ScrollView>
    </View>
  );
}

// vc23 (Lumen L7): the app's own icons instead of the ✍️ / 📄 emoji, which stuck to the text and look different per phone.
function OfferLine({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <View style={styles.offerRow}>
      <Icon source={icon} size={20} color={tokens.heading} />
      <Text variant="bodyMedium" style={styles.offerRowText}>{children}</Text>
    </View>
  );
}

// first: the top field of a card has no top margin; the card already pads it (an empty 16 px strip above
// "Kinek szól" before, visual review 12-05).
function Field({ label, children, first }: { label: string; children: React.ReactNode; first?: boolean }) {
  return (
    <View style={first ? styles.fieldFirst : styles.field}>
      <Text variant="labelMedium" style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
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
  // Without the back button the title keeps the card's left edge.
  headerTitleEmbedded: {
    paddingLeft: 8,
  },
  scrollContent: {
    padding: 16,
  },
  card: {
    marginBottom: 16,
    backgroundColor: tokens.surface,
  },
  kind: {
    marginBottom: 8,
  },
  // Round 6 (Lumen P2-7): titleLarge (22/28) made a long title seven lines at 390 px, most of the first screen.
  // 18/24 keeps it the heading of the page and gives the deadline and the amount back their place.
  title: {
    fontWeight: 'bold',
    color: tokens.heading,
    marginBottom: 4,
    fontSize: 18,
    lineHeight: 24,
  },
  pills: {
    marginTop: 12,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  staleText: {
    color: tokens.ink3,
  },
  field: {
    marginTop: 16,
  },
  fieldFirst: {
    marginTop: 0,
  },
  foldButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    marginLeft: -8,
  },
  // UX round 2026-12-03 (Lumen #5): every button on the view a 44 px tall target (Paper's default is 40).
  target44: {
    minHeight: 44,
  },
  backButton: {
    width: 44,
    height: 44,
  },
  foldContent: {
    flexDirection: 'row-reverse',
    minHeight: 44,
  },
  feedback: {
    marginTop: 12,
  },
  label: {
    color: tokens.ink3,
    marginBottom: 2,
  },
  value: {
    color: tokens.ink,
  },
  body: {
    color: tokens.ink2,
    lineHeight: 20,
  },
  missing: {
    color: tokens.ink3,
    fontStyle: 'italic',
  },
  disclaimer: {
    color: tokens.ink3,
    marginTop: 12,
  },
  offerTitle: {
    fontWeight: 'bold',
    color: tokens.heading,
    marginBottom: 8,
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  offerRowText: {
    flex: 1,
    color: tokens.ink2,
  },
  primaryButton: {
    marginTop: 12,
    borderRadius: 8,
    backgroundColor: tokens.accentInk,
  },
  offerNote: {
    color: tokens.ink3,
    marginTop: 8,
    textAlign: 'center',
  },
  copilotButton: {
    marginTop: 8,
  },
});
