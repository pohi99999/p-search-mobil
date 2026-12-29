// The "is this right?" step after a financial statement was read (round 12-10, B1): what the user may correct, how
// their text becomes numbers, and what exactly is saved. No React here.
import type { BusinessProfile } from '../types/database';
import { MAX_EMPLOYEES, MAX_FORINT_DIGITS, PROFILE_EXAMPLES, profileRevenue } from './profileCompleteness';

export type StatementWarning =
  | 'other_company'
  | 'older_year'
  | 'ledger_over_statement'
  | 'magnitude'
  | 'unit_converted'
  | 'unit_unknown'
  | 'headcount_rounded'
  | 'low_confidence';

/** The process-master-document function's extracted_data (supabase/functions/process-master-document/statement.ts). */
export interface Statement {
  net_revenue: number | null;
  ebitda: number | null;
  equity: number | null;
  /** Missing from an older server's answer. */
  operating_result?: number | null;
  employee_count: number | null;
  document_year: number | null;
  extraction_confidence: 'high' | 'medium' | 'low' | null;
  notes: string | null;
  document_type?: 'balance_sheet' | 'general_ledger' | 'income_statement' | 'other';
  unit_factor?: 1 | 1000 | 1000000;
  /** The EBITDA is not printed: the function added the depreciation to the operating result. */
  ebitda_computed?: boolean;
  employee_count_printed?: number | null;
}

export type ReviewField = 'revenue' | 'operating' | 'ebitda' | 'equity' | 'employees' | 'year';
export type ReviewForm = Record<ReviewField, string>;

export const formatWhole = (value: number): string => value.toLocaleString('hu-HU');

const asText = (value: number | null): string => (value === null ? '' : formatWhole(value));

export function formFromStatement(s: Statement): ReviewForm {
  return {
    revenue: asText(s.net_revenue),
    operating: asText(s.operating_result ?? null),
    ebitda: asText(s.ebitda),
    equity: asText(s.equity),
    employees: asText(s.employee_count),
    year: s.document_year === null ? '' : String(s.document_year),
  };
}

/** What the profile holds now, in the shape the review edits; the year is the last saved statement's. */
export function statementFromProfile(p: BusinessProfile): Statement {
  const last = p.raw_ocr_json as Partial<Statement> | null | undefined;
  return {
    extraction_confidence: null,
    notes: null,
    ...last,
    net_revenue: profileRevenue(p),
    ebitda: p.ebitda ?? null,
    equity: p.equity ?? null,
    operating_result: p.operating_result ?? null,
    employee_count: p.employee_count ?? null,
    document_year: last?.document_year ?? null,
  };
}

/** Does the profile hold any financial figure? The headcount alone is not one. */
export const hasFinancials = (p: BusinessProfile): boolean => {
  const s = statementFromProfile(p);
  return s.net_revenue !== null || s.ebitda !== null || s.equity !== null;
};

/** The revenue of the last saved statement; the older app may have kept it in the column only. */
const savedStatementRevenue = (p: BusinessProfile): number | null | undefined =>
  (p.raw_ocr_json as Partial<Statement> | null | undefined)?.net_revenue ?? p.net_revenue;

/**
 * What an edit of the profile's own figures leaves of the saved statement: everything it said. Only the year can be
 * corrected there, it is stored nowhere else. Nothing to save when there was no statement and no year is given.
 */
function editedStatement(p: BusinessProfile, year: number | null): Partial<Statement> | null {
  const last = p.raw_ocr_json as Partial<Statement> | null | undefined;
  const revenue = savedStatementRevenue(p);
  if (!last && year === null && typeof revenue !== 'number') return null;
  return { ...last, ...(typeof revenue === 'number' ? { net_revenue: revenue } : {}), document_year: year };
}

/**
 * The revenue of the last saved statement, when it is not the company's revenue: the user typed another one since, or
 * before. The card names the statement's year, so without this the typed figure would look like the statement's.
 * The card says "we read", not "it contains": the user may have typed the other one because we misread it.
 */
export function differingStatementRevenue(p: BusinessProfile): { value: number; from: string } | null {
  const last = p.raw_ocr_json as Partial<Statement> | null | undefined;
  const value = savedStatementRevenue(p);
  if (typeof value !== 'number' || value === profileRevenue(p)) return null;
  return { value, from: last?.document_type === 'general_ledger' ? 'A főkönyvi kivonatból' : 'A beszámolóból' };
}

/**
 * Is the operating result a row of the review? Only when there is one, and only when the profile has the column: saving
 * into a missing column would refuse the whole save (the app can be newer than the database).
 */
export const hasOperatingRow = (s: Statement, p: BusinessProfile): boolean =>
  typeof s.operating_result === 'number' && p.operating_result !== undefined;

/** A whole number of at most as many digits as the profile takes (profileCompleteness.ts). */
const WHOLE = new RegExp(`^-?\\d{1,${MAX_FORINT_DIGITS}}$`);

/** "45 000 000 Ft", "45.000.000" or "-300" as a whole number; null for empty, undefined for anything else. */
export function parseWhole(text: string): number | null | undefined {
  let t = text.replace(/\s/g, '').replace(/(?:ft|fő)\.?$/i, '').replace(/[−–]/g, '-');
  if (!t) return null;
  if (/^-?\d{1,3}(?:\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return WHOLE.test(t) ? Number(t) : undefined;
}

/** The profile columns a confirmed statement writes. `yearly_revenue` is the one revenue of the company. */
export type ReviewUpdates = Partial<Pick<BusinessProfile, 'yearly_revenue' | 'net_revenue' | 'ebitda' | 'equity' | 'operating_result' | 'employee_count'>> & {
  raw_ocr_json?: Partial<Statement>;
};

export type ReviewErrors = Partial<Record<ReviewField | 'form', string>>;

/**
 * What to save from the form. An empty field changes nothing: "not in this document" must not erase what we know.
 * The confirmed revenue replaces `yearly_revenue`, the figure the user sees and edits in the profile; the older
 * `net_revenue` column is emptied with it, so that two different revenues never stand side by side.
 * `operating`: the operating result is on the form (hasOperatingRow); without it nothing is said about it.
 * `edited`: the user edits this profile's own figures, not a document's. There an emptied field means "remove it", and
 * the saved statement keeps its own figures: it is what differingStatementRevenue compares with.
 */
export function reviewUpdates(
  form: ReviewForm,
  statement: Statement,
  now: Date,
  { edited, operating = false }: { edited?: BusinessProfile; operating?: boolean } = {},
): { updates: ReviewUpdates } | { errors: ReviewErrors } {
  const clearEmpty = edited !== undefined;
  const errors: ReviewErrors = {};
  const money = (field: 'revenue' | 'operating' | 'ebitda' | 'equity'): number | null => {
    const n = parseWhole(form[field]);
    if (n === undefined || (field === 'revenue' && n !== null && n < 0)) errors[field] = 'Csak egész számot írj forintban, például 50 000 000.';
    return n ?? null;
  };
  const revenue = money('revenue');
  const operatingResult = operating ? money('operating') : null;
  const ebitda = money('ebitda');
  const equity = money('equity');
  const employees = parseWhole(form.employees);
  if (employees === undefined || (employees !== null && (employees < 0 || employees > MAX_EMPLOYEES))) errors.employees = `Csak egész számot írj, például ${PROFILE_EXAMPLES.employee_count}.`;
  const year = parseWhole(form.year);
  if (year === undefined || (year !== null && (year < 1990 || year > now.getFullYear() + 1))) errors.year = 'Négyjegyű évszámot írj, például 2025.';
  if (Object.keys(errors).length > 0) return { errors };
  if (!clearEmpty && revenue === null && operatingResult === null && ebitda === null && equity === null && (employees ?? null) === null) {
    return { errors: { form: 'Írj be legalább egy adatot, vagy válaszd a „Nem mentem” gombot.' } };
  }
  const saved = edited
    ? editedStatement(edited, year ?? null)
    : { ...statement, net_revenue: revenue, ...(operating ? { operating_result: operatingResult } : {}), ebitda, equity, employee_count: employees ?? null, document_year: year ?? null };
  return {
    updates: {
      ...(clearEmpty || revenue !== null ? { yearly_revenue: revenue, net_revenue: null } : {}),
      ...(operating && (clearEmpty || operatingResult !== null) ? { operating_result: operatingResult } : {}),
      ...(clearEmpty || ebitda !== null ? { ebitda } : {}),
      ...(clearEmpty || equity !== null ? { equity } : {}),
      ...(clearEmpty || (employees ?? null) !== null ? { employee_count: employees ?? null } : {}),
      ...(saved ? { raw_ocr_json: saved } : {}),
    },
  };
}

const DOCUMENT_NAMES = {
  balance_sheet: 'Éves beszámoló',
  income_statement: 'Eredménykimutatás',
  general_ledger: 'Főkönyvi kivonat',
  other: 'Feltöltött irat',
} as const;

/** "Éves beszámoló, 2025, Minta Kft." */
export function statementTitle(s: Statement, company: string | null): string {
  const what = DOCUMENT_NAMES[s.document_type ?? 'other'];
  return [what, s.document_year, company].filter(Boolean).join(', ');
}

export interface WarningText {
  text: string;
  /** true: likely wrong data, look before saving; false: only tells what we did. */
  serious: boolean;
}

export function warningText(code: StatementWarning, s: Statement, company: string | null, profile: BusinessProfile): WarningText | null {
  switch (code) {
    case 'other_company':
      return {
        serious: true,
        text: `Ezen az iraton másik cég szerepel${company ? `: „${company}”` : ''}. A te céged: „${profile.company_name}”. Csak akkor mentsd, ha biztosan a te cégedé.`,
      };
    case 'older_year': {
      const saved = profile.raw_ocr_json?.document_year;
      return { serious: true, text: `Ez régebbi évről szól (${s.document_year}), mint amit korábban mentettél${saved ? ` (${saved})` : ''}.` };
    }
    case 'ledger_over_statement':
      return { serious: true, text: 'Ez főkönyvi kivonat, a mentett adataid viszont lezárt éves beszámolóból vannak. A beszámoló a pontosabb.' };
    case 'magnitude':
      return { serious: true, text: 'Az árbevétel nagyságrendje egészen más, mint amit korábban megadtál. Nézd meg, hogy forintban vagy ezer forintban van-e.' };
    case 'unit_unknown':
      return { serious: true, text: 'Nem találtuk az iraton, hogy forintban vagy ezer forintban vannak-e az összegek. Nézd meg a nagyságrendjüket.' };
    case 'low_confidence':
      return { serious: true, text: 'Az irat nehezen olvasható, ezért nézd át figyelmesen a számokat.' };
    case 'unit_converted':
      return { serious: false, text: `Az iraton ${s.unit_factor === 1000000 ? 'millió' : 'ezer'} forintban vannak az összegek, mi átváltottuk forintra.` };
    case 'headcount_rounded':
      return typeof s.employee_count_printed === 'number'
        ? { serious: false, text: `Az iraton ${s.employee_count_printed.toLocaleString('hu-HU')} fő szerepel, egészre kerekítettük.` }
        : null;
    // A newer server may know more codes than this app.
    default:
      return null;
  }
}
