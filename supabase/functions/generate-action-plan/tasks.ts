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

/**
 * The first MAX_TASKS steps of the "Következő lépések" section, with their sub-points as description.
 *
 * The section ends at a markdown heading of the same or a higher level, or, when the section's own title is a bold
 * pseudo-heading ("**3. Következő lépések**"), at any heading or the next "**4. ...**". A deeper heading inside it
 * ("### A) Pályázati teendők") is a group label, not the end: Claude groups the steps this way (P-Search round 12-05,
 * all three programme types gave 0 tasks and the plan got only the fallback task). Under a markdown section title a
 * "**1. Title**" line is a step and the bullets after it are its sub-points.
 */
export function extractNextSteps(markdown: string): PlanTask[] {
  const lines = stripMarkdownFence(markdown).split("\n");
  const start = lines.findIndex((l) => NEXT_STEPS.test(l));
  if (start < 0) return [];
  const level = lines[start].match(MD_HEADING)?.[1].length ?? 0; // 0: a bold pseudo-heading

  const items: { head: string; sub: string[] }[] = [];
  let current: { head: string; sub: string[] } | null = null;
  let boldSteps = false; // the steps of this group are "**N. Title**" lines; their bullets are sub-points
  for (const line of lines.slice(start + 1)) {
    if (RULE.test(line)) continue;
    const h = line.match(MD_HEADING);
    if (h) {
      if (level === 0 || h[1].length <= level) break;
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
