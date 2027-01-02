// Figures in a plan that nobody gave it (card addebf0b, Ellenőr 15692): "kérj legalább két árajánlatot", while the call
// asks for three above net 200 000 Ft. A figure may stand in the plan only when it is in what the model was given, with
// the same unit: a headcount of 2 does not make "két árajánlat" true. First the model is asked again; what it still makes
// up is taken out here.

export const FIGURES_RULE =
  `Számot (darabszám, összeg, százalék, létszám, időtartam, dátum) csak akkor írj, ha fent szerepel, betűvel írva se találj ki. Ha nem tudod, hány darab vagy mennyi idő kell, a felhívásra hivatkozz: "kérj annyi árajánlatot, amennyit a felhívás előír". A lépések sorszáma maradhat.`;

export const figuresReminder = (figures: readonly string[]): string =>
  `Az előző változatodban olyan szám vagy határidő volt, ami nincs az adatok között: ${[...new Set(figures)].slice(0, 8).map((f) => `"${f}"`).join(', ')}. Írd meg újra ezek nélkül, és más számot se találj ki.`;

const ONES: Record<string, number> = { egy: 1, kettő: 2, két: 2, három: 3, négy: 4, öt: 5, hat: 6, hét: 7, nyolc: 8, kilenc: 9 };
const TENS: Record<string, number> = { tizen: 10, tíz: 10, huszon: 20, húsz: 20, harminc: 30, negyven: 40, ötven: 50, hatvan: 60, hetven: 70, nyolcvan: 80, kilencven: 90 };
const SMALL: Record<string, number> = { ...ONES, ...TENS, másfél: 1.5, fél: 0.5, tucatnyi: 12, tucat: 12 };
const LARGE: Record<string, number> = { ezer: 1e3, millió: 1e6, milliárd: 1e9 };
const longestFirst = (o: Record<string, number>): string => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const TOKEN = `${longestFirst(SMALL)}|száz|(?:${longestFirst(LARGE)})-?`;
/** "két", "huszonöt", "kétszázötvenmillió", "kétezer-ötszáz", "két és fél". It starts with a small one: in "5 millió" the word belongs to the 5. */
const NUMBER_WORD = `(?:${longestFirst(SMALL)}|száz)(?:${TOKEN})*(?:\\s+és\\s+fél)?`;
/** A number with a case ending stands for the thing itself: "legalább kettőt", "hármat". */
const ENDED: Record<string, number> = { kettőt: 2, hármat: 3, négyet: 4, ötöt: 5, hatot: 6, hetet: 7, nyolcat: 8, kilencet: 9, tízet: 10 };

function wordValue(word: string): number {
  let total = 0, now = 0;
  for (const [t] of word.toLocaleLowerCase('hu').matchAll(new RegExp(TOKEN, 'g'))) {
    const large = LARGE[t.replace('-', '')];
    if (large) [total, now] = [total + (now || 1) * large, 0];
    else now = t === 'száz' ? (now || 1) * 100 : now + SMALL[t];
  }
  return total + now;
}
const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const MONTH = MONTHS.join('|');

/**
 * A word that may stand between a number and the thing it counts: "három, egymástól független, írásos", "két piaci",
 * "két összehasonlítható". The ending of an adjective decides; a list of words let "két céges árajánlat" through (Ellenőr 15816).
 */
const BETWEEN = String.raw`(?:darab|db|egymástól|külön|jó|új|magyar|vagy\s+több|(?!(?:és|is|ki|mi|s)[\s,])\p{L}+(?:[isúűóő]|tt|rt|len|lan|űen|óan|ően))`;
const STEP = new RegExp(String.raw`^(?:,\s*)?${BETWEEN}(?:,\s*|\s+)`, 'iu');
/** Who an offer is asked from. Kept apart from the offers: two companies in the call do not make "két árajánlat" true. */
const SUPPLIER = String.raw`(?:(?:be)?szállító|gyártó|kivitelező|forgalmazó|kereskedő|ajánlattevő|vállalkozó|cég)(?!\p{L}*szer)`;
const UNITS: readonly [string, string][] = [
  ['szállító', SUPPLIER],
  ['ajánlat', String.raw`(?:ár)?ajánlat`],
  ['%', String.raw`%|százalék`],
  ['Ft', String.raw`(?:Ft|HUF|forint)(?!\p{L}{4})`],
  ['euró', String.raw`(?:euró|EUR(?!\p{L}))`],
  ['nap', String.raw`(?:munka)?nap(?!ló|tár|i(?!\p{L}))`],
  ['hét', String.raw`h[ée]t(?!\p{L}{5})`],
  ['hónap', String.raw`(?:hónap|havi(?!\p{L}))`],
  ['üzletiév', String.raw`üzleti\s+év`], // two closed years are not the two years of a project
  ['év', String.raw`év(?!\p{L}{4})`],
  ['fő', String.raw`(?:fő|főt|fős|fővel|alkalmazott\p{L}*|munkavállaló\p{L}*)(?!\p{L})`],
  ['db', String.raw`(?:darab|db|példány|referenci|partner|tag(?:ot|gal|ja|ból)?(?!\p{L}))`],
];
const UNIT_AT = UNITS.map(([unit, re]) => [unit, new RegExp(`^(?:${re})`, 'iu')] as const);
/** The nearest thing counted after a number: "30 napos érvényes ajánlat" is 30 days. */
function unitOf(after: string): string {
  let rest = after.replace(/^[\s-]+/, '');
  for (let words = 0; words <= 4; words++) {
    const unit = UNIT_AT.find(([, re]) => re.test(rest))?.[0];
    if (unit) return unit;
    const step = rest.match(STEP)?.[0].length;
    if (!step) return '';
    rest = rest.slice(step);
  }
  return '';
}

/** "GINOP_PLUSZ-1.1.5-24", "MAHOP Plusz 2.4.1", "(EU) 2021/1139": names, not figures. */
const CODE = /(?<![\p{L}\d])\p{Lu}{3,}[\p{L}_]*(?:[\s-]+Plusz)?[\s-]*\d[\d./A-Z-]*|\d{3,4}\/\d{3,4}/gu;
const DATE = new RegExp(String.raw`(?:(\d{4})\s*[.-]\s*)?(?:(\d{1,2})\s*[.-]\s*(\d{1,2})(?=\.|-[aáeéi]|\s*$|\s+\d{1,2}:)|(${MONTH})\p{L}*(?:\s+(\d{1,2})(?!\d))?)`, 'giu');
/** The plan's own parts and names with a number in them: "Az 5. lépésben", "Ipar 4.0", "24/7", "3D nyomtató". */
const NO_FIGURE = /(?<!\d)\d{1,2}\.\s*(?=(?:lépés|szakasz|fázis|ütem|feladat))|(?:ipar|industry)\s+4\.0|24\/7|(?<![\p{L}\d])[23]D(?!\p{L})/giu;
/** How often, and no length, unless a word of time follows: "negyedéves beszámoló", but "féléves futamidő". */
const HOW_OFTEN = /(?<!\p{L})(?:negyed|fél)éves(?!\p{L})(?!\s+(?:\p{L}+\s+)?(?:futam|idő|időszak|időtartam|határid|projekt|megvalósítás|fenntartás|türelmi|program|ütem|szakasz|haladék|moratórium))/giu;
const TIME = /(?<!\d)\d{1,2}:\d{2}(?!\d)/g;
/** 7 500 000 | 7.500.000 | 2,5 | 75 */
const NUMBER = /(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f.]\d{3})+(?!\d)|\d+(?:[.,]\d+)?/g;
const MULTIPLIER: readonly [RegExp, number][] = [[/^\s*(?:milliárd|mrd)\.?/i, 1e9], [/^\s*(?:millió|M(?=\s*Ft))/i, 1e6], [/^\s*(?:ezer|e(?=\s*Ft))/i, 1e3]];
const RANGE = /^\s*(?:Ft\s*)?(?:[-–]|és|vagy|(?:és\s+)?legfeljebb)\s*\d[\d \u00a0\u202f.,]*/;
/** Also in one word with its unit: "hároméves", "hathavi", "ötvenszázalékos". */
const SPELT = new RegExp(String.raw`(?<!\p{L})(?:${NUMBER_WORD})(?=$|[^\p{L}]|év|havi|hetes|nap|százalék|fős)`, 'giu');
const SPELT_ENDED = new RegExp(String.raw`(?<!\p{L})(?:${Object.keys(ENDED).join('|')})(?!\p{L})`, 'giu');
/** "két-három kivitelező": the unit of the first one is after the second. */
const SPELT_RANGE = new RegExp(String.raw`^\s*(?:[-–]|vagy)\s*(?:${NUMBER_WORD})(?!\p{L})`, 'iu');
/** "a hét első napján": a week, not seven. */
const THE_WEEK = /(?<!\p{L})(?:az?|e|jövő|múlt|minden|egész|egy)\s+$/iu;
/** "két részből áll", "két oldalról": the ending of FROM, but nobody is asked. */
const NOBODY = /^\s+(?:rész|oldal)/iu;
/** "küldd el két helyre", "két beszállítónak": who the offers are asked from, in another case than FROM reads. */
const PLACES = new RegExp(String.raw`^\s+(?:${BETWEEN}\s+){0,2}?hely(?:re|en|et|ről)?(?!\p{L})`, 'iu');
/** "a támogatás egyharmada", "a költségek fele" */
const SHARE = /(?<!\p{L})(?:(fel)(?:e|ét|ére|éig|ével)|(?:(egy|két|három|négy)(harmad|negyed|ötöd|tized)\p{L}{0,3}|(harmad|negyed|ötöd|tized)(?:a|e|át|ét|ára|ére|áig|éig)))(?!\p{L})/giu;
const SHARE_OF: Record<string, number> = { harmad: 3, negyed: 4, ötöd: 5, tized: 10 };
const MONEY = /támogatás|előleg|költség|összeg|önerő|saját|forrás|bevétel|ráfordítás|(?<!\p{L})(?:ár|díj)/iu;
/** "2027. I. negyedévében", "első negyedév"; without which one it is a length: "negyedéven belül". */
const QUARTER = /(?<!\p{L})(?:(első|második|harmadik|negyedik|utolsó|IV\.?|I{1,3}\.?|[1-4]\.)\s*)?negyedév(en|ben|ében|e|ig|éig|nyi|es)?(?!\p{L})/giu;
const QUARTER_NO: Record<string, number> = { első: 1, második: 2, harmadik: 3, negyedik: 4, utolsó: 4, i: 1, ii: 2, iii: 3, iv: 4 };
/** In a sentence about offers: "két helyről" counts who they are asked from, "az árajánlatok száma legalább 2" the offers. */
const FROM = /^(?:,?\s+\p{L}+){0,3}?\s+\p{L}+(?:[tr][óő]l|b[óő]l)(?!\p{L})/iu;
const COUNT_OF_OFFERS = /ajánlat\p{L}*\s+(?:\p{L}+\s+)?száma\s+(?:\p{L}+\s+)?$/iu;
function offerUnit(text: string, at: number, end: number): string {
  if (!/ajánlat/iu.test(around(text, at))) return '';
  return COUNT_OF_OFFERS.test(text.slice(0, at)) ? 'ajánlat' : FROM.test(text.slice(end)) ? 'szállító' : '';
}
/** The sentence around a place in a line. */
const around = (text: string, at: number): string => `${text.slice(0, at).split(/[.!?]\s+(?=\p{Lu})/u).pop()}${text.slice(at).split(/[.!?]\s+(?=\p{Lu})/u)[0]}`;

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
  let text = blank(blank(blank(line, CODE), NO_FIGURE), HOW_OFTEN);
  text = blank(text, QUARTER, (m) => {
    const which = m[1]?.toLocaleLowerCase('hu').replace('.', '');
    out.push({ keys: [which ? `quarter:${QUARTER_NO[which] ?? Number(which)}` : 'hónap3'], at: m.index!, end: m.index! + m[0].length });
  });
  text = blank(text, DATE, (m) => {
    const month = m[4] ? MONTHS.indexOf(m[4].toLocaleLowerCase('hu')) + 1 : Number(m[2]);
    const day = m[3] ?? m[5];
    out.push({ keys: [...(m[1] ? [`${Number(m[1])}`] : []), day ? `day:${month}-${Number(day)}` : `month:${month}`], at: m.index!, end: m.index! + m[0].length });
  });
  text = blank(text, TIME, (m) => out.push({ keys: [`time:${m[0]}`], at: m.index!, end: m.index! + m[0].length }));
  const add = (value: number, at: number, end: number) => {
    // "egy" and "1" are hardly ever a claim, but "egy éven belül" is
    if (value === 1 && !/^\s*(?:év|hónap)\p{L}*\s+(?:belül|alatt)/iu.test(text.slice(end))) return;
    const range = (text.slice(end).match(RANGE) ?? text.slice(end).match(SPELT_RANGE))?.[0].length ?? 0; // "7,5–94,4 millió Ft": the unit is after the second
    const near = text.slice(end), far = text.slice(end + range);
    const by = (MULTIPLIER.find(([re]) => re.test(near)) ?? MULTIPLIER.find(([re]) => range > 0 && re.test(far)));
    const rest = by && by[0].test(near) ? near.replace(by[0], '') : range > 0 && !unitOf(near) ? far.replace(by?.[0] ?? '', '') : near;
    out.push({ keys: [`${unitOf(rest) || offerUnit(text, at, end)}${Math.round(value * (by?.[1] ?? 1) * 100) / 100}`], at, end });
  };
  for (const m of text.matchAll(NUMBER)) {
    const grouped = /^\d{1,3}(?:[ \u00a0\u202f.]\d{3})+$/.test(m[0]);
    add(Number(grouped ? m[0].replace(/\D/g, '') : m[0].replace(',', '.')), m.index, m.index + m[0].length);
  }
  // Spelt out, a number is a figure only with its unit: "két részből áll" says nothing about the call. Where the sentence is
  // about offers, one that counts them or who is asked counts too: "két helyről kérj ajánlatot", "az ajánlatok száma legalább
  // kettő legyen". Any other ("a két fél írja alá") is no claim: taking those out cost whole ordinary sentences (Ellenőr 15845).
  for (const m of text.matchAll(SPELT)) {
    const end = m.index + m[0].length, after = text.slice(end), word = m[0].toLocaleLowerCase('hu');
    if (word === 'hét' && THE_WEEK.test(text.slice(0, m.index))) continue;
    const unit = unitOf(after) || unitOf(after.replace(SPELT_RANGE, '')) || (MULTIPLIER.some(([re]) => re.test(after)) ? '?' : '');
    if (unit) add(wordValue(word), m.index, end);
    else if (!['egy', 'fél'].includes(word) && !NOBODY.test(after) && /ajánlat/iu.test(around(text, m.index))) {
      const of = offerUnit(text, m.index, end) || (word === 'kettő' ? 'ajánlat' : '') || (PLACES.test(after) ? 'szállító' : '');
      if (of) out.push({ keys: [`${of}${wordValue(word)}`], at: m.index, end });
    }
  }
  for (const m of text.matchAll(SPELT_ENDED)) {
    if (/ajánlat/iu.test(around(text, m.index))) out.push({ keys: [`ajánlat${ENDED[m[0].toLocaleLowerCase('hu')]}`], at: m.index, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(SHARE)) {
    if (!MONEY.test(around(text, m.index))) continue;
    const share = m[1] ? 50 : (100 * (ONES[m[2]?.toLocaleLowerCase('hu')] ?? 1)) / SHARE_OF[(m[3] ?? m[4]).toLocaleLowerCase('hu')];
    out.push({ keys: [`%${Math.round(share * 100) / 100}`], at: m.index, end: m.index + m[0].length });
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
      const month = key.match(/^(?:day|month):(\d+)/)?.[1];
      if (month) given.add(`month:${month}`).add(`quarter:${Math.ceil(Number(month) / 3)}`);
      // the same length or count in other words: "24 hónap" and "két év"; three offers come from three suppliers
      const [, unit, n] = key.match(/^(nap|hét|hónap|üzletiév|év|ajánlat)([\d.]+)$/) ?? [];
      const other = { nap: ['hét', 1 / 7], hét: ['nap', 7], hónap: ['év', 1 / 12], év: ['hónap', 12], üzletiév: ['év', 1], ajánlat: ['szállító', 1] }[unit];
      if (other && Number.isInteger(Number(n) * Number(other[1]) * 2)) given.add(`${other[0]}${Number(n) * Number(other[1])}`);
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

const COUNT = String.raw`(?:(?:legalább|minimum|minimálisan|legfeljebb|maximum|kb\.|körülbelül)\s+)?(?:\d+|${NUMBER_WORD})(?:\s*(?:[-–]|vagy)\s*(?:\d+|${NUMBER_WORD}))?(?:\s+(?:darab|db|vagy\s+több))?,?\s+`;
const ADJECTIVES = String.raw`(?:${BETWEEN},?\s+){0,4}?`;
const OFFERS = new RegExp(String.raw`(?<!\p{L})(?:(az?)\s+)?${COUNT}(${ADJECTIVES}(?:ár)?ajánlat)(?!tevő|kér)(\p{L}*)(?=(\s+\p{L}+)?)`, 'giu');
const SUPPLIERS = new RegExp(String.raw`(?<!\p{L})(?<!(?<!\p{L})az?\s+)${COUNT}(${ADJECTIVES}${SUPPLIER})`, 'giu');
/** "ajánlatot" -> "ajánlatokat" */
const PLURAL: Record<string, string> = { ot: 'okat', ból: 'okból', ról: 'okról', tól: 'októl', nak: 'oknak', ban: 'okban', hoz: 'okhoz', on: 'okon', ra: 'okra', tal: 'okkal', ért: 'okért' };
/** A bold run that closes with a mark is the title of the step, whatever comes after it. */
const SENTENCE_END = /(?<=[.!?][*_"”)]{0,3})\s+(?=["„(*_]*\p{Lu})|(?<=[.!?:]\*\*:?)\s+/u;
const capital = (s: string): string => s.charAt(0).toLocaleUpperCase('hu') + s.slice(1);

/**
 * The plan without the made-up figures. "Kérj legalább két árajánlatot" keeps its sentence and loses the number, and so
 * does one that counts suppliers; what is in brackets goes alone; any other sentence with one goes, and a list item that has nothing left goes with its sub-points.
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
    const as = (all: string, rest: string): string => (/^\p{Lu}/u.test(all) ? capital(rest) : rest);
    const without = body
      .replace(OFFERS, (all, article: string | undefined, offer: string, ending: string, next = '') => {
        // ("elég": then the number was the point of the sentence)
        if (madeUp(all, given).length === 0 || /^\s+(?:elég|elegendő)/iu.test(next)) return all;
        if (!article) return as(all, `${offer}${ending === 'ot' ? 'okat' : ending}`);
        // "A három ajánlat közül" -> "Az ajánlatok közül"; the verb after a bare one is singular, so that sentence goes
        const plural = PLURAL[ending] ?? (ending === '' && /^\s+(?:közül|között|alapján|birtokában|után|mellé|mellett)(?!\p{L})/iu.test(next) ? 'ok' : null);
        return plural ? as(all, `${/^[aáeéiíoóöőuúüű]/iu.test(offer) ? 'az' : 'a'} ${offer}${plural}`) : all;
      })
      .replace(SUPPLIERS, (all, who: string) => (madeUp(all, given).length === 0 ? all : as(all, `több ${who}`)))
      // "**Második szakasz (6 hónap):**" keeps its title
      .replace(/\s*\([^()]*\)/g, (all) => (madeUp(all, given).length === 0 ? all : ''));
    const kept = without.split(SENTENCE_END).filter((s) => madeUp(s, given).length === 0).join(' ');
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
