import type { CompanySize, LegalForm } from '../lib/eligibility';

export interface BusinessProfile {
  id: string;
  user_id: string;
  company_name: string;
  tax_number: string | null;
  industry_code: string | null;
  employee_count: number | null;
  /** The company's one revenue in forints: typed by the user, or confirmed from an uploaded statement. */
  yearly_revenue: number | null;
  /** Revenue an upload wrote before the review step existed (build 26 and older); emptied when a review is saved. */
  net_revenue?: number | null;
  ebitda?: number | null;
  equity?: number | null;
  /** Operating result of the last closed year, never worked out from the EBITDA. Missing until its migration has run. */
  operating_result?: number | null;
  /** The last read statement; its year and type are compared with the next one. */
  raw_ocr_json?: { document_year?: number | null; document_type?: string } | null;
  goals: string | null;
  // Quick check (C3), see EligibilityProfile; absent until the migration ran, null = not given.
  avg_headcount?: number | null;
  closed_years?: number | null;
  closed_years_on?: string | null;
  project_county?: string | null;
  company_size?: CompanySize | null;
  legal_form?: LegalForm | null;
  created_at: string;
  updated_at: string;
}

export interface Grant {
  id: string;
  title: string;
  description: string | null;
  provider: string | null;
  grant_type: string | null;
  amount_min: number | null;
  amount_max: number | null;
  deadline: string | null;
  eligibility_criteria: string | null;
  source_url: string | null;
  created_at: string;
  // Card [H2]: when the loader found the call no longer Aktív at the source; null = open there.
  source_closed_at?: string | null;
  /** The deadline before its last change at the source, and when the daily load saw it; null = no change seen. */
  previous_deadline?: string | null;
  deadline_changed_at?: string | null;
  // Not columns: put on by withWindows (lib/grantSchedule) where a grant is loaded.
  // The day it opens, while it cannot be submitted yet; the day it opens again; its deadline is a window's closing.
  opens_at?: string | null;
  reopens_at?: string | null;
  by_window?: boolean;
}

export interface GrantMatch {
  id: string;
  business_id: string;
  grant_id: string;
  match_score: number;
  match_reasoning: string | null;
  status: string;
  created_at: string;
  // [G]: the user's "Hasznos / Nem releváns" answer (set_match_feedback).
  feedback?: 'useful' | 'not_relevant' | null;
  /** Not a column: why the company surely cannot apply, set on loading (matchExclusion.ts). */
  exclusion_reason?: string | null;
  /** Not a column: excluded at the last search, not any more; the next search scores it (awaitingScore.ts). */
  awaits_score?: boolean;
  /** Not a column: we have not read this call, so its conditions are not checked (matchExclusion.ts). */
  conditions_unread?: true;
}

export interface UserProfile {
  id: string;
  subscription_tier: string;
  search_frequency: string;
  search_count: number;
  last_scan_at?: string | null;
  /** AI searches of `daily_search_date` (a UTC day), counted by the server for a free account only. */
  daily_search_count?: number | null;
  daily_search_date?: string | null;
}

export interface ActionPlan {
  id: string;
  business_profile_id: string;
  match_id: string | null;
  title: string;
  ai_context: {
    generated_document_html?: string;
    [key: string]: unknown;
  };
  created_at: string;
  updated_at: string;
}

export type ActionTaskStatus = 'todo' | 'in_progress' | 'done';

export interface ActionTask {
  id: string;
  plan_id: string;
  title: string;
  description: string | null;
  status: ActionTaskStatus;
  order_index: number;
  /** "YYYY-MM-DD" from the step's "Határidő:" line (round 12-09); absent before the migration, null when none. */
  due_date?: string | null;
  created_at: string;
  updated_at: string;
}
