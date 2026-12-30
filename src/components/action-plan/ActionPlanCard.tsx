import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { supabase } from '../../lib/supabase';
import { ActionPlan, ActionTask, ActionTaskStatus, BusinessProfile } from '../../types/database';
import { generateAndSharePDF } from '../../utils/documentGenerator';
import { logger } from '../../utils/logger';
import { errorCode, track } from '../../services/events';
import { AiReport } from '../AiReport';
import { TaskItem } from './TaskItem';
import { useProfileGate } from '../../hooks/useProfileGate';
import { exclusionReasonOfMatch } from '../../lib/matchExclusionReason';
import { notify } from '../../lib/notify';
import { formatDeadline, heroDays } from '../../lib/deadline';
import { stepStates } from '../../lib/planSteps';
import { shownPlanTitle } from '../../lib/planTitle';
import { FONT } from '../../config/fonts';
import { tokens } from '../../config/tokens';

interface ActionPlanCardProps {
  plan: ActionPlan;
  planTasks: ActionTask[];
  planStats: Record<string, { totalTasks: number; completedTasks: number; progress: number; percentage: number }>;
  setTaskStatus: (task: ActionTask, next: ActionTaskStatus) => void;
  /** The grant's deadline (from the detail view): the hero counts the days to it. Unknown: no day count. */
  deadline?: string | null;
  /** "Segítség" on the current step: the Copilot on this plan's grant. */
  onHelp?: (task: ActionTask) => void;
  profile: BusinessProfile | null;
  pdfLoading: boolean;
  setPdfLoading: (loading: boolean) => void;
  showAdIfAvailable: (callback: () => Promise<void>) => void;
  refetch: () => void;
  onProRequired?: () => void;
  /** Above the steps: the reason the call rules the company out, when there is one. */
  notice?: React.ReactNode;
}

export function ActionPlanCard({
  plan,
  planTasks,
  planStats,
  setTaskStatus,
  deadline,
  onHelp,
  profile,
  pdfLoading,
  setPdfLoading,
  showAdIfAvailable,
  refetch,
  onProRequired,
  notice
}: ActionPlanCardProps) {
  const { totalTasks, completedTasks } = planStats[plan.id] || { totalTasks: 0, completedTasks: 0 };
  const states = stepStates(planTasks);
  // A plan saved before the feature got its one name carries the old one in its title: shown, and its files named, the new way.
  const title = shownPlanTitle(plan.title);
  // Only a deadline we were given (the plan itself has none): without one, no day count rather than a guess.
  const days = heroDays(formatDeadline(deadline));
  // An empty company profile: ask for the key fields first, skippable (card 431a496e).
  const { gate, dialog } = useProfileGate(profile);

  // Round 12-10 (C3, Marveen 11387): the finished document looks ready to submit, so for a call that surely rules the
  // company out the reason comes first, and the user decides.
  const askIfExcluded = async (matchId: string, company: BusinessProfile, make: () => void) => {
    setPdfLoading(true);
    const reason = await exclusionReasonOfMatch(matchId, company);
    setPdfLoading(false);
    if (!reason) {
      make();
      return;
    }
    notify('Kizáró okot találtunk', `${reason}\n\nA kész dokumentum beadhatónak látszhat, de a kizáró ok attól még megmarad.`, [
      { text: 'Mégsem', style: 'cancel' },
      { text: 'Mégis elkészítem', onPress: make },
    ]);
  };

  return (
    <View style={styles.plan} testID={`action-plan-${plan.id}`}>
      {/* "B) Idővonal" (Péter 20098, PR 4): the night-blue head, as on the detail view. */}
      <View style={styles.hero} testID="action-plan-hero">
        <Text role="heading" aria-level={2} style={styles.heroTitle}>Út a beadásig</Text>
        <Text variant="bodyMedium" style={styles.heroSub}>{title}</Text>
        <View style={styles.heroFacts}>
          <View testID="action-plan-progress">
            <Text style={styles.heroNumber}>{`${completedTasks}/${totalTasks}`}</Text>
            <Text variant="bodyMedium" style={styles.heroSmall}>lépés kész</Text>
          </View>
          {days ? (
            <View testID="action-plan-days">
              <Text style={[styles.heroNumber, days.big.length > 3 && styles.heroWord]}>{days.big}</Text>
              <Text variant="bodyMedium" style={styles.heroSmall}>{days.small}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {notice}

      <View style={styles.steps} testID="action-plan-steps">
        {planTasks.map((task, index) => (
          <TaskItem
            key={task.id}
            task={task}
            index={index}
            state={states[index]}
            isLast={index === planTasks.length - 1}
            onSetStatus={setTaskStatus}
            onHelp={onHelp}
          />
        ))}
        {planTasks.length === 0 && (
          <Text style={styles.noTasksText}>
            Nincsenek feladatok ehhez az akciótervhez.
          </Text>
        )}
      </View>

      <View style={styles.footer}>
        {plan.ai_context?.generated_document_html && (
          <Button
            mode="outlined"
            icon="file-download"
            onPress={async () => {
              try {
                await generateAndSharePDF(
                  plan.ai_context.generated_document_html!,
                  `${title.replace(/\s+/g, '_')}_mentett.pdf`
                );
              } catch (err: unknown) {
                logger.error('PDF opening error:', err);
                notify('Hiba', 'Nem sikerült megnyitni a PDF-et. Kérlek, próbáld újra később.');
              }
            }}
            style={styles.pdfButton}
            contentStyle={styles.target44}
          >
            Mentett PDF
          </Button>
        )}

        <Button
          mode="outlined"
          icon="file-pdf-box"
          loading={pdfLoading}
          disabled={pdfLoading}
          onPress={() => {
            if (!profile || !plan.match_id) {
              notify('Hiba', 'Nem generálható dokumentum: hiányzó cégprofil vagy pályázati azonosító.');
              return;
            }
            const make = () => gate(() => showAdIfAvailable(async () => {
              setPdfLoading(true);
              try {
                const { data, error: generateError } = await supabase.functions.invoke('generate-document', {
                  body: {
                    business_profile_id: profile.id,
                    match_id: plan.match_id
                  }
                });

                if (generateError) throw generateError;
                if (data?.error) throw new Error(data.error);

                await generateAndSharePDF(data.html, `${title.replace(/\s+/g, '_')}_uzleti_terv.pdf`);
                track('doc_generated', { ok: true });

                refetch();
              } catch (err: unknown) {
                const status = (err as { context?: { status?: number } })?.context?.status;
                if (status === 403) {
                  // Pro-gate: show the server's Hungarian message and route to the Paywall.
                  let serverMessage = '';
                  try {
                    const ctx = (err as { context?: { json?: () => Promise<{ error?: string }> } }).context;
                    const body = ctx?.json ? await ctx.json() : {};
                    serverMessage = body?.error ?? '';
                  } catch { /* fall through */ }
                  track('doc_generated', { ok: false, error_code: 'pro_required' });
                  notify('Pro funkció', serverMessage || 'A dokumentum-generálás a Pro csomag része. Válts Pro-ra a használatához.');
                  onProRequired?.();
                  return;
                }
                logger.error('PDF generation error:', err);
                // Gemini quota / busy / cut-off answer: the server sends {code: 'gemini_*', error: <Hungarian text>}.
                let geminiMessage = '';
                let docErrorCode: string | null = null;
                try {
                  const ctx = (err as { context?: { json?: () => Promise<{ code?: string; error?: string }> } }).context;
                  const body = ctx?.json ? await ctx.json() : {};
                  if (body?.code?.startsWith('gemini_') && body.error) geminiMessage = body.error;
                  docErrorCode = body?.code ?? null;
                } catch { /* fall through */ }
                track('doc_generated', { ok: false, error_code: errorCode(err, docErrorCode) });
                notify('Hiba', geminiMessage || 'Nem sikerült elkészíteni a PDF-et. Kérlek, próbáld újra később.');
              } finally {
                setPdfLoading(false);
              }
            }));
            return askIfExcluded(plan.match_id, profile, make);
          }}
          style={styles.pdfButton}
          contentStyle={styles.target44}
        >
          {pdfLoading ? 'Generálás...' : plan.ai_context?.generated_document_html ? 'Újragenerálás' : 'PDF készítése'}
        </Button>
      </View>
      <View style={styles.reports}>
        <AiReport subject={{ surface: 'action_plan', planId: plan.id, matchId: plan.match_id }} />
        {plan.ai_context?.generated_document_html ? (
          <AiReport subject={{ surface: 'document', planId: plan.id, matchId: plan.match_id }} />
        ) : null}
      </View>
      <Text variant="bodySmall" style={styles.created}>
        Létrehozva: {new Date(plan.created_at).toLocaleDateString('hu-HU')}
      </Text>
      {dialog}
    </View>
  );
}

const styles = StyleSheet.create({
  // 44 px: the smallest comfortable touch target (Ellenőr 10530: these were 38-40 px tall on the web).
  target44: {
    minHeight: 44,
  },
  plan: {
    marginHorizontal: 16,
    marginVertical: 8,
    gap: 16,
  },
  hero: {
    backgroundColor: tokens.hero,
    borderRadius: 20,
    padding: 18,
    gap: 4,
  },
  heroTitle: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 26,
    lineHeight: 32,
    color: tokens.onHero,
  },
  heroSub: {
    color: tokens.onHero2,
  },
  // Wraps: at a large font the days go under the steps count instead of off the screen.
  heroFacts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 8,
    marginTop: 10,
  },
  heroNumber: {
    fontFamily: FONT.title,
    fontWeight: 'normal',
    fontSize: 44,
    lineHeight: 50,
    color: tokens.accent,
  },
  heroWord: {
    fontSize: 30,
    lineHeight: 40,
    color: tokens.onHero,
  },
  heroSmall: {
    color: tokens.onHero2,
  },
  steps: {
    paddingRight: 0,
  },
  noTasksText: {
    fontStyle: 'italic',
    color: tokens.ink3,
    padding: 16,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pdfButton: {
    borderRadius: 12,
  },
  reports: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 8,
    marginLeft: -8,
  },
  created: {
    color: tokens.ink3,
  },
});
