import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Card, Button, List, ProgressBar, Divider } from 'react-native-paper';
import { supabase } from '../../lib/supabase';
import { ActionPlan, ActionTask, ActionTaskStatus, BusinessProfile } from '../../types/database';
import { generateAndSharePDF } from '../../utils/documentGenerator';
import { logger } from '../../utils/logger';
import { errorCode, track } from '../../services/events';
import { TaskItem } from './TaskItem';
import { useProfileGate } from '../../hooks/useProfileGate';
import { notify } from '../../lib/notify';
import { BRAND_BLUE } from '../../config/brand';
import { tokens } from '../../config/tokens';

interface ActionPlanCardProps {
  plan: ActionPlan;
  planTasks: ActionTask[];
  planStats: Record<string, { totalTasks: number; completedTasks: number; progress: number; percentage: number }>;
  handleStatusChange: (task: ActionTask, currentStatus: ActionTaskStatus) => void;
  profile: BusinessProfile | null;
  pdfLoading: boolean;
  setPdfLoading: (loading: boolean) => void;
  showAdIfAvailable: (callback: () => Promise<void>) => void;
  refetch: () => void;
  onProRequired?: () => void;
}

export function ActionPlanCard({
  plan,
  planTasks,
  planStats,
  handleStatusChange,
  profile,
  pdfLoading,
  setPdfLoading,
  showAdIfAvailable,
  refetch,
  onProRequired
}: ActionPlanCardProps) {
  const { totalTasks, completedTasks, progress, percentage } = planStats[plan.id] || { totalTasks: 0, completedTasks: 0, progress: 0, percentage: 0 };
  // An empty company profile: ask for the key fields first, skippable (card 431a496e).
  const { gate, dialog } = useProfileGate(profile);

  return (
    <Card style={styles.card} mode="elevated">
      <Card.Content style={styles.cardHeader}>
        <Text variant="titleMedium" style={styles.cardTitle}>{plan.title}</Text>
        <Text variant="bodySmall" style={styles.cardSubtitle}>
          Létrehozva: {new Date(plan.created_at).toLocaleDateString('hu-HU')}
        </Text>

        <View style={styles.progressContainer}>
          <View style={styles.progressLabelRow}>
            <Text variant="labelMedium" style={styles.progressLabel}>Felkészültség állapota</Text>
            <Text variant="labelMedium" style={styles.progressValue}>{completedTasks}/{totalTasks} ({percentage}%)</Text>
          </View>
          <ProgressBar
            progress={progress}
            color={progress === 1 ? tokens.good : BRAND_BLUE}
            style={styles.progressBar}
            accessibilityLabel={`Felkészültség: ${completedTasks} kész a ${totalTasks} feladatból`}
          />
        </View>
      </Card.Content>

      <Divider />

      <Card.Content style={styles.cardBody}>
        <List.Section style={styles.listSection}>
          {planTasks.map((task, index) => (
            <React.Fragment key={task.id}>
              <TaskItem task={task} onStatusChange={handleStatusChange} />
              {index < planTasks.length - 1 && <Divider style={styles.taskDivider} />}
            </React.Fragment>
          ))}
          {planTasks.length === 0 && (
            <Text style={styles.noTasksText}>
              Nincsenek feladatok ehhez az akciótervhez.
            </Text>
          )}
        </List.Section>
      </Card.Content>

      <Divider />
      <Card.Actions style={styles.cardActions}>
        {plan.ai_context?.generated_document_html && (
          <Button
            mode="outlined"
            icon="file-download"
            onPress={async () => {
              try {
                await generateAndSharePDF(
                  plan.ai_context.generated_document_html!,
                  `${plan.title.replace(/\s+/g, '_')}_mentett.pdf`
                );
              } catch (err: unknown) {
                logger.error('PDF opening error:', err);
                notify('Hiba', 'Nem sikerült megnyitni a PDF-et. Kérlek, próbáld újra később.');
              }
            }}
            style={[styles.pdfButton, { marginRight: 8 }]}
            contentStyle={styles.target44}
          >
            Mentett PDF
          </Button>
        )}

        <Button
          mode="contained-tonal"
          icon="file-pdf-box"
          loading={pdfLoading}
          disabled={pdfLoading}
          onPress={() => {
            if (!profile || !plan.match_id) {
              notify('Hiba', 'Nem generálható dokumentum: hiányzó cégprofil vagy pályázati azonosító.');
              return;
            }
            gate(() => showAdIfAvailable(async () => {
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

                await generateAndSharePDF(data.html, `${plan.title.replace(/\s+/g, '_')}_uzleti_terv.pdf`);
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
          }}
          style={styles.pdfButton}
          contentStyle={styles.target44}
        >
          {pdfLoading ? 'Generálás...' : plan.ai_context?.generated_document_html ? 'Újragenerálás' : 'PDF készítése'}
        </Button>
      </Card.Actions>
      {dialog}
    </Card>
  );
}

const styles = StyleSheet.create({
  // 44 px: the smallest comfortable touch target (Ellenőr 10530: these were 38-40 px tall on the web).
  target44: {
    minHeight: 44,
  },
  card: {
    marginHorizontal: 16,
    marginVertical: 10,
    backgroundColor: tokens.surface,
    borderRadius: 16,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    overflow: 'hidden',
  },
  cardHeader: {
    paddingTop: 16,
    paddingBottom: 12,
  },
  cardTitle: {
    fontWeight: 'bold',
    fontSize: 18,
    color: tokens.heading,
    marginBottom: 4,
  },
  cardSubtitle: {
    color: tokens.ink3,
    marginBottom: 12,
  },
  progressContainer: {
    marginTop: 8,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressLabel: {
    color: tokens.accentInk,
    fontWeight: '500',
  },
  progressValue: {
    fontWeight: 'bold',
    color: tokens.heading,
  },
  progressBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.line,
  },
  cardBody: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  listSection: {
    marginVertical: 0,
  },
  taskDivider: {
    backgroundColor: tokens.bg,
  },
  noTasksText: {
    fontStyle: 'italic',
    color: tokens.ink3,
    padding: 16,
    textAlign: 'center',
  },
  cardActions: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    justifyContent: 'flex-end',
    backgroundColor: tokens.bg,
  },
  pdfButton: {
    borderRadius: 8,
  }
});
