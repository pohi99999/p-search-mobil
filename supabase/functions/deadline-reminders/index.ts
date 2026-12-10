import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { handleReminders } from '../_shared/reminders-handler.ts';
import type { DigestGrant } from '../_shared/digest.ts';
import { type GrantWindow, loadGrantWindows, withGrantWindow } from '../_shared/grant-windows.ts';
import type { ReminderItem } from '../_shared/reminders.ts';

/**
 * Reminder e-mails (P-Search round 12-09, proposal 2): a followed grant's deadline 14 and 3 days before, a running
 * Pro trial's end 2 days before. Called by pg_cron daily at 05:00 and 06:00 UTC (migration
 * 20261205170000_email_reminders.sql) with the scheduler secret; sends only in the Budapest 07:00 run. The logic and
 * its tests are in ../_shared/reminders-handler.ts and ../_shared/reminders.ts; this file only wires Supabase and Resend.
 *
 * Env: SCHEDULER_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, REMINDERS_ENABLED ('true' to send
 * at all), DIGEST_ALLOWLIST (shared with the digest), DIGEST_APP_URL (optional).
 * Deploy with verify_jwt = false (no user JWT in a cron call; the scheduler secret is checked inside).
 */

const GRANT_COLUMNS = 'id, title, provider, grant_type, amount_min, amount_max, deadline, source_closed_at, source_url';
const MAX_RECIPIENTS_PER_RUN = 500;

export function handler(req: Request): Promise<Response> {
  const env = (name: string) => Deno.env.get(name);
  const admin = createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Read once per run, at the first recipient.
  let windows: Promise<GrantWindow[]> | null = null;
  const onWindow = async (g: DigestGrant): Promise<DigestGrant> => withGrantWindow(g, await (windows ??= loadGrantWindows(admin)));

  return handleReminders(req, {
    env,
    now: () => new Date(),
    listRecipients: async () => {
      const { data, error } = await admin
        .from('profiles')
        .select('id, subscription_tier, trial_ends_at')
        .eq('weekly_digest', true)
        .limit(MAX_RECIPIENTS_PER_RUN);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    getFollowed: async (userId) => {
      const { data, error } = await admin.from('followed_grants').select(`grants(${GRANT_COLUMNS})`).eq('user_id', userId);
      if (error) throw new Error(error.message);
      return await Promise.all(((data ?? []) as unknown as { grants: DigestGrant | null }[]).map((r) => r.grants).filter((g): g is DigestGrant => !!g).map(onWindow));
    },
    getSent: async (userId) => {
      const { data, error } = await admin.from('email_reminders_sent').select('kind, ref').eq('user_id', userId);
      if (error) throw new Error(error.message);
      return new Set((data ?? []).map((r: { kind: string; ref: string }) => `${r.kind}:${r.ref}`));
    },
    recordSent: async (userId, items: ReminderItem[], at) => {
      const { error } = await admin
        .from('email_reminders_sent')
        .upsert(items.map((i) => ({ user_id: userId, kind: i.kind, ref: i.ref, sent_at: at })), { onConflict: 'user_id,kind,ref' });
      if (error) throw new Error(error.message);
    },
    getEmail: async (userId) => {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error) throw new Error(error.message);
      return data.user?.email ?? null;
    },
    getCompanyName: async (userId) => {
      const { data, error } = await admin.from('business_profiles').select('company_name').eq('user_id', userId).limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0] as { company_name: string | null } | undefined)?.company_name ?? null;
    },
    send: async (email) => {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env('RESEND_API_KEY')}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': email.idempotencyKey,
        },
        body: JSON.stringify({ from: email.from, to: [email.to], subject: email.subject, html: email.html, text: email.text, headers: email.headers }),
      });
      if (!res.ok) throw new Error(`resend ${res.status}`);
    },
  });
}

if (import.meta.main) {
  serve((req) => handler(req));
}
