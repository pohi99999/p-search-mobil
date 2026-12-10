// The chat bubble shows line breaks and bold, so a markdown table stood there as raw | signs (Marveen 11541).

const ROW = /^\s*\|.*\|\s*$/;
const RULE = /^[\s|:-]*-[\s|:-]*$/;
const cellsOf = (row: string): string[] => row.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.replaceAll('\\|', '|').trim());
const unbold = (s: string): string => s.replaceAll('**', '');

function listOf(rows: string[]): string[] {
  const titled = rows.length > 1 && RULE.test(rows[1]);
  const head = titled ? cellsOf(rows[0]).map(unbold) : [];
  const data = rows.slice(titled ? 2 : 0).filter((r) => !RULE.test(r)).map(cellsOf);
  return data.flatMap(([name, ...rest]) => {
    // Two columns need no heading: "- **Önerő:** 30%". More do: "- **Létszám:** a kiírásban: 3 fő; a cégnél: 4 fő".
    const values = rest.map((v, i) => (v && rest.length > 1 && head[i + 1] ? `${head[i + 1]}: ${v}` : v)).filter(Boolean).join('; ');
    if (!name) return values ? [`- ${values}`] : [];
    return [values ? `- **${unbold(name).replace(/:$/, '')}:** ${values}` : `- ${name}`];
  });
}

/** The text with every markdown table as a list, one line for a row; the rest is not touched. */
export function tablesToLines(text: string): string {
  const out: string[] = [];
  let rows: string[] = [];
  for (const line of [...text.split('\n'), null]) {
    if (line !== null && ROW.test(line)) {
      rows.push(line);
      continue;
    }
    out.push(...listOf(rows));
    rows = [];
    if (line !== null) out.push(line);
  }
  return out.join('\n');
}
