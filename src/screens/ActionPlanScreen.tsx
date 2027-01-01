import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Text, Button, Surface, Snackbar, ActivityIndicator, IconButton } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBilling } from '../context/BillingContext';
import { useProfile } from '../context/ProfileContext';
import { useActionPlan } from '../hooks/useActionPlan';
import { ActionTask, ActionTaskStatus } from '../types/database';
import { useInterstitialAd } from '../hooks/useInterstitialAd';

import type { ActionPlanScreenProps } from "../types/navigation";
import { logger } from '../utils/logger';
import { ActionPlanCard } from '../components/action-plan/ActionPlanCard';
import { AboutProButton } from '../components/AboutProButton';
import { PlanExclusionBand } from '../components/action-plan/PlanExclusionBand';
import { usePlanEligibility } from '../hooks/usePlanEligibility';
import { useProfileGate } from '../hooks/useProfileGate';
import { storedMatchId } from '../lib/listedGrant';
import { notify } from '../lib/notify';
import { tokens } from '../config/tokens';
import { CopilotPanel, type CopilotPanelHandle } from '../components/copilot/CopilotPanel';
import { WEB_MAX_CONTENT_WIDTH } from '../components/WebFrame';
import { handDraft } from '../hooks/useCopilotChat';
import { useMatchGrant } from '../hooks/useMatchGrant';
import { useLayoutMode } from '../lib/layoutMode';
import { helpQuestion } from '../lib/planSteps';
import { LOAD_RETRY_LABEL, PROFILE_LOAD_FAILED } from '../lib/loadRetry';

/** Under the empty list of plans, on a free account. */
export const PLAN_IS_PRO = 'Akcióterv a P-Search Pro előfizetéssel készíthető.';

/**
 * One state per grant: the navigator may give the open screen another grant (popTo, a link), and the progress, the
 * messages and the request to make a plan belong to the grant they were started for (Ellenőr 11556).
 */
export function ActionPlanScreen(props: ActionPlanScreenProps) {
  return <GrantPlan key={props.route?.params?.matchId ?? 'all'} {...props} />;
}

function GrantPlan({ route, navigation }: ActionPlanScreenProps) {
  const insets = useSafeAreaInsets();
  const matchId = storedMatchId(route?.params?.matchId);
  // "B) Idővonal" PR 4: the grant's deadline from the detail view, for the hero's day count.
  const givenDeadline = route?.params?.deadline;
  const wide = useLayoutMode() === 'wide';
  // After a reload or from a link the plan opens without the detail view: read it then, on a phone too (it was read on a
  // wide window only, and the days were gone from a phone's head).
  const grant = useMatchGrant(matchId && !givenDeadline ? matchId : null);
  const deadline = givenDeadline ?? grant?.deadline;
  const { profile, setProfile, loading: profileLoading, failed: profileFailed, refreshProfile } = useProfile();
  // Free only once the billing has answered: it starts as "not Pro" on every account.
  const { isPro, isLoading: billingLoading, unknown } = useBilling();
  const free = !isPro && !billingLoading && !unknown;
  const [pdfLoading, setPdfLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [snackbarVisible, setSnackbarVisible] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  // Why the last plan could not be made, in words meant for the user; it stays until the next try or refresh.
  const [failure, setFailure] = useState<string | null>(null);

  const { showAdIfAvailable } = useInterstitialAd();
  // An empty company profile: ask for the key fields before the plan is generated (card 431a496e).
  const { gate: profileGate, dialog: profileDialog } = useProfileGate(profile);



  // Egyedi hook meghívása a cégprofil azonosítóval
  const { plans, tasks, listState, loading: plansLoading, error, refetch, refreshQuietly, updateTaskStatus, generatePlanForMatch, isPlanRunning } = useActionPlan(profile?.id);

  const visiblePlans = matchId ? plans.filter(p => p.match_id === matchId) : plans;
  const eligibilityOf = usePlanEligibility(visiblePlans, profile);

  // Round 12-24 (D3, Péter 22213): on a wide window the chat about this grant stands beside its plan. The plans stay in
  // the state while they are read again, so the chat, its draft and an answer on its way stay too.
  const dockable = !!matchId && !!profile && visiblePlans.length > 0;
  const docked = wide && dockable;
  const chat = useRef<CopilotPanelHandle>(null);
  // Once it stood here, a window made narrower (a tablet turned round) only hides it: a half-written question and an
  // answer on its way are there when the window is wide again.
  const [chatOpened, setChatOpened] = useState(false);
  if (docked && !chatOpened) setChatOpened(true);
  // On the narrow window the chat has its own screen: it gets the question begun here, and the two pass on what is said.
  // A step's question goes along unsent, unless the user has begun one of their own.
  const openChat = (forMatch: string, question = '') => {
    handDraft(forMatch, (forMatch === matchId && chat.current?.takeDraft(question)) || question);
    navigation.navigate('CopilotChat', { matchId: forMatch });
  };

  // Card [J]: the hook's error (load, task update or generation; often a raw server text) is no longer shown
  // on screen, so it goes to the log here.
  useEffect(() => {
    if (error) logger.warn('Akcióterv hiba:', error);
  }, [error]);

  // "B) Idővonal" PR 4: the step's node and its "Kész" set the status directly (done, or back to todo).
  const setTaskStatus = useCallback(async (task: ActionTask, next: ActionTaskStatus) => {
    try {
      await updateTaskStatus(task.id, task.plan_id, next);
    } catch {
      notify('Hiba', 'Nem sikerült frissíteni a feladat állapotát.');
    }
  }, [updateTaskStatus]);


  const planStats = useMemo(() => {
    const stats: Record<string, { totalTasks: number; completedTasks: number; progress: number; percentage: number }> = {};
    for (let i = 0; i < visiblePlans.length; i++) {
      const plan = visiblePlans[i];
      const planTasks = tasks[plan.id];
      let totalTasks = 0;
      let completedTasks = 0;

      if (planTasks) {
        totalTasks = planTasks.length;
        for (let j = 0; j < totalTasks; j++) {
          if (planTasks[j].status === 'done') {
            completedTasks++;
          }
        }
      }

      const progress = totalTasks > 0 ? completedTasks / totalTasks : 0;
      const percentage = Math.round(progress * 100);

      stats[plan.id] = { totalTasks, completedTasks, progress, percentage };
    }
    return stats;
  }, [visiblePlans, tasks]);

  const openPaywall = (forMatch?: string) => navigation.navigate('Paywall', {
    source: 'action_plan',
    matchId: forMatch,
    deadline: forMatch === matchId ? deadline ?? null : null,
  });

  const makePlan = async () => {
    if (!profile || !matchId) return;
    setGenerating(true);
    setFailure(null);
    setSnackbarVisible(false);
    try {
      await generatePlanForMatch(profile.id, matchId);
      setSnackbarMessage('Akcióterv sikeresen legenerálva!');
      setSnackbarVisible(true);
    } catch (err: unknown) {
      if ((err as { proRequired?: boolean })?.proRequired) {
        // Pro feature: send the user to the Paywall (message already set by the hook).
        openPaywall(matchId);
        return;
      }
      logger.error('Hiba az akcióterv generálása során:', err);
      const reason = (err as { reason?: string })?.reason;
      if (reason) {
        setFailure(reason);
        return;
      }
      setSnackbarMessage('Nem sikerült elkészíteni az akciótervet. Kérlek, próbáld újra később.');
      setSnackbarVisible(true);
    } finally {
      setGenerating(false);
    }
  };
  const createPlan = () => profileGate(makePlan);

  // Round 12-10 (Ellenőr 11521): whoever left while the plan was being made and comes back sees that it is being made,
  // and then the plan. Before, the screen offered the button again, and a press after the request had ended made a second
  // plan. It joins the running request (the hook sends no new one), so the company data are not asked again.
  useEffect(() => {
    if (profile && matchId && isPlanRunning(profile.id, matchId)) makePlan();
    // makePlan is new on every render; this is decided once, when the company and the grant are known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, matchId]);

  // Round 12-10 (A2): the user pressed "Akcióterv készítése" / "Elkészítem az akciótervet" on the screen before, so the
  // plan is made at once instead of behind a second button with the same label. Once per request (the param is cleared
  // first, so a failure or "Mégse" never loops), and only after the plans were read and have none for this grant: on the
  // first render nothing is loading yet, and a plan that exists must not be made again. The read's own outcome is kept,
  // because `error` can also be an earlier generation's (the Pro gate), which must not stop the new request.
  const create = route?.params?.create === true;
  const plansRead = useRef<'no' | 'loading' | 'ok' | 'failed'>('no');
  useEffect(() => {
    if (plansLoading) { plansRead.current = 'loading'; return; }
    if (plansRead.current === 'loading') plansRead.current = error ? 'failed' : 'ok';
    if (!create || plansRead.current === 'no' || profileLoading || !profile || !matchId) return;
    navigation.setParams({ create: undefined });
    if (plansRead.current === 'failed' || visiblePlans.length > 0 || generating) return;
    createPlan();
    // createPlan and visiblePlans are new on every render; the values below say when there is something to decide
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [create, plansLoading, profileLoading, profile, matchId, error]);

  const isLoading = profileLoading || plansLoading;

  const beside = (plan: React.ReactNode) => (
    <View style={styles.columns}>
      <View style={[styles.planColumn, wide && !docked && styles.planAlone]} testID="plan-column">{plan}</View>
      {dockable && chatOpened ? (
        <View style={[styles.chatColumn, !docked && styles.hidden]} role="complementary" aria-label="Copilot" testID="chat-column">
          <View style={styles.chatHeader}>
            <Text role="heading" aria-level={2} variant="titleMedium" style={styles.chatTitle}>Copilot</Text>
          </View>
          <CopilotPanel ref={chat} matchId={matchId} profileId={profile.id} docked shown={docked} onAboutPro={free ? () => openPaywall(matchId) : undefined} onDataChanged={refreshQuietly} />
        </View>
      ) : null}
    </View>
  );

  const header = (onRefresh: () => void) => (
    <View style={styles.header}>
      <IconButton
        icon="arrow-left"
        size={24}
        iconColor={tokens.ink}
        onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
        testID="action-plan-back-button"
        style={styles.iconTarget44}
        accessibilityLabel="Vissza"
      />
      {/* The screen carries the feature's one name (owner, 2026-12-30), as the button that opens it and the browser title.
          The cap is from the longer title it had ("Pályázati felkészülés"), which pushed the Copilot off a 320 px screen. */}
      <Text role="heading" aria-level={1} variant="titleMedium" style={styles.headerTitle} maxFontSizeMultiplier={1.5}>Akcióterv</Text>
      <IconButton
        icon="refresh"
        size={24}
        iconColor={tokens.ink2}
        onPress={onRefresh}
        style={styles.iconTarget44}
        accessibilityLabel="Frissítés"
        testID="action-plan-refresh"
      />
      {/* Card 269fdd5f: the Copilot opens on this screen's match, so the answers refer to that grant. */}
      {matchId && profile && !docked ? (
        <IconButton
          icon="message-text-outline"
          size={24}
          iconColor={tokens.ink2}
          onPress={() => openChat(matchId)}
          style={styles.iconTarget44}
          accessibilityLabel="Kérdezz a Copilottól"
          testID="ask-copilot-button"
        />
      ) : null}
    </View>
  );

  if (isLoading) {
    return beside(
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={tokens.accentInk} />
        <Text style={{ marginTop: 16 }}>Akciótervek betöltése...</Text>
      </View>
    );
  }

  if (!profile) {
    // The company's own read failed: a null profile then does not say that the account has none (#451), and the form is not the
    // way out, it would be filled in for nothing. The read is offered again, in the grant page's words, under the same header
    // as after a failed list of plans: the way back, and what did not load (Marveen 15251).
    if (profileFailed) {
      return beside(
        <View style={styles.container}>
          {header(() => { void refreshProfile(); })}
          <Surface style={styles.errorBanner} elevation={1}>
            <Text style={{ color: tokens.bad }} accessibilityLiveRegion="polite" testID="action-plan-error">{PROFILE_LOAD_FAILED}</Text>
          </Surface>
          <View style={styles.emptyContainer}>
            <Button mode="contained" style={styles.primaryButton} contentStyle={styles.target44} onPress={() => { void refreshProfile(); }} testID="action-plan-profile-retry">
              {LOAD_RETRY_LABEL}
            </Button>
          </View>
        </View>
      );
    }
    return beside(
      <View style={styles.centerContainer}>
        <Text variant="bodyLarge" style={{ marginBottom: 16 }}>Nincs kitöltött cégprofilod.</Text>
        <Button mode="contained" onPress={() => navigation.replace('Onboarding')}>
          Onboarding kitöltése
        </Button>
      </View>
    );
  }

  return beside(
    <View style={styles.container}>
      {header(() => { setFailure(null); refetch(); })}

      {(failure || error) && (
        <Surface style={styles.errorBanner} elevation={1}>
          {/* Card [J]: the raw error (often an English server text) stays in the log, not on screen. */}
          <Text style={{ color: tokens.bad }} accessibilityLiveRegion="polite" testID="action-plan-error">
            {failure ?? 'Valami nem sikerült az akciótervekkel. Koppints a Frissítés gombra, vagy próbáld újra később.'}
          </Text>
        </Surface>
      )}


      {visiblePlans.length === 0 ? (
        <View style={styles.emptyContainer}>
          {listState === 'failed' && !generating ? (
            // The list of plans was never read for this company: an empty list then does not say "no plan yet", and a plan made
            // from here could be a second one for the grant. The read is offered again, in the same words as on the grant's page.
            <Button mode="contained" style={styles.primaryButton} contentStyle={styles.target44} onPress={() => { setFailure(null); refetch(); }} testID="action-plan-list-retry">
              {LOAD_RETRY_LABEL}
            </Button>
          ) : matchId ? (
            generating ? (
              <>
                <ActivityIndicator size="large" color={tokens.heading} style={{ marginBottom: 16 }} />
                <Text variant="titleMedium" style={{ textAlign: 'center', marginBottom: 8, fontWeight: 'bold' }}>
                  Akcióterv generálása folyamatban...
                </Text>
                <Text variant="bodyMedium" style={{ textAlign: 'center', color: tokens.ink2 }}>
                  Az AI elemzi a pályázatot és a cégprofilodat. Ez eltarthat egy kis ideig.
                </Text>
              </>
            ) : (
              <>
                <Text variant="titleMedium" style={{ textAlign: 'center', marginBottom: 8, fontWeight: 'bold' }}>
                  Ehhez a pályázathoz még nincs akcióterv
                </Text>
                <Text variant="bodyMedium" style={{ textAlign: 'center', color: tokens.ink2, marginBottom: 24 }}>
                  Kattints az alábbi gombra, hogy az AI elkészítse számodra a személyre szabott akciótervet!
                </Text>
                <Button
                  mode="contained"
                  style={styles.primaryButton}
                  contentStyle={styles.target44}
                  onPress={createPlan}
                >
                  Akcióterv készítése
                </Button>
              </>
            )
          ) : (
            <>
              <Text variant="titleMedium" style={{ textAlign: 'center', marginBottom: 8, fontWeight: 'bold' }}>
                Nincs aktív akcióterved
              </Text>
              <Text variant="bodyMedium" style={{ textAlign: 'center', color: tokens.ink2, marginBottom: 24 }}>
                Jelölj meg egy számodra érdekes pályázatot a főképernyőn, hogy elkészíthessük hozzá az akciótervet!
                {free ? ` ${PLAN_IS_PRO}` : null}
              </Text>
              <Button mode="contained" style={styles.primaryButton} contentStyle={styles.target44} onPress={() => navigation.navigate('Home')}>
                Pályázatok keresése
              </Button>
              {free ? <AboutProButton onPress={() => openPaywall()} testID="action-plan-about-pro" /> : null}
            </>
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 + insets.bottom }]} testID="action-plan-scroll">
          {visiblePlans.map((plan) => {
            const planTasks = tasks[plan.id] || [];
            return (
              <ActionPlanCard
                key={plan.id}
                plan={plan}
                planTasks={planTasks}
                planStats={planStats}
                setTaskStatus={setTaskStatus}
                deadline={plan.match_id === matchId ? deadline : undefined}
                onHelp={docked
                  ? (task) => chat.current?.suggest(helpQuestion(task.title))
                  : plan.match_id ? (task) => openChat(plan.match_id!, helpQuestion(task.title)) : undefined}
                profile={profile}
                pdfLoading={pdfLoading}
                setPdfLoading={setPdfLoading}
                showAdIfAvailable={showAdIfAvailable}
                refetch={refetch}
                onProRequired={() => openPaywall(plan.match_id ?? undefined)}
                notice={
                  <PlanExclusionBand
                    eligibility={eligibilityOf(plan.match_id)}
                    profile={profile}
                    onProfile={(p) => {
                      setProfile(p);
                      // The band goes away with its question, so the answer is confirmed here.
                      setSnackbarMessage('Mentettük a cégprofilodba.');
                      setSnackbarVisible(true);
                    }}
                    onEditCompany={() => navigation.navigate('Onboarding', { edit: true })}
                  />
                }
              />
            );
          })}
        </ScrollView>
      )}
      <Snackbar
        visible={snackbarVisible}
        onDismiss={() => setSnackbarVisible(false)}
        duration={3000}
      >
        {snackbarMessage}
      </Snackbar>
      {profileDialog}
    </View>
  );
}


const styles = StyleSheet.create({
  // 44 px: the smallest comfortable touch target (Ellenőr 10530: these were 38-40 px tall on the web).
  target44: {
    minHeight: 44,
  },
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  columns: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: tokens.bg,
  },
  planColumn: {
    flexGrow: 3,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
  },
  planAlone: {
    maxWidth: WEB_MAX_CONTENT_WIDTH,
  },
  chatColumn: {
    flexGrow: 2,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
    // the right one shows on a window wider than the two columns, where the chat would end without an edge
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: tokens.line,
  },
  hidden: {
    display: 'none',
  },
  // As tall as the plan's header beside it.
  chatHeader: {
    minHeight: 64,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  chatTitle: {
    fontWeight: 'bold',
    color: tokens.heading,
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: tokens.bg,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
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
  errorBanner: {
    padding: 12,
    backgroundColor: tokens.badSoft,
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 8,
  },
  scrollContent: {
    paddingTop: 8,
  },
  primaryButton: {
    backgroundColor: tokens.fill,
    paddingHorizontal: 8,
  },
});