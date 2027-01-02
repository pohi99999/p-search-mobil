// Which sector a call is for (card addebf0b, Ellenőr 15692). Live on 2027-01-01 the plan recommended MAHOP 2.4.1 to a
// metal-working company: only organisations in aquaculture may apply, and our row does not say so anywhere. We never
// compare the sector with the company and never exclude anyone for it: the user is told to look.
import { callCodeOf } from './eligibility.ts';

/** In words, with the other conditions we did not check. */
export const SECTOR_CONDITION = 'tevékenységi kör (ágazat)';

/**
 * Programmes that are for one sector as a whole. Checked on 2027-01-01 against the source's own category of every open
 * call: all 4 MAHOP, 5 IKOP, 2 BBA and 5 HAVE calls have it. KEHOP, GINOP, DIMOP and EFOP are mixed, so they are not here.
 */
const PROGRAMME: Record<string, string> = {
  MAHOP: 'halászat, akvakultúra és halfeldolgozás',
  IKOP: 'közlekedés',
  BBA: 'rendvédelem, belső biztonság',
  HAVE: 'határigazgatás, vízumügy',
};
/** Calls whose text was read and is for one field, while the row does not say so. EFOP 3.1.3/TEF: the call of 2026-12-11, page 7. */
const CALL: Record<string, string> = {
  'EFOP_PLUSZ-TEF-3.1.3/TEF-25': 'egészségügyi, szociális és köznevelési közszolgáltatás',
};
/** The call's own words, where the programme does not decide. */
const WORDS: readonly [RegExp, string][] = [
  [/akvakultúr|halászat|halgazdálkod|halfeldolgoz/i, PROGRAMME.MAHOP],
  [/(?<!\p{L})IKT[\s-]+szektor/iu, 'információs és kommunikációs technológia (IKT)'],
];

/** "A halászat nem támogatható", "Kizárt ágazatok: ...": such a sentence (with its list) names whom the call is NOT for. */
const EXCLUDES = /(?<!\p{L})nem\s+(?:\p{L}+\s+)?(?:támogat|pályáz|igényel|nyújthat|jogosult|finanszíroz|vehet|részesül|számolhat)|kizár|kivéve|kivétel/iu;

export interface SectorFields {
  source_url?: string | null;
  title?: string | null;
  description?: string | null;
}

/** The sector, only when the programme or the call's own text surely names it; null: we do not know of one. */
export function sectorOf(g: SectorFields): string | null {
  const code = callCodeOf(g.source_url);
  if (code && Object.hasOwn(CALL, code)) return CALL[code];
  const programme = code?.match(/^([A-Z]+)_PLUSZ-/)?.[1];
  if (programme && Object.hasOwn(PROGRAMME, programme)) return PROGRAMME[programme];
  const text = `${g.title ?? ''}\n${g.description ?? ''}`;
  const sentences = text.split(/(?<=[.!?;])\s+(?=\p{Lu})|\n(?!\s*[-*•–])/u).filter((s) => !EXCLUDES.test(s));
  return WORDS.find(([re]) => sentences.some((s) => re.test(s)))?.[1] ?? null;
}

/**
 * What the plan starts with. Without a known sector it is one calm sentence, but it has to be there: on 2027-01-01 all 11
 * read calls that are open to companies in general refused some activities (food industry, farming, mining, tobacco...).
 */
export const sectorNotice = (sector: string | null): string =>
  sector
    ? `Ez a kiírás ennek az ágazatnak szól: ${sector}. Azt, hogy a céged tevékenysége ide tartozik-e, mi nem néztük meg. Ezt te ellenőrizd a felhívásban, mielőtt bármi másba kezdesz.`
    : 'A tevékenységi kört (ágazatot) mi nem néztük meg: nézd meg a felhívásban, van-e ilyen feltétel.';

/** For the plan's prompt. */
export const sectorRule = (sector: string | null): string =>
  [
    'Azt, hogy a kiírás illik-e a cég tevékenységéhez, senki nem ellenőrizte: ne írd, hogy illik hozzá, hogy neki szól vagy hogy ajánlott, és a cég nevéből ne következtess a tevékenységére. A terv elejére az alkalmazás odaírja, hogy a tevékenységi kört a felhasználónak kell megnéznie, ezért erről külön lépést ne írj.',
    ...(sector ? [`Ez a kiírás ennek az ágazatnak szól: ${sector}. A Célok és a Javasolt Pályázatok részben nevezd meg ezt az ágazatot, és a lépéseket is erre írd. A cég adatai (név, telephely) mellé ne írd oda: ez a kiírásé, nem a cégé.`] : []),
  ].join('\n');

/** The notice under the plan's own title, or in front of a plan without one. */
export function withNotice(markdown: string, notice: string): string {
  const title = markdown.match(/^#\s[^\n]*\n/)?.[0];
  return title ? `${title}\n${notice}\n\n${markdown.slice(title.length).replace(/^\n+/, '')}` : `${notice}\n\n${markdown}`;
}
