// Due date of an action-plan step (P-Search round 12-09, proposal 3, Péter 20014): the plan times its next steps
// to the submission deadline, but the step only carried it as a "Határidő: ..." line in the description, so the list
// could not be sorted and nothing could remind about it. The deadline text Claude writes (live answers 12-05):
// "2026. 11. 30.", "a beadási határidőig (2021. 07. 19.)", "A beadási határidő előtt", a table cell "1 hét".

const TZ = "Europe/Budapest";
const MONTHS = ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"];
const NUMBER_WORDS: Record<string, number> = { egy: 1, két: 2, kettő: 2, három: 3, négy: 4, öt: 5, hat: 6, hét: 7, nyolc: 8 };

/** The deadline line of a step description: "Határidő: x", "Határidőig: x", "Időzítés: x" (the loan answers), "Ütemezés: x". */
const DUE_LINE = /(?:határid[őo]\w*|időzítés|ütemezés)\s*:\s*(.+)$/i;
const YMD = /(\d{4})\s*[.-]\s*(\d{1,2})\s*[.-]\s*(\d{1,2})\b/;
// JS \b is ASCII-only: before "április" or "öt" it never finds a boundary, so the start is a lookbehind on letters,
// and the month suffix takes every Hungarian vowel ("október"). Ellenőr 10529: "április 20.", "október 20." gave null.
const NOT_AFTER_LETTER = "(?<![A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű])";
const MONTH_SUFFIX = "[a-záéíóöőúüű]*";
const MONTH_NAMES = MONTHS.map((m) => m.slice(0, 3)).join("|");
const Y_MONTH_D = new RegExp(`(\\d{4})\\.?\\s*(${MONTH_NAMES})${MONTH_SUFFIX}\\.?\\s*(\\d{1,2})\\b`, "i");
const MONTH_D = new RegExp(`${NOT_AFTER_LETTER}(${MONTH_NAMES})${MONTH_SUFFIX}\\.?\\s*(\\d{1,2})\\b`, "i");
const COUNT = "(\\d+|egy|két|kettő|három|négy|öt|hat|hét|nyolc)";
const RELATIVE = new RegExp(`${NOT_AFTER_LETTER}${COUNT}\\s*(nap|hét|het|hónap|honap)`, "i");
const NOW = /\b(azonnal|haladéktalanul|ma\b|még ma)/i;
const SUBMISSION = /beadási\s+határid/i;
/** "a beadási határidő előtt 2 héttel", "... után 3 hónappal": an offset from the submission deadline (Ellenőr 10529). */
const OFFSET = new RegExp(`${NOT_AFTER_LETTER}${COUNT}\\s*(?:teljes\\s+)?(munkanap|nap|hét|het|hónap|honap)`, "i");
/** "2. héten", "3. napon": an ordinal period. */
const ORDINAL_OFFSET = /(?<![\d.])\d{1,2}\.\s*(?:hét|het|nap|hónap|honap)/i;
/**
 * Before/after an event ("előtt", "után", "előtti", "utána", "követő"), as a whole word; not "legkésőbb", "korábban",
 * which say nothing of the starting point.
 */
const ANCHOR_WORD = "(?<![a-záéíóöőúüű])(?:előtt|után|megelőző|követő)(?:i|e|a|en)?(?![a-záéíóöőúüű])";
/**
 * The anchor word right before a count, with at most a comma, an article and one qualifier between: "előtt 2 héttel",
 * "követő 30 napon", "előtti 2. héten", "előtt legalább 2 héttel", "előtt, a 2. héten", "előtt az utolsó 2. héten".
 */
const QUALIFIER = "(?:legalább|minimum|legfeljebb|maximum|legkésőbb|kb\\.|körülbelül|mintegy|nagyjából|még|pontosan|utolsó|első)";
const ANCHOR_BEFORE = new RegExp(`${ANCHOR_WORD}\\s+(?:az?\\s+)?(?:${QUALIFIER}\\s+)?$`, "i");
/** For an ordinal week a comma may come first too ("előtt, a 2. héten"); for a count it ends the clause ("a beadás
 * előtt, 2 héten belül" counts from today, Ellenőr 10641). */
const ANCHOR_BEFORE_ORDINAL = new RegExp(`${ANCHOR_WORD},?\\s+(?:az?\\s+)?(?:${QUALIFIER}\\s+)?$`, "i");
/** The anchor word after an instrumental count: "2 héttel a projekt kezdete előtt". */
const ANCHOR_AFTER = new RegExp(`^[^,;]{0,40}?${ANCHOR_WORD}`, "i");
const INSTRUMENTAL = /^(?:nappal|héttel|hettel|hónappal|honappal)$/i;

/** Is the count at `at`..`end` an offset from an event ("előtt 2 héttel", "2 héttel ... előtt"), not from today? */
function anchoredAt(text: string, at: number, end: number): boolean {
  if (ANCHOR_BEFORE.test(text.slice(0, at))) return true;
  const word = text.slice(at, end) + (text.slice(end).match(/^[a-záéíóöőúüű]*/i)?.[0] ?? "");
  const unit = word.replace(/^\S+\s*/, "");
  return INSTRUMENTAL.test(unit) && ANCHOR_AFTER.test(text.slice(end));
}
/**
 * A count with its own clause: "2 héten belül", "2 hét múlva", "2 hét, ...". Next to "a beadási határidő előtt" it is a
 * period from today, not an offset from the deadline (2026-12-10: "2 héten belül, a beadási határidő előtt" gave the
 * deadline minus two weeks). "2 héttel" and "előtt 2 hét" stay offsets.
 */
const OWN_CLAUSE = /^(?!tel|pal)[a-záéíóöőúüű]*\s*(?:belül|múlva|[,;])/i;

/** Is the count at `at`..`end` a period of its own, counted from today? */
function ownPeriodAt(text: string, at: number, end: number): boolean {
  return !ANCHOR_BEFORE.test(text.slice(0, at)) && OWN_CLAUSE.test(text.slice(end));
}
const BEFORE = /előtt|megelőző|korábban/i;
const AFTER = /után|követő|később/i;

/** "YYYY-MM-DD" of a calendar date in Budapest. */
export function budapestDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function isoDay(y: number, m: number, d: number): string | null {
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null; // 2026. 02. 30.
  return at.toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
}

function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); // 01-31 + 1 month = 02-28/29
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

const countOf = (word: string): number => (/^\d+$/.test(word) ? +word : NUMBER_WORDS[word.toLowerCase()] ?? 0);

/** `day` moved by n days, weeks or months (n may be negative). */
function shift(day: string, n: number, unit: string): string {
  if (unit === "nap") return addDays(day, n);
  if (unit === "hét" || unit === "het") return addDays(day, 7 * n);
  return addMonths(day, n);
}

const monthIndex = (name: string): number => MONTHS.findIndex((m) => m.startsWith(name.toLowerCase().slice(0, 3))) + 1;

/**
 * The due date ("YYYY-MM-DD") of one deadline text, or null when it names none.
 * An explicit date wins; "a beadási határidőig" without one is the grant's deadline; "1 hét" / "3 nap" / "2 hónap"
 * count from `today`; "azonnal" is today. A date without a year is its next occurrence from `today`.
 */
export function parseDueText(text: string, today: string, grantDeadline?: string | null): string | null {
  const ymd = text.match(YMD);
  if (ymd) return isoDay(+ymd[1], +ymd[2], +ymd[3]);
  const ymName = text.match(Y_MONTH_D);
  if (ymName) return isoDay(+ymName[1], monthIndex(ymName[2]), +ymName[3]);
  const mName = text.match(MONTH_D);
  if (mName) {
    const year = +today.slice(0, 4);
    const day = isoDay(year, monthIndex(mName[1]), +mName[2]);
    return day && day < today ? isoDay(year + 1, monthIndex(mName[1]), +mName[2]) : day;
  }
  if (SUBMISSION.test(text)) {
    // "a beadási határidő előtti 2. héten": an ordinal week is not a date we can name (Ellenőr 10550 point 3); only
    // when the anchor word is right before it ("előtt 2 héttel, azaz a 11. héten" and "határidőig, 1. hét" are not)
    const ord = text.match(ORDINAL_OFFSET);
    if (ord && ord.index !== undefined && ANCHOR_BEFORE_ORDINAL.test(text.slice(0, ord.index))) return null;
    const off = text.match(OFFSET);
    const sign = BEFORE.test(text) ? -1 : AFTER.test(text) ? 1 : 0;
    if (off && off.index !== undefined && sign < 0 && ownPeriodAt(text, off.index, off.index + off[0].length)) {
      const unit = off[2].toLowerCase();
      if (unit === "munkanap") return null;
      // both limits are said, so the earlier one is the due date
      const day = shift(today, countOf(off[1]), unit);
      return grantDeadline && grantDeadline < day ? grantDeadline : day;
    }
    if (off && sign) {
      // working days depend on holidays, and without the grant's deadline there is nothing to count from: no date
      const unit = off[2].toLowerCase();
      if (!grantDeadline || unit === "munkanap") return null;
      return shift(grantDeadline, sign * countOf(off[1]), unit);
    }
    if (grantDeadline) return grantDeadline;
  }
  const rel = text.match(RELATIVE);
  // "a projekt kezdete előtt 2 héttel", "a hiánypótlás után 3 nappal": counted from an event we do not know, not from
  // today (Ellenőr 10550 point 2: these gave today + n)
  // only the anchor word next to the count counts: "3 nap, utána a beadás" and "2 héten belül, még a beadás előtt"
  // count from today (Ellenőr 10624 a)
  if (rel && rel.index !== undefined && !anchoredAt(text, rel.index, rel.index + rel[0].length)) {
    const n = countOf(rel[1]);
    const unit = rel[2].toLowerCase();
    if (n > 0 && n <= 366) return shift(today, n, unit);
  }
  if (NOW.test(text)) return today;
  return null;
}

/** The due date of a step from its description's "Határidő: ..." line (the table's deadline column lands there too). */
export function dueDateOf(description: string, today: string, grantDeadline?: string | null): string | null {
  for (const line of description.split("\n")) {
    const m = line.match(DUE_LINE);
    if (m) return parseDueText(m[1], today, grantDeadline);
  }
  return null;
}

/** The grant's deadline (timestamptz, stored as Budapest midnight) as a Budapest calendar day, or null. */
export function grantDeadlineDay(deadline: string | null | undefined): string | null {
  if (!deadline) return null;
  const at = new Date(deadline);
  return Number.isNaN(at.getTime()) ? null : budapestDay(at);
}
