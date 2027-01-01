// What the model must not say about a company and a call, and how it is taken out of its text (Marveen 11376, 11443).
// The app never promises that a company may apply or that a condition is fine, and it says that a call has no such
// condition only when the rules we read say so. A word list cannot cover every phrasing: the first layer is the app's
// own sentence in front of the chat's answer (chat-reply.ts) and in the first task of the plan.
import type { EligibilityCondition } from './eligibility.ts';
import type { GrantAnswer } from './eligibility-answer.ts';

const TOPICS: Record<EligibilityCondition, RegExp> = {
  headcount: /létszám|alkalmazott|foglalkoztatott|munkavállaló/iu,
  closed_years: /lezárt\s+(?:teljes\s+)?(?:üzleti\s+)?év/iu,
  location: /megvalósítás\p{L}*\s+hely|helyszín|megy[eé]|régió|székhely|telephely/iu,
  size: /cégméret|vállalkozás\p{L}*\s+méret|méretkategóri|kkv/iu,
  legal_form: /cégform|(?:vállalkozási|gazdálkodási|jogi)\s+form/iu,
  revenue: /árbevétel/iu,
  operating_result: /üzemi\s+(?:\p{L}+\s+)?eredmény/iu,
  equity: /saját\s+tők/iu,
};
const topicsOf = (s: string): EligibilityCondition[] => (Object.keys(TOPICS) as EligibilityCondition[]).filter((c) => TOPICS[c].test(s));

const ABOUT = /jogosult|kizár|küszöb|megfelel(?!ő)|indulhat|pályázhat|beadhat|adhat\p{L}*\s+be(?!\p{L})/iu;
/** The text is about a condition or about who may apply. "Feltétel" alone counts in a question only: an answer has others. */
export const aboutConditions = (text: string, question = false): boolean =>
  ABOUT.test(text) || topicsOf(text).length > 0 || (question && /feltétel|esély/iu.test(text));

// "aláírásra jogosult", "cégjegyzésre jogosult" is about a person, and "jogosult-e" is a question.
const CLAIM = new RegExp(
  [
    String.raw`(?<!\p{L})(?:(?<!(?:aláírásra|cégjegyzésre|képvisel\p{L}*)\s)jogosult(?:ak|nak|ként)?(?!\p{L}|-e)`,
    String.raw`megfelel(?:sz|tél|tetek)(?!\p{L}|-e)`,
    String.raw`(?:cég(?:ed|etek)?|vállalkozás(?:od|otok)?)\s[^.!?\n]{0,60}megfelel(?!\p{L}|-e)`,
    String.raw`eleget\s+tesz(?:el|tek)(?!\p{L}|-e)|feltétel(?:ek)?\s+(?:is\s+)?(?:adott(?:ak)?|teljesül(?:nek)?)(?!\p{L}|-e)`,
    String.raw`(?:alkalmas|támogatható)\s+vagy(?!\p{L}|-e)|nem\s+lát(?:ok|unk)\s+(?:\S+\s+){0,2}?kizáró\s+okot`,
    String.raw`teljesíted\s[^.!?\n]{0,60}(?:feltétel|követelmény|küszöb|kritérium|létszám|árbevétel)`,
    String.raw`van\s+jogosultság(?:od|otok)(?!\p{L})|jogosultság(?:od|otok)\s+(?:meg)?van(?!\p{L}|-e)`,
    String.raw`nincs(?:en)?\s+(?:\S+\s+){0,3}?(?:kizáró\s+ok(?:od|otok|a)?|akadály(?:a|od|otok)?)(?!\p{L}|-e))`,
  ].join('|'),
  'iu',
);

// "You may apply". Not a promise when the sentence asks ("milyen pályázaton indulhatsz") or restricts ("csak alacsony
// eredménnyel pályázhatsz" is our own sentence about DIMOP 1.2.3).
const MAY = /(?<!\p{L})(?:(?:pályázhat|indulhat)(?:sz|tok)|részt\s+vehet(?:sz|tek)|tudsz\s+(?:pályázni|indulni)|cég(?:ed|etek)?\s[^.!?\n]{0,60}(?:pályázhat|indulhat))(?!\p{L}|-e)/iu;
const SUBMIT = /(?<!\p{L})(?:be(?:ad|nyújt)hat(?:od|játok)|(?:ad|nyújt)hat(?:od|játok)\s+be|be\s+tud(?:od|játok)\s+(?:adni|nyújtani))(?!\p{L}|-e)/iu;
const ASKS_OR_LIMITS = /(?<!\p{L})(?:csak|kizárólag|milyen|melyik|mely|hogyan|hol|mire)(?!\p{L})/iu;
/** "2027. 05. 03-ig beadhatod": the closing, which is true for every company that is not ruled out. */
const DATED = /\d\.?-?(?:j?[áé]?ig|j?[áé]?t[óő]l|j?[áé]n)(?!\p{L})/iu;

// "A létszámod megfelelő", "az árbevétel nem akadály", "Létszám: rendben".
const NOT = String.raw`(?<!(?<!\p{L})(?:nem|sem)\s)(?<!\p{L})`;
const FINE = new RegExp(
  String.raw`${NOT}(?:rendben\s+va(?:n|nnak|gy|gytok)|teljesül(?:nek)?|teljesíti)(?!\p{L}|-e)|(?<!\p{L})nem\s+(?:lehet\s+|jelent\s+)?(?:akadály|kizáró|problém[aá]|gond)|(?<!\p{L})(?:nincs|nem\s+lesz)\s+(?:vele\s+)?(?:gond|probléma)(?!\p{L})`,
  'iu',
);
const ENOUGH = new RegExp(String.raw`${NOT}(?:megfelelő(?:ek)?|megfelel(?:nek)?|elegendő(?:ek)?|elég|eléri(?:k)?|meghaladja|rendben|oké)(?!\p{L}|-e)|[✅✔✓☑🟢👍]`, 'iu');
const OWN =
  /(?:létszám(?:od|otok|a)|árbevétel(?:ed|etek|e)|tőké(?:d|tek|je)|eredmény(?:ed|etek|e)|méret(?:ed|etek|e)|formá(?:d|tok|ja)|(?:szék|telep)hely(?:ed|etek|e)|helyszín(?:ed|etek|e)|év(?:ed|etek|e))(?!\p{L})/iu;
/** "A 4 fős létszám elegendő", "az árbevétel is elég": the word right before the judgement. */
const BARE_OWN = /(?:létszám|árbevétel|tőke|eredmény|méret|forma|hely)\s+(?:is\s+|már\s+)*(?:megfelelő|megfelel|elegendő|elég|rendben|oké)(?!\p{L}|-e)/iu;
/** "Létszám: ...", "**Éves árbevétel** - ..." */
const LABEL = /^[^:–-]{0,40}(?::|\s(?:[–-]|=>?)\s)/u;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TICK = /[✅✔✓☑🟢👍]\uFE0F?/gu;
/** A label that only names the condition, a figure after it or not: "Átlagos létszám", "Árbevétel (60 M Ft)"; not "Létszám igazolása". */
const BARE_LABEL =
  /^(?:[^.!?:(,|]{0,40}\s)?\p{L}*(?:létszám|alkalmazottak|árbevétel|eredmény|tőke|méret|kategória|forma|hely(?:e|szín)?|megye|régió|év(?:ek)?|(?:alkalmazottak|foglalkoztatottak|munkavállalók|évek)\s+száma|kkv(?:[\s-]+státusz)?)(?:(?:\s*[:(,]|\s+[–-]\s|\s+\d).*)?$/iu;
/** The short names of a condition that are too common to be one inside a sentence. */
const SHORT_LABEL = /^(?:tőke|eredmény|működési\s+idő|(?:a\s+)?cég(?:ed)?\s+kora)$/iu;
const namesCondition = (s: string): boolean => SHORT_LABEL.test(s) || (BARE_LABEL.test(s) && topicsOf(s).length > 0);
/** A cell that is nothing but a judgement: "megfelelő", "Rendben (4 fő)". */
const JUDGED = /^(?:rendben(?:\s+van)?|oké?|megfelel(?:ő|t)?|elegendő|elég|teljesül(?:t)?|teljesíti|teljesítve|eléri|meghaladja)(?:\s*[(,;–-].*)?$/iu;
/** "| Létszám | 4 fő | megfelelő |", "| Árbevétel | ✅ |", "✅ Létszám" */
function tickedOff(s: string): boolean {
  const ticked = (c: string) => c.search(TICK) >= 0;
  const words = (c: string) => c.replace(TICK, '').trim().replace(/[.!]+$/, '');
  if (!TABLE_ROW.test(s)) return ticked(s) && namesCondition(words(s));
  const cells = s.split('|').map((c) => c.trim()).filter(Boolean);
  return cells.some((c) => namesCondition(words(c))) && cells.some((c) => ticked(c) || JUDGED.test(words(c)));
}

/** "Ha az árbevételed eléri a ...", "ellenőrizd, hogy a létszámod megfelelő": no claim. */
const CONDITIONAL = /(?<!\p{L})(?:ha|amint|amikor|amíg|mihelyt)(?!\p{L})|(?<!\p{L})(?:ellenőriz|néz|győződ|ügyel|figyel|igazol|gondoskod)\p{L}*[^.!?]*\shogy(?!\p{L})/iu;

// "Nincs árbevételi küszöb", "a felhívás nem szab létszámfeltételt", "bármekkora árbevétellel".
const NOUN = String.raw`\p{L}*(?:küszöb|feltétel|követelmény|előírás|korlát|minimum|elvárás|kritérium|megkötés)(?:ek|ok)?(?:e|a|ja|ei|ai)?(?!\p{L}|-e)`;
const NO_RULE = new RegExp(
  [
    String.raw`(?<!\p{L})nincs(?:en|enek)?\s+(?!meg(?!\p{L})|teljesít|ellenőriz|kitölt)(?:\S+\s+){0,5}?${NOUN}`,
    String.raw`${NOUN}\s+(?:\S+\s+){0,3}?nincs(?:en|enek)?(?!\p{L}|-e|\s+(?:meg|teljesít|ellenőriz|kitölt))`,
    String.raw`(?<!\p{L})nem\s+(?:szab|ír|köt|támaszt|kér|vár|határoz|számít)(?:nak|nek)?(?!\p{L})`,
    String.raw`(?:küszöb|feltétel|követelmény|előírás|korlát|minim)\p{L}*\s[^.!?]*nem\s+szerepel|nem\s+(?:tartalmaz|szerepel)\s[^.!?]*(?:küszöb|feltétel|követelmény|előírás|korlát|minim)`,
    String.raw`(?:létszám|árbevétel|méret)(?:tól|től)\s+függetlenül`,
    String.raw`(?<!\p{L})(?:bármekkora|bármilyen|tetszőleges|mindegy)(?!\p{L})`,
  ].join('|'),
  'iu',
);
/** The same without naming the condition: "Nincs ilyen feltétel." */
const NO_RULE_BARE = new RegExp(
  String.raw`(?<!\p{L})(?:nincs(?:en|enek)?|nem\s+(?:szab|ír\s+elő|köt\s+ki|támaszt|tartalmaz))\s+(?:(?:ilyen|további|más|egyéb|külön|semmilyen|jogosultsági)\s+)*(?:küszöb|feltétel|követelmény|korlát|megkötés|kritérium)(?:ek)?(?:e|t|et|ot|öt)?(?!\p{L})`,
  'iu',
);

/** The letters and figures of a sentence, without markup. */
const bare = (s: string): string => s.replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim().replace(/[.!?:]+$/, '').toLowerCase();

function claims(sentence: string, a: GrantAnswer | null): boolean {
  const s = sentence.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const own = a ? [...a.checks, ...a.results.map((r) => r.derivedNote ?? '')].map(bare) : [];
  const b = bare(s);
  if (b.length > 0 && own.some((o) => o.includes(b))) return false; // our own sentence, quoted
  if (CLAIM.test(s)) return true;
  if (/\?["”)]*$/.test(s)) return false;
  if (!ASKS_OR_LIMITS.test(s)) {
    if (MAY.test(s)) return true;
    if (SUBMIT.test(s) && (a?.verdict === 'excluded' || !DATED.test(s))) return true;
  }
  if (!CONDITIONAL.test(s) && tickedOff(s)) return true;
  const topics = topicsOf(s);
  if (topics.length === 0) return a !== null && NO_RULE_BARE.test(s);
  if (!CONDITIONAL.test(s) && (FINE.test(s) || (ENOUGH.test(s) && (OWN.test(s) || BARE_OWN.test(s) || LABEL.test(s))))) return true;
  return NO_RULE.test(s) && !topics.every((c) => a?.results.some((r) => r.condition === c && r.answer === 'no_condition'));
}

const SENTENCE_END = /(?<=[.!?][*_"”)]{0,3})\s+(?=["„(*_]*\p{Lu})/u;

/** The text says that the company may apply or that a condition is fine or absent. `a` null: no call is discussed. */
export const claimsEligibility = (text: string, a: GrantAnswer | null = null): boolean =>
  text.split('\n').some((line) => (TABLE_ROW.test(line) ? [line] : line.split(SENTENCE_END)).some((s) => claims(s, a)));

export const CLAIM_REMINDER =
  'Az előző változatod azt állította, hogy a cég jogosult, megfelel egy feltételnek, vagy hogy egy feltétel nincs a kiírásban. Ilyet ne írj, és a jogosultsági ellenőrzés eredményének ne mondj ellent.';

/** In the reason of a match these are about a condition wherever they stand; a place or the size can be the goal itself. */
const ALWAYS_CONDITION: readonly EligibilityCondition[] = ['headcount', 'closed_years', 'revenue', 'operating_result', 'equity', 'legal_form'];
const CONDITION_WORD = /jogosult|kizár(?!ólag)|küszöb|feltétel|(?<!\p{L})tőkehelyzet|működési\s+(?:idő|múlt)|év(?:es|e|nyi)?\s+(?:óta\s+)?működ|cég\p{L}*\s+méret/iu;
/** "nincs igazolva", "ellenőrizni kell", "hiányzik", "bizonytalan": a verdict on the company's data. */
const UNSURE = /igazol(?:t(?!\p{L}|s)|va|ni|ás|atlan|ható)|(?<![\p{L}-])ellenőr(?:iz|zés)|tisztáz|hiányz(?:ik|anak)|hiányoz|(?:nincs|nem\s+(?:lett|volt))\s+megadva|ismeretlen|nem\s+(?:ismert|derül\s+ki|tudni|tudjuk)|bizonytalan|kérdéses/iu;
const JUDGES = /megfelel|elegendő|teljesül|teljesít|kockázat|előny|hátrány|alapján|miatt/iu;

/**
 * The reason of a match without its sentences about the conditions of the call, for a call whose conditions the quick
 * check answers from the same profile: two texts on one page must not say two things (card addebf0b: "nincs igazolva"
 * beside sixteen closed years). A sentence that leans on one of these goes with it. '' when nothing is left.
 */
export function withoutConditions(text: string): string {
  let cut = false;
  return text.split(/\n+/).flatMap((line) => line.split(SENTENCE_END)).filter((s) => {
    const topics = topicsOf(s);
    cut = CONDITION_WORD.test(s) || UNSURE.test(s) || topics.some((c) => ALWAYS_CONDITION.includes(c)) || (topics.length > 0 && JUDGES.test(s)) || (cut && LEANS.test(s));
    return !cut;
  }).join(' ').trim();
}

const LINE = /^(\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s*)?)(.*)$/;
/** A sentence that leans on the one before it. */
const LEANS = /^["„(*_]*(?:ezért|így|tehát|emiatt|de|viszont|azonban|ugyanakkor|emellett|ráadásul|továbbá|szintén|ez|ezzel|ennek)(?!\p{L})/iu;
/** What a sentence says about "it": a verdict, or that the call has nothing about it. */
const VERDICT = String.raw`(?:nem\s+(?:ellenőriz|vizsgál|néz|tudjuk|tudunk)|rendben\s+van|megfelelnek|teljesülnek)\p{L}*(?:\s+\p{L}+)?`;
/** "nincs [külön önálló, részletes] szabály": a comma only after one of these, so that "nincs idő, olvasd el a szabályt" is advice. */
const ADJECTIVE = '(?:külön|önálló|részletes|írott|írásos|konkrét|pontos|egyértelmű|kifejezett|egységes|általános|hivatalos)';
const WORDS = String.raw`(?:(?:\p{L}+\s+){0,3}?|(?:(?:az?\s+)?\p{L}+b[ae]n\s+)?(?:${ADJECTIVE},?\s+)+)`;
const NOT_IN_CALL = String.raw`(?:nem\s+(?:szól|vonatkoz|említ|tér\s+ki|ír\s+elő|kér(?!d))|nincs(?:en|enek)?\s+${WORDS}(?:szabály|${NOUN})|szabály\s+nincs)(?:\d\.|[^.!?,:;])*`;
/** "Ezt nem ellenőriztük.", "Erre nincs szabály a kiírásban.": nothing but that. "Ezeket csatold: mérleg." is a task and stays. */
const VERDICT_ON_IT = new RegExp(
  String.raw`^["„(*_]*(?:ezt|ezeket|ezek|erről|erre)(?!\p{L})(?:\d\.|[^.!?,:;])*(?<!\p{L})(?:${VERDICT}|${NOT_IN_CALL})(?:,\s+(?:mert|mivel)\s[^.!?]*)?[.!*_"”)]*$`,
  'iu',
);
/** Not a verdict of ours: "Ezt nem ellenőrizheted előre.", "Ezek nem teljesülnek automatikusan.", the de minimis rule by its name. */
const GUIDING =
  /(?<!\p{L})nem\s+(?:(?:ellenőriz|vizsgál|néz)(?:h[ae]t)?(?:[eo]d|itek|játok)|teljesülnek\s+(?:automatikusan|maguktól|önmagukban)|vonatkoz\p{L}*\s+a\s+de\s+minimis)(?!\p{L})/iu;
/** With a reason it can be a verdict again: "Ezek nem teljesülnek automatikusan, mert a cégednek nincs 3 alkalmazottja." */
const guidance = (s: string): boolean => !s.includes(',') && GUIDING.test(s);
const letters = (s: string): number => (s.match(/[\p{L}\d]/gu) ?? []).length;
const MIN_LEFT = 60;

/**
 * The text without its claiming sentences, and without the ones that only lean on them. `usable`: what is left can
 * stand as an answer; a short rest, or one smaller than what was taken out, cannot. `before`: what the text goes on
 * from (the title of a step); it is not returned, but a sentence that leans on a claim in it goes.
 */
export function withoutClaims(text: string, a: GrantAnswer | null = null, before = ''): { text: string; usable: boolean } {
  const out: string[] = [];
  let dropped = 0;
  let under: number | null = null; // the indentation of a list item that is gone: its sub-points go with it
  let cut = false; // the last sentence was taken out
  let claimed: number | null = null; // the indentation of the paragraph or list item that lost a claim
  const goes = (s: string, indent: number): boolean => {
    const claim = claims(s, a);
    // a verdict on the claim goes also when advice stands between the two; guidance is then about the advice
    cut = claim || (cut && LEANS.test(s)) || ((cut || (claimed !== null && !guidance(s))) && VERDICT_ON_IT.test(s));
    if (claim) claimed ??= indent;
    return cut;
  };
  for (const s of before.split(SENTENCE_END)) goes(s, -1);
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      out.push('');
      claimed = null;
      continue;
    }
    const indent = line.search(/\S/);
    if (under !== null && indent > under) {
      dropped += letters(line);
      continue;
    }
    under = null;
    const [, mark, body] = TABLE_ROW.test(line) ? ['', '', line] : line.match(LINE)!;
    if (mark.trim() && claimed !== null && indent <= claimed) claimed = null; // the next item
    const kept = (TABLE_ROW.test(line) ? [body] : body.split(SENTENCE_END)).filter((s) => {
      if (!goes(s, indent)) return true;
      dropped += letters(s);
      return false;
    });
    if (kept.length === 0) {
      if (/^\s*(?:[-*+]|\d+[.)])\s/.test(mark)) under = indent;
      continue;
    }
    const left = kept.join(' ');
    // a bold run that lost one of its ends
    out.push(mark + ((left.match(/\*\*/g) ?? []).length % 2 === 0 ? left : left.replaceAll('**', '')));
  }
  if (dropped === 0) return { text, usable: true };
  let left = out.join('\n');
  // a table that lost all its rows
  left = left.replace(/(?<=^|\n)[ \t]*\|.*\|[ \t]*\n[ \t]*\|[\s:|-]*-[\s:|-]*\|[ \t]*(?:\n(?![ \t]*\|)|$)/gu, '');
  left = left.replace(/\n{3,}/g, '\n\n').trim();
  // "Nézzük sorban:" with nothing after it
  left = left.replace(/(?:^|(?<=[.!?\n]))[^.!?\n]*:$/u, '').trim();
  return { text: left, usable: letters(left) >= MIN_LEFT && letters(left) >= dropped };
}
