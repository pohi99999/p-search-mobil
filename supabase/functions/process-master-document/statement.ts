// Reading a financial statement (P-Search round 12-10, B1 + B3): the prompt, and everything that happens to the
// model's answer before anyone sees it. The model copies what is printed and names the unit; the arithmetic
// (thousands of forints, EBITDA, whole heads) is done here, where it can be tested. Plain TypeScript, no Deno API.

// The limits of the company's two numbers, the ones the app's forms and the Copilot keep (a jest test holds them to the app's).
import { MAX_EMPLOYEES, MAX_FORINT_DIGITS } from '../_shared/chat-profile.ts';

export type DocumentType = 'balance_sheet' | 'general_ledger' | 'income_statement' | 'other';
export type Confidence = 'high' | 'medium' | 'low';
export type CompanyMatch = 'match' | 'mismatch' | 'unknown';

export const EXTRACTION_PROMPT = `Te egy precíz pénzügyi adatkinyerő AI rendszer vagy.
Az alábbi dokumentum várhatóan egy magyar vállalkozás pénzügyi kimutatása (éves beszámoló, mérleg, eredménykimutatás vagy főkönyvi kivonat).

A feladatod: Olvasd ki pontosan az alábbi adatokat a dokumentumból.
Válaszod KIZÁRÓLAG érvényes JSON objektum legyen, semmilyen extra szöveg, markdown vagy magyarázat NEM szerepelhet!

KINYERENDŐ ADATOK:
- document_type : "annual_report" (éves beszámoló vagy mérleg) | "income_statement" (csak eredménykimutatás) | "general_ledger" (főkönyvi kivonat, főkönyv) | "other" (minden más irat)
- company_name  : A cég neve, ahogy a dokumentumon áll
- tax_number    : A cég adószáma vagy statisztikai számjele, ahogy a dokumentumon áll
- unit          : A pénzösszegek egysége a dokumentumon: "Ft" | "ezer Ft" | "millió Ft". Az éves beszámolón ez rendszerint a fejlécben áll (pl. "adatok E Ft-ban", "Pénzegység: ezer"). Ha nincs feltüntetve, null.
- net_revenue   : Értékesítés nettó árbevétele, a tárgyévi oszlopból
- operating_result : Üzemi (üzleti) tevékenység eredménye, a tárgyévi oszlopból
- depreciation  : Értékcsökkenési leírás, a tárgyévi oszlopból
- ebitda        : EBITDA, CSAK ha a dokumentumon így, név szerint szerepel
- equity        : Saját tőke összesen, a tárgyévi oszlopból
- employee_count : Átlagos statisztikai állományi létszám / foglalkoztatottak száma (lehet tört szám)
- document_year : A tárgyév (pl. 2025)
- extraction_confidence : Az adatkinyerés megbízhatósága: "high" | "medium" | "low"
- notes         : Egy rövid magyar mondat arról, honnan vannak az adatok, vagy mi hiányzik. Az EBITDA-ról ne írj bele, azt a program számolja.

KÖTELEZŐ SZABÁLYOK:
1. Ha egy adat NEM TALÁLHATÓ a dokumentumban, az értéke legyen null (soha ne találj ki adatot!).
2. A pénzösszegeket PONTOSAN úgy add vissza, ahogy a dokumentumon állnak: NE váltsd át, NE szorozd ezerrel, és NE számolj belőlük semmit. Az átváltást a program végzi a "unit" alapján.
3. Minden szám JSON szám legyen, ezres tagolás nélkül. A zárójelben álló vagy mínuszos összeg negatív.
4. A kimenet CSAK a JSON objektum, pontosan a fenti kulcsokkal.

Kötelező kimeneti formátum példa (egy ezer forintban készült beszámoló):
{
  "document_type": "annual_report",
  "company_name": "Minta Kft.",
  "tax_number": "12345678-2-42",
  "unit": "ezer Ft",
  "net_revenue": 45000,
  "operating_result": 4100,
  "depreciation": 1100,
  "ebitda": null,
  "equity": 12800,
  "employee_count": 4.5,
  "document_year": 2023,
  "extraction_confidence": "high",
  "notes": "A 2023. évi éves beszámoló tárgyévi oszlopából."
}`;

/**
 * A number the model wrote as a number or as text: "45 000 000", "45.000.000 Ft", "4,5", "(1 200)", "-300".
 * Dots followed by exactly three digits are thousands; a comma is the decimal sign. Anything else is null.
 */
export function readNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let t = value.replace(/\s/g, '').replace(/(?:ft|huf|fő|fo)\.?$/i, '').replace(/[−–]/g, '-');
  const bracketed = /^\((.+)\)$/.exec(t);
  if (bracketed) t = `-${bracketed[1]}`;
  if (/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) t = t.replace(/\./g, '');
  t = t.replace(',', '.');
  return /^-?\d+(?:\.\d+)?$/.test(t) ? Number(t) : null;
}

/** The multiplier of the statement's unit. An unknown or missing unit counts as forints, and says so (known: false). */
export function unitFactor(unit: unknown): { factor: 1 | 1000 | 1000000; known: boolean } {
  const t = typeof unit === 'string' ? unit.toLowerCase().replace(/[\s.\-]/g, '') : '';
  if (/^(?:ezer|e|t)(?:ft|huf|forint)?(?:ban)?$/.test(t)) return { factor: 1000, known: true };
  if (/^(?:millió|millio|m)(?:ft|huf|forint)?(?:ban)?$/.test(t)) return { factor: 1000000, known: true };
  return { factor: 1, known: /^(?:ft|huf|forint)(?:ban)?$/.test(t) };
}

function readDocumentType(value: unknown): DocumentType {
  if (value === 'annual_report' || value === 'balance_sheet') return 'balance_sheet';
  if (value === 'general_ledger' || value === 'income_statement') return value;
  return 'other';
}

/** The normalised statement: forints, whole heads, a plausible year. What the app shows and the profile may get. */
export interface Statement {
  net_revenue: number | null;
  ebitda: number | null;
  /** The EBITDA is not printed on the document: it is the operating result plus the depreciation. */
  ebitda_computed: boolean;
  equity: number | null;
  /** As printed, never worked out from the EBITDA. Null for a ledger: its year is not closed. */
  operating_result: number | null;
  employee_count: number | null;
  document_year: number | null;
  extraction_confidence: Confidence | null;
  notes: string | null;
  document_type: DocumentType;
  /** What the printed amounts were multiplied by. */
  unit_factor: 1 | 1000 | 1000000;
  unit_known: boolean;
  /** The printed headcount when it was not whole (4.5), else null. */
  employee_count_printed: number | null;
}

export const COMPUTED_EBITDA_NOTE = 'Az EBITDA számolt érték: üzemi eredmény + értékcsökkenés.';

/**
 * The model's note next to a figure we computed. It only knows that no EBITDA is printed, and says so ("az EBITDA nem
 * szerepel a dokumentumon"), which contradicts the figure shown above it (measured live 2026-12-10). Its sentences
 * about the EBITDA go, ours comes.
 */
function readNotes(value: unknown, computed: boolean): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!computed) return text ? text.slice(0, 500) : null;
  // A sentence ends at . ! or ? before a space and a capital letter, so "a 2025. évi" stays whole.
  const kept = text.split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter((sentence) => sentence && !/ebitda/i.test(sentence)).join(' ');
  return [kept.slice(0, 400), COMPUTED_EBITDA_NOTE].filter(Boolean).join(' ');
}

/**
 * A sum of forints the company's forms would keep, or null: at most MAX_FORINT_DIGITS digits, either sign (an equity or a result can be
 * negative). For an app without the review screen the figures go straight into the profile, so what a form refuses is left empty here.
 */
const MAX_FORINTS = 10 ** MAX_FORINT_DIGITS - 1;
const withinForints = (n: number): number | null => (Math.abs(n) <= MAX_FORINTS ? n : null);

/** The four figures of the profile, in the order of the form. */
export type ProfileFigure = 'net_revenue' | 'ebitda' | 'equity' | 'employee_count';

/**
 * The figures as read, in forints and heads, and which of the profile's four were read and then refused for the limits (`over`): for the
 * EBITDA, when neither the printed nor the computed one stands and a limit is why. Not read, not a number, a negative headcount: not `over`.
 */
function readFigures(raw: Record<string, unknown>) {
  const { factor, known } = unitFactor(raw.unit);
  const tooBig = new Set<string>();
  const money = (field: string): number | null => {
    const n = readNumber(raw[field]);
    if (n === null) return null;
    const forints = withinForints(Math.round(n * factor));
    if (forints === null) tooBig.add(field);
    return forints;
  };
  const operating = money('operating_result');
  const depreciation = money('depreciation');
  // A statement may list depreciation as a cost with a minus sign; EBITDA adds it back either way.
  const sum = operating !== null && depreciation !== null ? operating + Math.abs(depreciation) : null;
  const computed = sum === null ? null : withinForints(sum);
  const printed = money('ebitda');
  const revenue = money('net_revenue');
  const equity = money('equity');
  const heads = readNumber(raw.employee_count);
  const headsOver = heads !== null && heads >= 0 && Math.round(heads) > MAX_EMPLOYEES;
  const validHeads = heads !== null && heads >= 0 && !headsOver ? heads : null;
  // The computed one is refused when its sum is too big, or when one of its two parts was: with both parts read, there would be one.
  const partsRead = readNumber(raw.operating_result) !== null && readNumber(raw.depreciation) !== null;
  const computedOver = (sum !== null && computed === null) || (partsRead && (tooBig.has('operating_result') || tooBig.has('depreciation')));
  const over: ProfileFigure[] = [];
  if (tooBig.has('net_revenue')) over.push('net_revenue');
  if (printed === null && computed === null && (tooBig.has('ebitda') || computedOver)) over.push('ebitda');
  if (tooBig.has('equity')) over.push('equity');
  if (headsOver) over.push('employee_count');
  return { factor, known, operating, computed, printed, revenue, equity, validHeads, over };
}

/** The figures of the profile that the document had and the limits of the company's forms refused (they are left empty). */
export function overLimits(raw: Record<string, unknown>): ProfileFigure[] {
  return readFigures(raw).over;
}

export function normaliseStatement(raw: Record<string, unknown>, now: Date): Statement {
  const { factor, known, operating, computed, printed, revenue, equity, validHeads } = readFigures(raw);
  const ebitdaComputed = printed === null && computed !== null;
  const year = readNumber(raw.document_year);
  const documentType = readDocumentType(raw.document_type);
  const confidence = raw.extraction_confidence;
  return {
    net_revenue: revenue,
    ebitda: printed ?? computed,
    ebitda_computed: ebitdaComputed,
    equity,
    operating_result: documentType === 'general_ledger' ? null : operating,
    employee_count: validHeads === null ? null : Math.round(validHeads),
    document_year: year !== null && Number.isInteger(year) && year >= 1990 && year <= now.getUTCFullYear() + 1 ? year : null,
    extraction_confidence: confidence === 'high' || confidence === 'medium' || confidence === 'low' ? confidence : null,
    notes: readNotes(raw.notes, ebitdaComputed),
    document_type: documentType,
    unit_factor: factor,
    unit_known: known,
    employee_count_printed: validHeads !== null && !Number.isInteger(validHeads) ? validHeads : null,
  };
}

/** Did the document give any figure at all? The year alone is not one. */
export function hasFigures(s: Statement): boolean {
  return s.net_revenue !== null || s.ebitda !== null || s.equity !== null || s.employee_count !== null;
}

const LEGAL_FORMS = /\b(?:kft|bt|zrt|nyrt|rt|kkt|ev|e v|korlatolt felelossegu tarsasag|beteti tarsasag|zartkoruen mukodo reszvenytarsasag|egyeni vallalkozo)\b/g;

function companyKey(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(LEGAL_FORMS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first 8 digits: the same in the tax number (12345678-2-42) and in the statistical code (12345678-6920-113-01). */
function taxKey(value: unknown): string {
  const digits = typeof value === 'string' ? value.replace(/^\s*HU/i, '').replace(/\D/g, '') : '';
  return digits.length >= 8 ? digits.slice(0, 8) : '';
}

/**
 * Is the document about the profile's company? The tax number decides when both sides have one; otherwise the name,
 * without its legal form. 'unknown' when there is nothing to compare: that is not a mismatch.
 */
export function companyMatch(
  raw: Record<string, unknown>,
  profile: { company_name?: string | null; tax_number?: string | null },
): CompanyMatch {
  const docTax = taxKey(raw.tax_number);
  const ownTax = taxKey(profile.tax_number);
  if (docTax && ownTax) return docTax === ownTax ? 'match' : 'mismatch';
  const docName = companyKey(raw.company_name);
  const ownName = companyKey(profile.company_name);
  if (!docName || !ownName) return 'unknown';
  // Whole words only: "Art" is not part of "Smart".
  const within = (a: string, b: string): boolean => ` ${b} `.includes(` ${a} `);
  return within(ownName, docName) || within(docName, ownName) ? 'match' : 'mismatch';
}

export type StatementWarning =
  | 'other_company'
  | 'older_year'
  | 'ledger_over_statement'
  | 'unit_converted'
  | 'unit_unknown'
  | 'magnitude'
  | 'headcount_rounded'
  | 'low_confidence';

/** What the profile holds now, as far as the checks need it. `saved` is business_profiles.raw_ocr_json. */
export interface ProfileNow {
  company_name?: string | null;
  tax_number?: string | null;
  yearly_revenue?: number | null;
  net_revenue?: number | null;
  saved?: Record<string, unknown> | null;
}

/** What the user should look at before saving, most serious first. Codes: the app owns the wording. */
export function statementWarnings(s: Statement, match: CompanyMatch, profile: ProfileNow): StatementWarning[] {
  const out: StatementWarning[] = [];
  if (match === 'mismatch') out.push('other_company');
  const savedYear = readNumber(profile.saved?.document_year);
  if (s.document_year !== null && savedYear !== null && s.document_year < savedYear) out.push('older_year');
  // The annual report is closed, a ledger is a working state: its equity lacks the year's result.
  if (
    s.document_type === 'general_ledger' && profile.saved?.document_type === 'balance_sheet' &&
    (s.document_year === null || savedYear === null || s.document_year <= savedYear)
  ) out.push('ledger_over_statement');
  // About a thousand times off what the user gave: the unit was misread (or the old figure was in thousands).
  const known = Number(profile.yearly_revenue ?? profile.net_revenue ?? 0);
  if (s.net_revenue !== null && s.net_revenue > 0 && known > 0) {
    const ratio = s.net_revenue / known;
    if (ratio >= 200 || ratio <= 1 / 200) out.push('magnitude');
  }
  if (s.unit_factor !== 1) out.push('unit_converted');
  else if (!s.unit_known) out.push('unit_unknown');
  if (s.employee_count_printed !== null) out.push('headcount_rounded');
  if (s.extraction_confidence === 'low') out.push('low_confidence');
  return out;
}
