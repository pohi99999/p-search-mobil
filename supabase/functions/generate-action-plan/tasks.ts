// Tasks of a generated action plan (card a815756f, P-Search common test 2026-10-07): they come from the
// "Következő lépések" (Next Steps) section only. The old /^[*-]\s+(.+)$/gm took the first five bullets of
// the whole markdown, which were the GOALS; the titles kept the '**...:**' markup, every description was
// the placeholder "Automatikusan generált feladat az akciótervből: <uuid>", and substring(0, 100) cut
// mid-word.

export interface PlanTask {
  title: string;
  description: string;
}

export const MAX_TASKS = 5;
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 500;
/** What is left of a title can stand as a step: "Igen." cannot. */
const MIN_TITLE = 12;

/** A continuation of a sentence: lower-case first letter, optionally after a comma or semicolon. */
const LOWER_START = /^(?:[,;]\s*)?[a-záéíóöőúüű]/;
/**
 * Capitalises a plain lower-case first word only: not a URL, an e-mail, "www.x.hu", "kb.", "eKAER" or "iPhone"
 * (Ellenőr 10574 U3/U4).
 */
const capitalise = (s: string): string =>
  /^[a-záéíóöőúüű]+(?:[,;:!?]?(?=\s|$))/.test(s) ? s.charAt(0).toLocaleUpperCase("hu") + s.slice(1) : s;

/** A step that asks for what our own first task already is: going through the conditions or the call. */
const CHECK_SUBJECT = /jogosults|feltétel|felhívás|kiírás|pályázati\s+(?:útmutató|dokumentáció)/i;
const CHECK_ACTION = /ellenőr|átnéz|nézd\s+(?:át|meg|végig)|átolvas|olvasd|áttekint|tekintsd\s+át|tanulmány|tisztáz|megismer|ismerd\s+meg/i;
/**
 * Every word a pure check may hold. The title is judged whole: one word outside the list ("gyűjtsd össze a
 * mellékleteket", "regisztrálj", "műszaki", "szállító", "szerződés") makes it a step of its own. A repeat we miss is a
 * step too many; a step taken for a repeat would be lost (Ellenőr 11856).
 */
const CHECK_WORD = new RegExp(`^(?:${[
  'ellenőr[iz]\\p{L}*', '(?:át|végig)?(?:nézd|nézés\\p{L}*|nézni)', '(?:át|el|végig)?(?:olvasd|olvasás\\p{L}*|olvasni)', 'áttekint\\p{L}*', 'tekintsd',
  '(?:át)?tanulmányoz\\p{L}*', 'tisztáz\\p{L}*', 'megismer\\p{L}*', 'ismerd', // what is done
  'jogosults\\p{L}*', 'jogosult', 'feltétel\\p{L}*', 'felhívás\\p{L}*', 'kiírás\\p{L}*', 'útmutató\\p{L}*', // to what
  'a', 'az', 'és', 'hogy', 'el', 'át', 'meg', 'végig', 'újra', 'való', 'vagy-e', 'megfelelsz-e', 'megfelel-e',
  'pályázat(?:i|ra)?', 'részvételi', 'teljes', 'pontos', 'részletes(?:en)?', 'hivatalos', 'alapvető', 'általános', 'összes', 'figyelmesen', 'alaposan',
  'cég(?:ed|ednek|ének)?', 'vállalkozás(?:od|odnak)?', '(?:hitel|tőke)?program\\p{L}*',
].join('|')})$`, 'u');
/** The money's own name belongs to the check with "program" or "jogosultság" only: "a hitel feltételei" can be the bank's. */
const MONEY_WORD = /^(?:hitel(?:re)?|befektetés(?:i|re)|kockázati|tőke|tőkére|kockázatitőke)$/u;

/** `names`: the programme's title, which may stand in the step ("Nézd át a Magvető Alap feltételeit"). */
function repeatsTheCheck(title: string, names: readonly (string | null | undefined)[]): boolean {
  let t = title;
  for (const n of names) if (n?.trim()) t = t.split(n.trim()).join(' program ');
  t = t.replace(/pályázati\s+dokumentáció\p{L}*/giu, 'kiírás'); // "dokumentáció" alone can be the company's own papers
  if (!CHECK_SUBJECT.test(t) || !CHECK_ACTION.test(t) || /[\d…]/.test(t)) return false; // a cut title: the rest is not seen
  const money = /program|jogosults/i.test(t);
  return (t.toLocaleLowerCase('hu').match(/[\p{L}-]+/gu) ?? []).every((w) => CHECK_WORD.test(w) || (money && MONEY_WORD.test(w)));
}

/**
 * Péter's live test on 2026-12-11: the first two tasks asked for nearly the same, since the model also starts with the
 * conditions. Such a step is joined to our first task: its title and its sub-points move there (`joined`), so even a wrong
 * match loses no text.
 */
export function joinCheckSteps(first: PlanTask | null, steps: readonly PlanTask[], names: readonly (string | null | undefined)[] = []): { first: PlanTask | null; joined: string; steps: PlanTask[] } {
  const same = first ? steps.filter((s) => repeatsTheCheck(s.title, names)) : [];
  const joined = same.flatMap((s) => [s.title, s.description]).filter(Boolean).join("\n");
  return {
    first: first && joined ? { ...first, description: `${first.description}\n${joined}` } : first,
    joined,
    steps: steps.filter((s) => !same.includes(s)),
  };
}

/** Gemini often wraps the whole answer in ```markdown ... ```; the stored plan should not carry it. */
export function stripMarkdownFence(md: string): string {
  const m = md.trim().match(/^```[a-z]*\s*\n([\s\S]*?)\n?```$/i);
  return m ? m[1].trim() : md.trim();
}

/** Inline markdown off: **bold**, __bold__, *em*, `code`; spaces collapsed. */
export function cleanInline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|\s)\*(\S.*?)\*(?=\s|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** At most `max` characters, cut at a word boundary with an ellipsis. */
export function cutAtWord(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:.–-]+$/, "")}…`;
}

const NEXT_STEPS = /^\s*(?:#{1,6}\s*|\*\*\s*)?(?:\d+\.\s*)?(?:Következő\s+lépések|Next\s+steps)\b/i;
const MD_HEADING = /^\s*(#{1,6})\s+\S/;
/** "**1. Title**" / "**1. Title:** text": a pseudo-heading, or under a markdown section heading a step of its own. */
const BOLD_NUMBERED = /^\s*\*\*\s*\d+[.)]\s*(.+?)\s*\*\*(:?)\s*(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** A list item; a task-list box ("- [ ] ") is not part of the text. */
const ITEM = /^(\s*)(?:\d+[.)]|[*-])\s+(?:\[[ xX]\]\s+)?(.+)$/;
const ITEM_MARK = /^(?:\d+[.)]|[*-])\s+(?:\[[ xX]\]\s+)?/;
/** A numbered heading text that is a step itself: "1. lépés: Title", "2. Title", "Lépés 3 - Title". */
const STEP_HEADING = /^(?:\d+[.)]\s*(?:lépés|step)?|(?:lépés|step)\s*\d+[.)]?)\s*[:.–-]?\s*/i;
/**
 * Group labels, like "A)": the bullets under them are steps. A year ("2026. december"), and a numbered phase or period
 * ("### 1. fázis – Azonnali teendők", "2. szakasz", "1. hét", "Phase 2"): Péter's own plan on 12-05 15:08 had three
 * "### N. fázis" headings, and they became the three tasks ("fázis – Azonnali teendők") with the steps dropped.
 */
const YEAR_HEADING = /^\d{4}\./;
// Only the period word ends the label: the end, ":" / "." or a spaced dash follows. "### 2. Hónap végi zárás
// előkészítése", "### 2. Szakasz-átadás", "### 2. Ütem egyeztetése" are steps (Ellenőr 10543, point 7).
const PERIOD_PREFIX =
  /^(?:\d+[.)]?\s*(fázis|szakasz|ütem|hét|hónap|negyedév|phase|stage|week|month)|(fázis|szakasz|ütem|phase|stage)\s*\d+)/i;
/**
 * A numbered period word ends a group label whatever follows it, as on master: "1. fázis – Azonnali teendők",
 * "2. hónap alapozás", "1. Hónap alapozás", "2. Hónap végi zárás". The words after it cannot tell a phase from a step
 * named after a period ("1. Hónap alapozás" vs "2. Hónap végi zárás"), and reading a phase as a step loses the rows of
 * a table under it, while reading a step as a phase only makes its bullets the steps (Ellenőr 10591, 10619; Marveen's
 * rule: no regression against master). Only a longer word is not a period ("2. Hétfői egyeztetés"), with master's
 * ASCII word boundary.
 */
const isPeriodHeading = (text: string): boolean => {
  const m = text.match(PERIOD_PREFIX);
  // exactly master's "\b": an ASCII letter, digit or "_" right after the word makes it no period ("2. Hétfői", "1. hét2");
  // an accented letter does not ("1. hónapé" is a group, as on master; Ellenőr 10649)
  return !!m && !/^\w/.test(text.slice(m[0].length));
};
/**
 * A note/summary/schedule block inside the section ("### 2. Megjegyzések", "### Összefoglaló ütemezés"): no steps.
 * The first word must be the whole note word, and the heading must not name an action ("beszerzése", "felmérése"):
 * "### 1. Fontos dokumentumok beszerzése", "### 2. Forrásigény felmérése", "### Kockázatok felmérése" are steps
 * (Ellenőr 10534: the prefix match turned three such step headings into 0 tasks).
 */
const NOTE_HEADING = /^(?:\d+[.)]\s*|[A-ZÁÉÍÓÖŐÚÜŰ][.)]\s*)?(?:megjegyzés(?:ek)?|összefoglal(?:ó|ás)|ütemezés|ütemterv|kockázat(?:ok)?|fontos|tipp(?:ek)?|forrás(?:ok)?|notes?|summary|timeline|risks?)(?=$|[\s:.,;–-])/i;
const ACTION_NOUN = /[áé]s[ae](?=$|[\s:.,;–-])/i;
const isNoteHeading = (text: string): boolean => NOTE_HEADING.test(text) && !ACTION_NOUN.test(text);
const TABLE_ROW = /^\s*\|.*\|\s*$/;
/** A table delimiter row, with or without the outer pipes: "|---|:--|", "--|--". */
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/;
const TASK_COLUMN = /feladat|teendő|tennivaló|tevékenység|leírás|megnevezés|task|description/i;
const STEP_COLUMN = /lépés|step/i;
const DUE_COLUMN = /határidő|deadline|mikor|időpont|ütemezés/i;
const ONLY_NUMBER = /^#?\d+[.)]?$/;
const tableCells = (line: string): string[] => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** Tables without the outer pipes ("Feladat | Határidő" over "---|---") get them, so one rule reads both. */
function closeTables(lines: string[]): string[] {
  const out: string[] = [];
  let inTable = false;
  lines.forEach((line, i) => {
    if (!TABLE_ROW.test(line) && line.includes("|")) {
      if (!inTable && !TABLE_DELIMITER.test(line) && TABLE_DELIMITER.test(lines[i + 1] ?? "")) inTable = true;
      if (inTable) {
        out.push(`| ${line.trim().replace(/^\|/, "").replace(/\|$/, "")} |`);
        return;
      }
    } else if (!TABLE_ROW.test(line)) {
      inTable = false;
    }
    out.push(line);
  });
  return out;
}

/** Where a step came from: a table row, a list item, or a heading / "**N. Title**" line. */
type Item = { head: string; sub: string[]; kind: "table" | "list" | "heading" };

/**
 * The first MAX_TASKS steps of the "Következő lépések" section, with their sub-points as description.
 *
 * The section ends at a markdown heading of the same or a higher level, or, when the section's own title is a bold
 * pseudo-heading ("**3. Következő lépések**"), at any heading or the next "**4. ...**". A deeper heading inside it
 * ("### A) Pályázati teendők") is a group label, not the end: Claude groups the steps this way (P-Search round 12-05,
 * all three programme types gave 0 tasks and the plan got only the fallback task). Under a markdown section title a
 * "**1. Title**" line is a step and the bullets after it are its sub-points; so is a numbered deeper heading
 * ("### 1. lépés: Title"), but not a note or summary block ("### 2. Megjegyzések"); a year heading is a group label.
 * Table rows are steps too: the task column is the title, the deadline column goes into the description. Beside
 * heading steps a table is a summary; beside plain list items whichever comes first holds the steps (shapes seen
 * live on 12-05, edge cases from Ellenőr 10513).
 *
 * `clean` takes out what must not be shown (withoutClaims). It gets the whole title, before the cut, so "A létszámod
 * megfelelő. Ezeket csatold: mérleg, nyilatkozat." keeps its second sentence; a step with nothing left goes with its
 * sub-points. The description goes on from the title (`before`): a verdict on a claim of the title goes too.
 */
export function extractNextSteps(markdown: string, clean: (text: string, before?: string) => string = (t) => t): PlanTask[] {
  const lines = closeTables(stripMarkdownFence(markdown).split("\n"));
  const start = lines.findIndex((l) => NEXT_STEPS.test(l));
  if (start < 0) return [];
  const level = lines[start].match(MD_HEADING)?.[1].length ?? 0; // 0: a bold pseudo-heading

  const items: Item[] = [];
  let current: Item | null = null;
  let boldSteps = false; // the steps of this group are "**N. Title**" lines or numbered headings; bullets are sub-points
  let table: { task: number; due: number } | null = null; // the table being read (its header seen)
  let skipBlock = false; // under a note/summary heading until the next heading
  // A period heading ("### 1. fázis – Azonnali teendők") is a group; when nothing step-like follows it, the heading
  // itself is the step, whole, with its text as description (Ellenőr 10543: such a phase was lost entirely).
  // A table that is the first content of a period group holds that period's steps, not a summary (Ellenőr 10558 E2: a
  // prose phase followed by a table phase lost the table rows, since the prose phase counts as a heading step).
  let period: { item: Item; count: number; table: boolean } | null = null;
  const flushPeriod = () => {
    if (period && items.length === period.count) items.push(period.item);
    period = null;
  };
  for (const line of lines.slice(start + 1)) {
    if (TABLE_ROW.test(line)) {
      if (skipBlock) continue;
      if (TABLE_DELIMITER.test(line)) continue; // the |---|---| row
      const cells = tableCells(line);
      if (!table) {
        // "Feladat" before "Lépés": in "| Lépés | Feladat |" the first column is only the number
        const task = [TASK_COLUMN, STEP_COLUMN].map((re) => cells.findIndex((c) => re.test(c))).find((i) => i >= 0) ?? -1;
        table = { task, due: cells.findIndex((c) => DUE_COLUMN.test(c)) };
        continue;
      }
      const due = table.due;
      let text = table.task >= 0 ? cleanInline(cells[table.task] ?? "") : "";
      if (!text || ONLY_NUMBER.test(text)) {
        // no task column, or it holds only the number: the longest other cell that is not the deadline
        text = cells.map(cleanInline).filter((c, i) => i !== due && !ONLY_NUMBER.test(c)).reduce((a, c) => (c.length > a.length ? c : a), "");
      }
      if (!text) continue;
      const when = due >= 0 ? cleanInline(cells[due] ?? "") : "";
      const phaseSteps = period !== null && (period.table || items.length === period.count);
      if (phaseSteps && period) period.table = true;
      items.push({
        head: text,
        sub: [text.length > TITLE_MAX ? text : "", when ? `Határidő: ${when}` : ""].filter(Boolean),
        kind: phaseSteps ? "list" : "table",
      });
      current = null;
      continue;
    }
    if (line.trim()) table = null; // the table ended
    if (RULE.test(line)) continue;
    const h = line.match(MD_HEADING);
    if (h) {
      flushPeriod();
      if (level === 0 || h[1].length <= level) break;
      const text = cleanInline(line.replace(/^\s*#+\s+/, ""));
      skipBlock = isNoteHeading(text);
      if (!skipBlock && isPeriodHeading(text)) period = { item: { head: text, sub: [], kind: "heading" }, count: items.length, table: false };
      if (!skipBlock && STEP_HEADING.test(text) && !YEAR_HEADING.test(text) && !isPeriodHeading(text)) {
        // "### 1. lépés: Title": the heading is the step, the bullets under it are its sub-points
        current = { head: text.replace(STEP_HEADING, "").trim() || text, sub: [], kind: "heading" };
        items.push(current);
        boldSteps = true;
        continue;
      }
      current = null;
      boldSteps = false;
      continue;
    }
    if (skipBlock) continue;
    const b = line.match(BOLD_NUMBERED);
    if (b) {
      if (level === 0) break;
      current = { head: `**${b[1]}**${b[2]}${b[3] ? ` ${b[3]}` : ""}`, sub: [], kind: "heading" };
      items.push(current);
      boldSteps = true;
      continue;
    }
    const m = line.match(ITEM);
    if (m && m[1].length < 2 && !boldSteps) {
      current = { head: m[2], sub: [], kind: "list" };
      items.push(current);
    } else if (current && line.trim()) {
      current.sub.push(line.trim().replace(ITEM_MARK, ""));
    } else if (period && line.trim()) {
      period.item.sub.push(line.trim());
    }
  }
  flushPeriod();

  // Tables next to other steps: heading steps always win (a table beside them is a summary); between tables and
  // plain list items the one that comes first wins (a summary table after the list, notes bullets after the table).
  const tableWins = !items.some((i) => i.kind === "heading") && items[0]?.kind === "table";
  const steps = items.some((i) => i.kind !== "table") && !tableWins
    ? items.filter((i) => i.kind !== "table")
    : items.filter((i) => i.kind === "table");
  return steps.slice(0, MAX_TASKS).map(({ head, sub }) => {
    // "**Title:** text" -> title + the text, capitalised, as the first line of the description
    const split = head.match(/^\*\*(.+?)(:?)\*\*(:?)\s*(.*)$/);
    const title = cleanInline(split ? split[1] : head).replace(/:$/, "");
    let first = split?.[4] ?? "";
    if (split && !split[2] && !split[3] && LOWER_START.test(first)) {
      // "**Title** és a ...", "**Title**, aki ...": the bold part starts a sentence that goes on, so the description
      // is the whole sentence, not a fragment starting mid-sentence
      first = `${split[1]}${/^[,;]/.test(first) ? "" : " "}${first}`;
    } else if (split) {
      // "**Pénzügyi vezető**, Kovács Anna ...": no leading comma (Ellenőr 10574 U1)
      first = capitalise(first.replace(/^[,;]\s*/, ""));
    }
    const rest = [first, ...sub].map(cleanInline).filter(Boolean);
    const cut = cutAtWord(title, TITLE_MAX);
    const left = clean(cut) === cut ? cut : cutAtWord(clean(title), TITLE_MAX);
    return { title: left === cut || left.length >= MIN_TITLE ? left : "", description: cutAtWord(clean(rest.join("\n"), title), DESCRIPTION_MAX) };
  }).filter((t) => t.title);
}
