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
const BOLD_NUMBERED = /^\s*\*\*\s*\d+[.)]\s*(.+?)\s*\*\*:?\s*(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** A list item; a task-list box ("- [ ] ") is not part of the text. */
const ITEM = /^(\s*)(?:\d+[.)]|[*-])\s+(?:\[[ xX]\]\s+)?(.+)$/;
const ITEM_MARK = /^(?:\d+[.)]|[*-])\s+(?:\[[ xX]\]\s+)?/;
/** A numbered heading text that is a step itself: "1. lépés: Title", "2. Title", "Lépés 3 - Title". */
const STEP_HEADING = /^(?:\d+[.)]\s*(?:lépés|step)?|(?:lépés|step)\s*\d+[.)]?)\s*[:.–-]?\s*/i;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TASK_COLUMN = /feladat|teendő|tevékenység|task/i;
const STEP_COLUMN = /lépés|step/i;
const DUE_COLUMN = /határidő|deadline|mikor|időpont|ütemezés/i;
const tableCells = (line: string): string[] => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/**
 * The first MAX_TASKS steps of the "Következő lépések" section, with their sub-points as description.
 *
 * The section ends at a markdown heading of the same or a higher level, or, when the section's own title is a bold
 * pseudo-heading ("**3. Következő lépések**"), at any heading or the next "**4. ...**". A deeper heading inside it
 * ("### A) Pályázati teendők") is a group label, not the end: Claude groups the steps this way (P-Search round 12-05,
 * all three programme types gave 0 tasks and the plan got only the fallback task). Under a markdown section title a
 * "**1. Title**" line is a step and the bullets after it are its sub-points; so is a numbered deeper heading
 * ("### 1. lépés: Title"). A table that opens the section ("| # | Feladat | Határidő |") gives one step per row: the
 * task column is the title, the deadline column goes into the description (both shapes seen live on 12-05).
 */
export function extractNextSteps(markdown: string): PlanTask[] {
  const lines = stripMarkdownFence(markdown).split("\n");
  const start = lines.findIndex((l) => NEXT_STEPS.test(l));
  if (start < 0) return [];
  const level = lines[start].match(MD_HEADING)?.[1].length ?? 0; // 0: a bold pseudo-heading

  const items: { head: string; sub: string[] }[] = [];
  let current: { head: string; sub: string[] } | null = null;
  let boldSteps = false; // the steps of this group are "**N. Title**" lines or numbered headings; bullets are sub-points
  let table: { task: number; due: number } | null = null; // the step table being read
  let tableHeader = false; // the next table row is a header
  for (const line of lines.slice(start + 1)) {
    if (TABLE_ROW.test(line)) {
      const cells = tableCells(line);
      if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // the |---|---| row
      if (!table && !tableHeader) {
        // only a table that opens the section holds the steps; a summary table after the steps is not read
        if (items.length) continue;
        tableHeader = true;
        // "Feladat" before "Lépés": in "| Lépés | Feladat |" the first column is only the number
        const task = [TASK_COLUMN, STEP_COLUMN].map((re) => cells.findIndex((c) => re.test(c))).find((i) => i >= 0) ?? -1;
        table = { task, due: cells.findIndex((c) => DUE_COLUMN.test(c)) };
        continue;
      }
      if (!table) continue;
      const col = table.task >= 0 ? table.task : cells.reduce((best, c, i) => (c.length > cells[best].length ? i : best), 0);
      const text = cleanInline(cells[col] ?? "");
      if (!text) continue;
      const due = table.due >= 0 ? cleanInline(cells[table.due] ?? "") : "";
      items.push({ head: text, sub: [text.length > TITLE_MAX ? text : "", due ? `Határidő: ${due}` : ""].filter(Boolean) });
      current = null;
      continue;
    }
    if (table && line.trim()) table = null; // the table ended
    tableHeader = false;
    if (RULE.test(line)) continue;
    const h = line.match(MD_HEADING);
    if (h) {
      if (level === 0 || h[1].length <= level) break;
      const text = cleanInline(line.replace(/^\s*#+\s+/, ""));
      if (STEP_HEADING.test(text)) {
        // "### 1. lépés: Title": the heading is the step, the bullets under it are its sub-points
        current = { head: text.replace(STEP_HEADING, "").trim() || text, sub: [] };
        items.push(current);
        boldSteps = true;
        continue;
      }
      current = null;
      boldSteps = false;
      continue;
    }
    const b = line.match(BOLD_NUMBERED);
    if (b) {
      if (level === 0) break;
      current = { head: `**${b[1]}**${b[2] ? ` ${b[2]}` : ""}`, sub: [] };
      items.push(current);
      boldSteps = true;
      continue;
    }
    const m = line.match(ITEM);
    if (m && m[1].length < 2 && !boldSteps) {
      current = { head: m[2], sub: [] };
      items.push(current);
    } else if (current && line.trim()) {
      current.sub.push(line.trim().replace(ITEM_MARK, ""));
    }
  }

  return items.slice(0, MAX_TASKS).map(({ head, sub }) => {
    // "**Title:** text" -> title + the text as the first line of the description
    const split = head.match(/^\*\*(.+?):?\*\*:?\s*(.*)$/);
    const title = cleanInline(split ? split[1] : head).replace(/:$/, "");
    const rest = [split?.[2] ?? "", ...sub].map(cleanInline).filter(Boolean);
    return { title: cutAtWord(title, TITLE_MAX), description: cutAtWord(rest.join("\n"), DESCRIPTION_MAX) };
  });
}
