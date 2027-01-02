import React, { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Icon, IconButton, Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBilling } from '../context/BillingContext';
import { useProfile } from '../context/ProfileContext';
import { useActionPlan, type PlanListState } from '../hooks/useActionPlan';
import { audienceText } from '../lib/audience';
import { LOAD_RETRY_LABEL } from '../lib/loadRetry';
import { useMatch } from '../hooks/useMatch';
import { handDraft } from '../hooks/useCopilotChat';
import { AWAITS_SCORE, storedAsExcluded } from '../lib/awaitingScore';
import { loadCallTexts, useCallTexts, useCallTextsFailed } from '../lib/callTexts';
import { conditionsUnread, grantEligibility } from '../lib/matchExclusion';
import { reasonWithSource } from '../lib/matchExclusionReason';
import { formatGrantAmount, isProgrammeBudget } from '../lib/grantAmount';
import { abbreviationNote } from '../lib/glossary';
import { isListedOnly } from '../lib/listedGrant';
import { STALE_MATCH_STATUS } from '../lib/matchStatus';
import { grantDeadline, reopensLine } from '../lib/grantSchedule';
import { logger } from '../utils/logger';
import { scoreBand, track } from '../services/events';
import { AiReport } from '../components/AiReport';
import { FollowButton } from '../components/FollowButton';
import { StarterQuestions } from '../components/copilot/StarterQuestions';
import { EligibilityPanel } from '../components/detail/EligibilityPanel';
import { GrantHero } from '../components/detail/GrantHero';
import { MainActionButton } from '../components/detail/MainActionButton';
import { ShareGrantButton } from '../components/detail/ShareGrantButton';
import { MatchFeedback } from '../components/MatchFeedback';
import { RetryButton } from '../components/RetryButton';
import type { GrantDetailScreenProps, RootStackNavigationProp } from '../types/navigation';
import type { MatchWithGrant } from '../hooks/useHomeData';
import { notify } from '../lib/notify';
import { FONT } from '../config/fonts';
import { tokens } from '../config/tokens';
import { excludedBy } from '../lib/matchExclusion';
import { SEARCH_LABEL, SEARCH_NAME } from '../components/home/HomeTopBar';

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

/**
 * Owner, Telegram 23026 (2027-01-01): the button says what the user gets, and its second line that this is part of Pro
 * and that trying it is free ("Kipróbálom 14 napig ingyen" did not say what). The button starts no trial: it opens the
 * offer, and the trial is started there.
 */
export const TRY_PRO_LABEL = 'Tervet kérek a beadáshoz';
export const TRY_PRO_NOTE = 'A Pro része: 14 napig ingyen, kártya nélkül';
interface MainAction { label: string; note?: string; testID: string; onPress: () => void; waiting?: boolean }

export const GO_PRO_LABEL = 'Pro-ra váltok';
/** The main action's place while it is not known whether this grant has a plan, and after that read failed. */
export const PLAN_LIST_READING_LABEL = 'Betöltés…';
export const PLAN_LIST_RETRY_LABEL = LOAD_RETRY_LABEL;

/** Round 12-24 (D2): a call from the full list that is not among the user's matches. */
export const NOT_A_MATCH =
  'Ez a kiírás nincs a keresésed találatai között, ezért nincs hozzá AI-pontszám. Akcióterv és dokumentum-vázlat csak a találatokhoz készíthető.';

/** After "Követem": where the grant went. No e-mail is promised, whether one goes is the server's to say. */
export function followedLine(hasDeadline: boolean): string {
  return hasDeadline ? 'Felvettük a Követett lapra, ott látod, mennyi idő van a határidőig.' : 'Felvettük a Követett lapra.';
}

/** The line under the offer: what the main button leads to. The web sells nothing, so it names no price there. */
export function offerNoteText(trialAvailable: boolean, platform: string = Platform.OS): string {
  if (trialAvailable) return 'Kártya nélkül. A 14 nap végén magától az ingyenes csomag marad, nem kell lemondanod.';
  return platform === 'web'
    ? 'Előfizetni a mobilappban tudsz. Ugyanezzel a fiókkal a Pro a weben is bekapcsol.'
    : 'Az árat és a feltételeket a következő képernyőn látod.';
}

export function GrantDetailScreen({ route, navigation }: GrantDetailScreenProps) {
  const { match, rank } = route.params;
  if (typeof match === 'string') return <GrantDetailByAddress key={match} id={match} navigation={navigation} />;
  return <GrantDetailView match={match} rank={rank} navigation={navigation} />;
}

/** Web: the details opened from their address (a refresh, a bookmark), where only the match's id is known. */
function GrantDetailByAddress({ id, navigation }: { id: string; navigation: GrantDetailScreenProps['navigation'] }) {
  const { load, retry } = useMatch(id);
  // Not a new opening from the list, so it is not counted as one.
  if (load.state === 'ready') return <GrantDetailView match={load.match} navigation={navigation} trackOpen={false} />;
  if (load.state === 'loading') {
    return (
      <View style={styles.addressState}>
        <ActivityIndicator size="large" color={tokens.accentInk} accessibilityLabel="A pályázat betöltése" />
      </View>
    );
  }
  const failed = load.state === 'error';
  return (
    <View style={styles.addressState}>
      <Text role="heading" aria-level={1} variant="titleMedium" style={styles.addressText}>
        {failed ? 'A pályázat most nem töltődött be.' : 'Ez a találat már nincs a listádon.'}
      </Text>
      {failed ? <Button mode="contained" onPress={retry} testID="grant-detail-retry">Újra</Button> : null}
      <Button mode={failed ? 'text' : 'contained'} onPress={() => navigation.popTo('Home')} testID="grant-detail-home">Vissza a találatokhoz</Button>
    </View>
  );
}

export interface GrantDetailViewProps {
  match: MatchWithGrant;
  rank?: number;
  navigation: Pick<RootStackNavigationProp, 'navigate' | 'canGoBack' | 'goBack' | 'popTo'>;
  /**
   * Feature 6 (12-05): the right pane of the home screen on a wide web window. No back button (the list is beside
   * it), the heading is a level-2 heading under the home screen's, and no bottom inset (no phone edge there).
   */
  embedded?: boolean;
  /** match_open is counted for an opening the user asked for; the pane's first, automatic selection is not one. */
  trackOpen?: boolean;
  /** An answer of the quick check was saved; it may move the grant on the list beside this view. */
  onAnswered?: () => void;
}

export function GrantDetailView({ match, rank, navigation, embedded = false, trackOpen = true, onAnswered }: GrantDetailViewProps) {
  const insets = useSafeAreaInsets();
  const grant = match.grants;
  const { isPro, trial, unknown: tierUnknown = false, reading: tierReading = false, reload: reloadTier } = useBilling();
  // False for a user who already had the trial: no free offer for them.
  const trialAvailable = trial?.available === true;
  const { profile, loading: profileLoading, failed: profileFailed, refreshProfile, setProfile } = useProfile();
  // P1 (Péter, 12-29): a plan that was made stays readable after the trial or the subscription ends, so every account is
  // asked whether one exists. The server gives a stored plan to its owner whatever the tier; making one is Pro there too.
  const { plans, listState, refetch } = useActionPlan(profile?.id);
  const hasPlan = plans.some((p) => p.match_id === match.id);
  // Without a company there is no plan to wait for; while the company itself is read, the list is not known either.
  // Nor is it known when the company's read failed (Marveen 15144): the profile is null then too, and an account with
  // a plan must not be offered Pro for it. The retry reads the company again; the list follows by itself.
  const planList: PlanListState = profile?.id ? listState : profileLoading ? 'reading' : profileFailed ? 'failed' : 'ready';
  // Without a stored match the server can make no plan and the Copilot does not know the call, for a Pro user either: so
  // nothing here leads to them, and Pro is not offered for what it would not give.
  const onlyListed = isListedOnly(match);

  const deadline = grantDeadline(grant);
  const expired = deadline.tone === 'expired';
  const amount = formatGrantAmount(grant?.amount_min, grant?.amount_max);
  const stale = match.status === STALE_MATCH_STATUS;
  // Round 12-10 (C3): checked here again, not taken from the list: an answer given on this view counts at once.
  const calls = useCallTexts();
  const eligibility = profile && grant ? grantEligibility(grant, calls, profile) : null;
  const wasExcluded = storedAsExcluded(match);
  const excluded = eligibility ? eligibility.verdict === 'excluded' : wasExcluded;
  const unscored = onlyListed || excluded || wasExcluded;
  const showCheck = !!eligibility && !expired;
  // Round 12-10 (Marveen 11533): a call we have not read says so in the check's place. Not where the last search did
  // check it and stored the reason, nor on a closed grant.
  const showUnread = !!profile && conditionsUnread(grant, calls) && !expired && !wasExcluded;
  // The rules could not be read at all: the check is missing, which is not the same as nothing to say.
  const showCheckFailed = useCallTextsFailed() && !!profile && !expired && !wasExcluded;
  // The panel says the reason itself; without it (an expired grant, rules that did not load) it stands alone.
  const reason = eligibility ? reasonWithSource(eligibility) : match.match_reasoning;
  const abbreviations = abbreviationNote(grant?.title, grant?.eligibility_criteria, grant?.description, match.match_reasoning);
  const unscoredText = !excluded ? AWAITS_SCORE : showCheck ? null : reason;
  const rawUrl = grant?.source_url;
  const sourceUrl = isOpenableUrl(rawUrl) ? rawUrl.trim() : null;
  const description = grant?.description?.trim() || '';
  const foldable = description.length > DESCRIPTION_FOLD_CHARS;
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [justFollowed, setJustFollowed] = useState(false);

  // [G2]: one match_open per opening of the view (rank 0 = opened from somewhere other than the home list).
  useEffect(() => {
    if (!trackOpen || onlyListed) return;
    track('match_open', { match_id: match.id, grant_id: match.grant_id, rank: rank ?? 0, score_band: scoreBand(match.match_score) });
  }, [match.id, match.grant_id, match.match_score, rank, trackOpen, onlyListed]);

  const openSource = (url: string) => {
    if (!isOpenableUrl(url)) return;
    track('source_link_open', { grant_id: match.grant_id });
    Linking.openURL(url).catch((err) => {
      logger.error('A hivatalos kiírás nem nyílt meg:', err);
      notify('Hiba', 'Nem sikerült megnyitni a kiírást. Próbáld újra később.');
    });
  };

  // "B) Idővonal" PR 3: the view's one main action stays in reach at the bottom (Pro: the plan, free: the upgrade);
  // an expired grant has none, only the Copilot. A surely excluded one offers neither a plan nor Pro (Marveen 11373),
  // but a plan already made stays in reach: for a free account too (P1), which opens it and can make no new one.
  // Ellenőr, 12-29: "no plan" is known only from a list that was read. Until then a free account is offered neither
  // the plan nor Pro, and after a failed read the list can be asked for again: a plan already made must not turn into
  // a Pro offer because a request was slow or failed. An excluded grant keeps its empty place while the list is read
  // (most of them have no plan), and gets the retry after a failure. A Pro account is led to the plan screen while the list
  // is read, and gets the retry too: its button said "készítése" for a plan that may be there (Marveen 15251).
  // (A closed grant has no main action and no offer whatever this says: both ask `expired` first.)
  // The same when it is not known whether the account is Pro (12-31): the retry stands there, or the wait, no offer.
  const planWait: 'reading' | 'failed' | null =
    hasPlan || planList === 'ready'
      ? tierUnknown && !hasPlan && !excluded && !onlyListed ? (tierReading ? 'reading' : 'failed') : null
      : excluded || isPro
        ? planList === 'failed' ? 'failed' : null
        : planList;
  const knownAction = (): MainAction | null =>
    excluded && !hasPlan
      ? null
      : isPro || hasPlan
        ? {
            label: hasPlan ? 'Akcióterv megnyitása' : 'Akcióterv készítése',
            testID: 'grant-detail-plan',
            onPress: () => navigation.navigate('ActionPlan', { matchId: match.id, deadline: grant?.deadline ?? null, create: !hasPlan }),
          }
        : {
            label: trialAvailable ? TRY_PRO_LABEL : GO_PRO_LABEL,
            note: trialAvailable ? TRY_PRO_NOTE : undefined,
            testID: 'grant-detail-upgrade',
            onPress: () =>
              navigation.navigate('Paywall', {
                source: 'grant_detail',
                grantTitle: grant?.title ?? undefined,
                deadline: grant?.deadline ?? null,
                matchId: match.id,
              }),
          };
  const mainAction: MainAction | null = expired
    ? null
    : planWait === 'failed'
      ? { label: PLAN_LIST_RETRY_LABEL, testID: 'grant-detail-plan-retry', onPress: () => { if (tierUnknown) void reloadTier(); void (profile?.id ? refetch() : refreshProfile()); } }
      : planWait === 'reading'
        ? { label: PLAN_LIST_READING_LABEL, testID: 'grant-detail-plan-reading', onPress: () => undefined, waiting: true }
        : knownAction();
  const openCopilot = () => navigation.navigate('CopilotChat', { matchId: match.id });
  /** The question goes into the chat's input, not out: a free day has five messages, the user sends it. */
  const askCopilot = (question: string) => {
    handDraft(match.id, question);
    openCopilot();
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {embedded ? null : (
        <IconButton
          icon="arrow-left"
          size={24}
          iconColor={tokens.ink}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          accessibilityLabel="Vissza"
          testID="grant-detail-back-button"
          // UX round 2026-12-03 (Lumen #5): Paper's 40 px icon button, now a 44 px target.
          style={styles.backButton}
        />
        )}
        <Text role="heading" aria-level={embedded ? 2 : 1} variant="titleMedium" style={[styles.headerTitle, embedded && styles.headerTitleEmbedded]}>
          Részletek
        </Text>
        {/* Here and not beside "Követem": on a narrow phone a third button there would open a new row (Lumen, 12-31). */}
        {grant?.title?.trim() ? <ShareGrantButton grant={grant} sourceUrl={sourceUrl} /> : null}
      </View>

      {/* Without the bottom bar nothing else keeps the last line above the phone's navigation buttons. */}
      <ScrollView
        contentContainerStyle={[styles.scrollContent, onlyListed && !embedded && { paddingBottom: 16 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
        testID="grant-detail-scroll"
      >
        <GrantHero
          title={grant?.title || 'Ismeretlen pályázat'}
          grantType={grant?.grant_type}
          provider={grant?.provider}
          deadline={deadline}
          reopens={reopensLine(grant)}
          amount={amount}
          amountIsBudget={isProgrammeBudget(grant?.amount_max)}
          score={match.match_score}
          stale={stale}
          unscored={unscored}
          excludedBy={showCheck && eligibility && excluded ? excludedBy(eligibility.conditions) : null}
          titleLevel={embedded ? 3 : 2}
        />

        {/* P5 (2026-12-29): the listing's abbreviations in plain words, once, right under the head where the title has them. */}
        {abbreviations ? (
          <Text variant="bodySmall" style={styles.abbreviations} testID="grant-detail-abbreviations">{abbreviations}</Text>
        ) : null}

        {/* Feature 4: the official listing next to "Követem": it is the source of trust, checked before deciding. Two
            buttons in one row; on a narrow phone or at a large font they wrap under each other. */}
        {profile?.user_id || sourceUrl ? (
          <View style={styles.actions}>
            {/* Round 11-21 (#5): follow the grant; it goes on "Követett pályázataim" with its deadline. */}
            <FollowButton
              match={match}
              userId={profile?.user_id}
              // not known: the server knows the limit
              isPro={isPro || tierUnknown}
              onOpenPaywall={() => navigation.navigate('Paywall', { source: 'grant_detail' })}
              onChange={setJustFollowed}
            />
            {sourceUrl ? (
              <Button
                mode="outlined"
                icon="open-in-new"
                onPress={() => openSource(sourceUrl)}
                contentStyle={styles.target44}
                accessibilityLabel="A hivatalos kiírás megnyitása a böngészőben"
                testID="grant-detail-source"
              >
                Hivatalos kiírás
              </Button>
            ) : null}
            {/* There before its text, or a screen reader would not say it. */}
            <View style={justFollowed ? styles.followed : null} accessibilityLiveRegion="polite" testID="grant-detail-followed">
              {justFollowed ? <Text variant="bodyMedium" style={styles.followedText}>{followedLine(deadline.tone !== 'unknown' && !expired)}</Text> : null}
            </View>
          </View>
        ) : null}

        {showCheck && eligibility && profile ? (
          <EligibilityPanel
            eligibility={eligibility}
            profile={profile}
            onProfile={(p) => {
              onAnswered?.();
              setProfile(p);
            }}
            onEditCompany={() => navigation.navigate('Onboarding', { edit: true })}
            onOpenSource={openSource}
            headingLevel={embedded ? 3 : 2}
          />
        ) : null}
        {showCheckFailed ? (
          <View style={styles.panel} testID="grant-detail-check-failed">
            <Text role="heading" aria-level={embedded ? 3 : 2} style={styles.panelTitle}>Gyors ellenőrzés</Text>
            <RetryButton onRetry={loadCallTexts} testID="grant-detail-check-retry" />
          </View>
        ) : null}
        {showUnread ? (
          <View style={styles.panel} testID="grant-detail-unread">
            <Text role="heading" aria-level={embedded ? 3 : 2} style={styles.panelTitle}>Gyors ellenőrzés</Text>
            <Text variant="bodyLarge" style={styles.body}>
              Ennél a kiírásnál a feltételeket még nem ellenőriztük. A beadás előtt nézd meg a hivatalos kiírást.
            </Text>
            {sourceUrl ? (
              <Button
                mode="text"
                compact
                icon="open-in-new"
                onPress={() => openSource(sourceUrl)}
                contentStyle={styles.target44}
                style={styles.unreadSource}
                textColor={tokens.accentInk}
                accessibilityLabel="Hivatalos kiírás megnyitása a böngészőben"
                testID="grant-detail-unread-source"
              >
                Hivatalos kiírás
              </Button>
            ) : null}
          </View>
        ) : null}

        {/* [G2]: the feedback answer under the reasoning, where the user has just read why it was recommended. Quiet
            here too (Marveen 10667): the chosen answer is a grey step, the main action is the only emphasis. */}
        {onlyListed ? (
          <View style={styles.panel} testID="grant-detail-listed">
            <Text variant="bodyLarge" style={styles.body}>{NOT_A_MATCH}</Text>
            {expired ? null : (
              <Button
                mode="outlined"
                icon="magnify"
                onPress={() => navigation.popTo('Home', { search: 'idle' })}
                style={styles.newSearch}
                contentStyle={styles.target44}
                accessibilityLabel={SEARCH_NAME}
                testID="grant-detail-new-search"
              >
                {SEARCH_LABEL}
              </Button>
            )}
          </View>
        ) : (
        <View style={styles.panel} testID="grant-detail-why">
          {/* Excluded: the AI's recommendation would contradict the reason above; not scored yet: there is none. */}
          {unscored ? (
            unscoredText ? (
              <Text variant="bodyLarge" style={styles.body} testID="grant-detail-unscored">{unscoredText}</Text>
            ) : null
          ) : match.match_reasoning ? (
            <>
              <Text role="heading" aria-level={embedded ? 3 : 2} style={styles.panelTitle}>Miért ajánljuk</Text>
              <Text variant="bodyLarge" style={styles.body}>{match.match_reasoning}</Text>
              <AiReport subject={{ surface: 'recommendation', matchId: match.id }} style={styles.report} />
            </>
          ) : null}
          <View style={styles.feedbackRow}>
            <Text variant="bodyMedium" style={styles.feedbackLabel}>Hasznos volt?</Text>
            <MatchFeedback
              matchId={match.id}
              grantId={match.grant_id}
              score={match.match_score}
              rank={rank ?? 0}
              initial={match.feedback ?? null}
              style={styles.feedback}
              quiet
            />
          </View>
          {expired || excluded ? null : (
            <View style={styles.ask}>
              <Text role="heading" aria-level={embedded ? 3 : 2} style={styles.panelTitle}>Kérdezd meg az AI-segítőt</Text>
              <StarterQuestions onPick={askCopilot} action="Megnyitás a Copilotban" testID="grant-detail-questions" />
            </View>
          )}
        </View>
        )}

        {/* P1: a free account with a plan of its own gets no offer here: the main action opens the plan, and the offer's
            note is about the upgrade button. */}
        {expired ? (
          <View style={styles.panel} testID="grant-detail-offer">
            <Text variant="bodyMedium" style={styles.body}>
              Ez a kiírás lezárult, beadni már nem lehet. A hasonló, nyitott lehetőségeket a kezdőlapon találod.
            </Text>
          </View>
        ) : isPro || excluded || onlyListed || hasPlan || planWait ? null : (
          <View style={styles.panel} testID="grant-detail-offer">
            <Text role="heading" aria-level={embedded ? 3 : 2} style={styles.panelTitle}>Készülj fel a beadásra</Text>
            <OfferLine icon="clipboard-list-outline">Lépésenkénti akcióterv ehhez a kiíráshoz</OfferLine>
            <OfferLine icon="file-document-edit-outline">Dokumentum-vázlat a cégprofilod alapján, PDF-ben</OfferLine>
            <Text variant="bodySmall" style={styles.offerNote}>
              {offerNoteText(trialAvailable)}
            </Text>
          </View>
        )}

        <View style={styles.panel} testID="grant-detail-more">
          <Field label="Kinek szól" first>
            <Text variant="bodyMedium" style={grant?.eligibility_criteria ? styles.body : styles.missing}>
              {audienceText(grant?.eligibility_criteria) ?? 'A jogosultsági feltételeket a hivatalos kiírás tartalmazza.'}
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
        </View>
      </ScrollView>

      {/* The bottom bar: the main action and the Copilot, always in reach (board B). */}
      {onlyListed ? null : (
      <View style={[styles.bottomBar, { paddingBottom: 12 + (embedded ? 0 : insets.bottom) }]} testID="grant-detail-bar">
        {mainAction ? (
          <>
            <MainActionButton onPress={mainAction.onPress} note={mainAction.note} style={styles.mainButton} testID={mainAction.testID} waiting={mainAction.waiting}>
              {mainAction.label}
            </MainActionButton>
            <IconButton
              icon="message-text-outline"
              mode="outlined"
              size={24}
              iconColor={tokens.ink}
              onPress={openCopilot}
              style={styles.copilotIcon}
              accessibilityLabel="Kérdezz a Copilottól erről a találatról"
              testID="grant-detail-copilot"
            />
          </>
        ) : (
          <Button
            mode="outlined"
            icon="message-text-outline"
            onPress={openCopilot}
            style={styles.copilotWide}
            contentStyle={styles.copilotWideContent}
            accessibilityLabel="Kérdezz a Copilottól erről a találatról"
            testID="grant-detail-copilot"
          >
            Kérdezz a Copilottól
          </Button>
        )}
      </View>
      )}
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
  addressState: { flex: 1, backgroundColor: tokens.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  addressText: { color: tokens.ink, textAlign: 'center' },
  // Board B: no bar across the top, the back arrow and a quiet page name on the page colour.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: tokens.bg,
  },
  headerTitle: {
    flex: 1,
    color: tokens.ink2,
  },
  // Without the back button the title keeps the panels' left edge.
  headerTitleEmbedded: {
    paddingLeft: 8,
  },
  scrollContent: {
    padding: 16,
    paddingTop: 4,
    gap: 16,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  panel: {
    backgroundColor: tokens.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tokens.line,
    padding: 16,
  },
  panelTitle: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 20,
    lineHeight: 26,
    color: tokens.heading,
    marginBottom: 8,
  },
  // On its own line under the two buttons.
  followed: {
    width: '100%',
  },
  followedText: {
    color: tokens.good,
  },
  ask: {
    marginTop: 16,
  },
  newSearch: {
    alignSelf: 'flex-start',
    marginTop: 12,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 8,
    marginTop: 8,
  },
  feedbackLabel: {
    color: tokens.ink2,
  },
  feedback: {
    marginTop: 0,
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
  report: {
    alignSelf: 'flex-start',
    marginLeft: -8,
  },
  unreadSource: {
    alignSelf: 'flex-start',
    marginLeft: -8,
    marginTop: 4,
  },
  backButton: {
    width: 44,
    height: 44,
  },
  foldContent: {
    flexDirection: 'row-reverse',
    minHeight: 44,
  },
  label: {
    color: tokens.ink3,
    marginBottom: 2,
  },
  body: {
    color: tokens.ink2,
  },
  missing: {
    color: tokens.ink3,
    fontStyle: 'italic',
  },
  abbreviations: {
    color: tokens.ink2,
    paddingHorizontal: 4,
  },
  disclaimer: {
    color: tokens.ink3,
    marginTop: 12,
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
  offerNote: {
    color: tokens.ink3,
    marginTop: 8,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: tokens.line,
    backgroundColor: tokens.bg,
  },
  // The label wraps at a large font instead of being cut (MainActionButton; Ellenőr 10682).
  mainButton: {
    flex: 1,
  },
  // An expired grant: the Copilot is the only action, as wide and tall as the main one.
  copilotWide: {
    flex: 1,
    borderRadius: 14,
  },
  copilotWideContent: {
    minHeight: 52,
  },
  copilotIcon: {
    width: 56,
    height: 52,
    margin: 0,
    borderRadius: 14,
    borderColor: tokens.lineStrong,
  },
});
