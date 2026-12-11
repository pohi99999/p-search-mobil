import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { extractJson } from "../_shared/llm.ts";
import { consumeDailyOcr } from "../_shared/daily-ocr.ts";
import { refundDailyOcr } from "../_shared/daily-search-refund.ts";
import { handleDocument, type ProfileRow } from "./handler.ts";

/**
 * Reads an uploaded financial statement. The logic and its tests are in handler.ts (the flow), statement.ts (the
 * prompt and the numbers) and file-check.ts (the file and the error texts); this file only wires Supabase and the model.
 *
 * Env: ALLOWED_ORIGIN, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, and _shared/llm.ts's.
 */

/** A database error as its code only: Postgres quotes the refused value in the message. */
const dbError = (error: { code?: string }) => Object.assign(new Error("database"), { code: error.code });

serve((req) => {
  const env = (name: string) => Deno.env.get(name) ?? "";
  // Service role: bypasses RLS. The handler checks that the profile belongs to the caller.
  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

  return handleDocument(req, {
    corsOrigin: env("ALLOWED_ORIGIN"),
    now: () => new Date(),
    getUser: async (authHeader) => {
      const asUser = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false },
      });
      const { data, error } = await asUser.auth.getUser();
      if (error) console.error("Hitelesítési hiba:", error.message);
      return error || !data.user ? null : { id: data.user.id };
    },
    getProfile: async (id) => {
      const { data, error } = await admin
        .from("business_profiles")
        .select("id, user_id, company_name, tax_number, yearly_revenue, net_revenue, ebitda, equity, employee_count, raw_ocr_json")
        .eq("id", id)
        .maybeSingle();
      if (error) console.error("Profil nem olvasható:", error.code);
      return (data as ProfileRow | null) ?? null;
    },
    countAttempts: async (profileId, since) => {
      const { count, error } = await admin
        .from("financial_documents")
        .select("id", { count: "exact", head: true })
        .eq("business_profile_id", profileId)
        .gte("created_at", since);
      if (error) throw dbError(error);
      return count ?? 0;
    },
    consumeOcr: (userId) => consumeDailyOcr(admin, userId),
    refundOcr: async (userId) => {
      await refundDailyOcr(admin, userId);
    },
    insertDocument: async (row) => {
      const { data, error } = await admin.from("financial_documents").insert(row).select("id").single();
      if (error) console.warn("Dokumentum rekord létrehozás nem sikerült (non-fatal):", error.code);
      return data?.id ?? null;
    },
    updateDocument: async (id, patch) => {
      const { error } = await admin.from("financial_documents").update(patch).eq("id", id);
      if (error) throw dbError(error);
    },
    updateProfile: async (id, patch) => {
      const { error } = await admin.from("business_profiles").update(patch).eq("id", id);
      if (error) throw dbError(error);
    },
    extract: (prompt, file) => extractJson(prompt, file),
  });
});
