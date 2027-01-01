// Figures in a plan that nobody gave it (card addebf0b, Ellenőr 15692): "kérj legalább két árajánlatot", while the call
// asks for three above net 200 000 Ft. A figure may stand in the plan only when it is in what the model was given, with
// the same unit: a headcount of 2 does not make "két árajánlat" true. First the model is asked again; what it still makes
// up is taken out here.

export const FIGURES_RULE =
  `Számot (darabszám, összeg, százalék, létszám, időtartam, dátum) csak akkor írj, ha fent szerepel, betűvel írva se találj ki. Ha nem tudod, hány darab vagy mennyi idő kell, a felhívásra hivatkozz: "kérj annyi árajánlatot, amennyit a felhívás előír". A lépések sorszáma maradhat.`;

export const figuresReminder = (figures: readonly string[]): string =>
  `Az előző változatodban olyan szám vagy határidő volt, ami nincs az adatok között: ${[...new Set(figures)].slice(0, 8).map((f) => `"${f}"`).join(', ')}. Írd meg újra ezek nélkül, és más számot se találj ki.`;

const WORD_VALUE: Record<string, number> = {
  két: 2, kettő: 2, három: 3, négy: 4, öt: 5, hat: 6, hét: 7, nyolc: 8, kilenc: 9, tíz: 10, tizenkét: 12, tizenkettő: 12, tizenöt: 15, húsz: 20, harminc: 30, hatvan: 60, kilencven: 90,
};
const NUMBER_WORD = Object.keys(WORD_VALUE).sort((a, b) => b.length - a.length).join('|');
const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const MONTH = MONTHS.join('|');

/** What may stand between a number and the thing it counts: "három, egymástól független, írásos árajánlat". */
const BETWEEN = String.raw`(?:,?\s*(?:darab|db|egymástól|független|különböző|írásos|írásbeli|érvényes|lezárt|teljes|üzleti|naptári))*[\s-]*`;
const UNITS: readonly [string, string][] = [
  ['ajánlat', String.raw`(?:ár)?ajánlat`],
  ['%', String.raw`%|százalék`],
  ['Ft', String.raw`(?:Ft|HUF|forint)(?!\p{L}{4})`],
  ['nap', String.raw`(?:munka)?nap(?!ló|tár|i(?!\p{L}))`],
  ['hét', String.raw`h[ée]t(?!\p{L}{5})`],
  ['hónap', String.raw`hónap`],
  ['év', String.raw`év(?!\p{L}{4})`],
  ['fő', String.raw`(?:fő|főt|fős|fővel|alkalmazott\p{L}*|munkavállaló\p{L}*)(?!\p{L})`],
  ['db', String.raw`(?:darab|db|példány|referenci|partner|tag(?:ot|gal|ja|ból)?(?!\p{L}))`],
];
const UNIT_AFTER = UNITS.map(([unit, re]) => [unit, new RegExp(`^${BETWEEN}(?:${re})`, 'iu')] as const);
const unitOf = (after: string): string => UNIT_AFTER.find(([, re]) => re.test(after))?.[0] ?? '';

/** "GINOP_PLUSZ-1.1.5-24", "MAHOP Plusz 2.4.1", "(EU) 2021/1139": names, not figures. */
const CODE = /(?<![\p{L}\d])\p{Lu}{3,}[\p{L}_]*(?:[\s-]+Plusz)?[\s-]*\d[\d./A-Z-]*|\d{3,4}\/\d{3,4}/gu;
const DATE = new RegExp(String.raw`(?:(\d{4})\s*[.-]\s*)?(?:(\d{1,2})\s*[.-]\s*(\d{1,2})(?=\.|-[aáeéi]|\s*$|\s+\d{1,2}:)|(${MONTH})\p{L}*(?:\s+(\d{1,2})(?!\d))?)`, 'giu');
const TIME = /(?<!\d)\d{1,2}:\d{2}(?!\d)/g;
/** 7 500 000 | 7.500.000 | 2,5 | 75 */
const NUMBER = /(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?!\d)|\d+(?:[.,]\d+)?/g;
const MULTIPLIER: readonly [RegExp, number][] = [[/^\s*(?:milliárd|mrd)\.?/i, 1e9], [/^\s*(?:millió|M(?=\s*Ft))/i, 1e6], [/^\s*(?:ezer|e(?=\s*Ft))/i, 1e3]];
const RANGE = /^\s*(?:Ft\s*)?(?:[-–]|és|vagy|(?:és\s+)?legfeljebb)\s*\d[\d \u00a0\u202f.,]*/;
const SPELT = new RegExp(String.raw`(?<!\p{L})(?:${NUMBER_WORD})(?!\p{L})`, 'giu');

interface Figure { keys: string[]; at: number; end: number }

const blank = (text: string, re: RegExp, seen?: (m: RegExpMatchArray) => void): string =>
  text.replace(re, (...a) => {
    const groups = a.slice(0, a.findIndex((x) => typeof x === 'number'));
    seen?.(Object.assign(groups, { index: a[groups.length] as number }) as unknown as RegExpMatchArray);
    return ' '.repeat(groups[0].length);
  });

/** Every figure of a line. `keys`: all of them have to be given. */
function figuresOf(line: string): Figure[] {
  const out: Figure[] = [];
  let text = blank(line, CODE);
  text = blank(text, DATE, (m) => {
    const month = m[4] ? MONTHS.indexOf(m[4].toLocaleLowerCase('hu')) + 1 : Number(m[2]);
    const day = m[3] ?? m[5];
    out.push({ keys: [...(m[1] ? [`${Number(m[1])}`] : []), day ? `day:${month}-${Number(day)}` : `month:${month}`], at: m.index!, end: m.index! + m[0].length });
  });
  text = blank(text, TIME, (m) => out.push({ keys: [`time:${m[0]}`], at: m.index!, end: m.index! + m[0].length }));
  const add = (value: number, at: number, end: number) => {
    if (value === 1) return; // "egy" and "1" are hardly ever a claim
    const range = text.slice(end).match(RANGE)?.[0].length ?? 0; // "7,5–94,4 millió Ft": the unit is after the second
    const near = text.slice(end), far = text.slice(end + range);
    const by = (MULTIPLIER.find(([re]) => re.test(near)) ?? MULTIPLIER.find(([re]) => range > 0 && re.test(far)));
    const rest = by && by[0].test(near) ? near.replace(by[0], '') : range > 0 && !unitOf(near) ? far.replace(by?.[0] ?? '', '') : near;
    out.push({ keys: [`${unitOf(rest)}${Math.round(value * (by?.[1] ?? 1) * 100) / 100}`], at, end });
  };
  for (const m of text.matchAll(NUMBER)) {
    const grouped = /^\d{1,3}(?:[ \u00a0\u202f.]\d{3})+$/.test(m[0]);
    add(Number(grouped ? m[0].replace(/\D/g, '') : m[0].replace(',', '.')), m.index, m.index + m[0].length);
  }
  // Spelt out, a number is a figure only with its unit: "két részből áll" says nothing about the call.
  for (const m of text.matchAll(SPELT)) {
    const end = m.index + m[0].length;
    if (unitOf(text.slice(end))) add(WORD_VALUE[m[0].toLocaleLowerCase('hu')], m.index, end);
  }
  return out;
}

/** What the plan may say: the figures it was given, and for a percentage the rest up to 100 (75% support, 25% own). */
export function givenFigures(source: string): Set<string> {
  const given = new Set<string>();
  for (const line of source.split('\n')) {
    for (const key of figuresOf(line).flatMap((f) => f.keys)) {
      given.add(key);
      given.add(key.replace(/^[^\d:]+(?=\d)/, '')); // the same number without a unit
      if (key.startsWith('%')) given.add(`%${Math.round((100 - Number(key.slice(1))) * 100) / 100}`);
      if (key.startsWith('day:')) given.add(`month:${key.slice(4).split('-')[0]}`);
    }
  }
  return given;
}

/**
 * A step's own pace ("Időzítés: 2 hét", "Határidő: a beadási határidő előtt 3 héttel") is our suggestion, and the
 * step's due date is read from it (due-date.ts). A calendar date in it has to be a given one.
 */
const PACE = /^[\s*_>-]*(?:\d+[.)]\s*)?(?:határid[őo]\p{L}*|időzítés|ütemezés)[\s*_]*:/iu;
const PACE_UNIT = /^(?:nap|hét|hónap)\d/;

const madeUp = (text: string, given: ReadonlySet<string>): Figure[] => {
  const pace = PACE.test(text);
  return figuresOf(text).filter((f) => f.keys.some((k) => !given.has(k)) && !(pace && f.keys.every((k) => PACE_UNIT.test(k))));
};

/** The mark of a list item, a heading or a quote: a step's own number is not a figure. */
const MARK = /^\s*(?:(?:[-*+]|#{1,6}|>)\s+)*(?:\*\*)?(?:\d{1,2}[.)](?=[\s*])\s*)?/;

/** The made-up figures, each with the words after it, for the reminder. */
export function inventedFigures(text: string, given: ReadonlySet<string>): string[] {
  return text.split('\n').flatMap((line) => {
    const body = line.replace(MARK, '');
    return madeUp(body, given).map((f) => `${body.slice(f.at, f.end)}${body.slice(f.end).match(/^[\s.%]*(?:\p{L}+(?:\s+\p{L}+)?)?/u)?.[0] ?? ''}`.trim());
  });
}

const OFFERS = new RegExp(
  String.raw`(?<!\p{L})(?:(?:legalább|minimum|minimálisan|legfeljebb|maximum|kb\.|körülbelül)\s+)?(?:\d+|${NUMBER_WORD})(?:\s*[-–]\s*(?:\d+|${NUMBER_WORD}))?(?:\s+(?:darab|db))?,?\s+((?:(?:egymástól|független|különböző|írásos|írásbeli|érvényes),?\s+)*(?:ár)?ajánlat)(\p{L}*)`,
  'giu',
);
/** A bold run that closes with a mark is the title of the step, whatever comes after it. */
const SENTENCE_END = /(?<=[.!?][*_"”)]{0,3})\s+(?=["„(*_]*\p{Lu})|(?<=[.!?:]\*\*:?)\s+/u;
const capital = (s: string): string => s.charAt(0).toLocaleUpperCase('hu') + s.slice(1);

/**
 * The plan without the made-up figures. "Kérj legalább két árajánlatot" keeps its sentence and loses the number; any
 * other sentence with one goes, and a list item that has nothing left goes with its sub-points.
 */
export function withoutInventedFigures(text: string, given: ReadonlySet<string>): string {
  const out: string[] = [];
  let under: number | null = null; // the indentation of a list item that is gone
  const lines = text.split('\n');
  for (const [i, line] of lines.entries()) {
    const indent = line.search(/\S/);
    if (under !== null && indent > under) continue;
    if (indent >= 0) under = null;
    const at = line.match(MARK)![0].length;
    const body = line.slice(at);
    if (madeUp(body, given).length === 0) {
      out.push(line);
      continue;
    }
    const offers = body.replace(OFFERS, (all, offer: string, ending: string) => {
      if (madeUp(all, given).length === 0) return all;
      const plural = `${offer}${ending === 'ot' ? 'okat' : ending}`;
      return /^\p{Lu}/u.test(all) ? capital(plural) : plural;
    });
    const kept = offers.split(SENTENCE_END).filter((s) => madeUp(s, given).length === 0).join(' ');
    // "Határidő:" with nothing after it and nothing under it
    const bareLabel = /^[^.!?:]*:[\s*_]*$/.test(kept) && (lines[i + 1] ?? '').search(/\S/) <= indent;
    if (bareLabel || !/\p{L}/u.test(kept)) {
      if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) under = indent;
      continue;
    }
    const left = line.slice(0, at) + kept;
    // a bold run that lost one of its ends
    out.push((left.match(/\*\*/g) ?? []).length % 2 === 0 ? left : left.replaceAll('**', ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
