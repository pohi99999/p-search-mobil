// Reports on AI-written content (Marveen 13740; table and rules: supabase/migrations/20261224120000_ai_reports.sql).
// Unlike track() in events.ts this one tells the caller when it failed: the dialog says so and keeps what was typed.
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { supabase } from '../lib/supabase';

export type AiReportReason = 'wrong' | 'harmful' | 'off_topic' | 'other';

/** What is reported. Only a chat answer carries its text: the rest is on the server, so its id is enough. */
export type AiReportSubject =
  | { surface: 'copilot'; text: string; matchId: string | null }
  | { surface: 'action_plan' | 'document'; planId: string; matchId: string | null }
  | { surface: 'recommendation'; matchId: string };

export const MAX_REPORT_NOTE = 500;
/** The database refuses a longer one. Shown in the dialog cut the same way, so the user sees exactly what is sent. */
const MAX_REPORTED_TEXT = 4000;

/** Cut by characters, not by UTF-16 units: half an emoji would make the database refuse the whole report. */
export const reportedText = (text: string) => Array.from(text).slice(0, MAX_REPORTED_TEXT).join('');

export async function sendAiReport(subject: AiReportSubject, reason: AiReportReason, note: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) throw new Error('no session');
  const version = Application.nativeApplicationVersion;
  const build = Application.nativeBuildVersion;
  const { error } = await supabase.from('ai_reports').insert({
    user_id: session.user.id,
    surface: subject.surface,
    reason,
    note: note.trim() || null,
    reported_text: subject.surface === 'copilot' ? reportedText(subject.text) : null,
    match_id: subject.matchId,
    plan_id: 'planId' in subject ? subject.planId : null,
    app_version: version ? (build ? `${version} (${build})` : version).slice(0, 32) : null,
    platform: Platform.OS === 'android' || Platform.OS === 'ios' || Platform.OS === 'web' ? Platform.OS : null,
  });
  if (error) throw error;
}
