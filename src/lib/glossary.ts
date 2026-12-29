// Round 2026-12-29 (P5, "one thing one name, and the jargon in plain words"): a company owner who opens the app for the
// first time meets "GINOP_PLUSZ", "KKV", "K+F+I" and "EBITDA" without a word on what they are. The grants' titles and the
// issuer's name come from the listing as they are; what the app can do is say them in a readable form.

/** A letter or a digit next to the abbreviation means it is part of another word ("KKVK", "AKKV"). A hyphen does not ("KKV-k"). */
const WORD = 'A-Za-z\\u00C0-\\u017E0-9';

export type Abbreviation = { short: string; long: string; pattern: RegExp };

/** The abbreviations of the grants' own texts, with their meaning in plain words. Upper case only, as the listings write them. */
export const ABBREVIATIONS: Abbreviation[] = [
  { short: 'KKV', long: 'kis- és középvállalkozás', pattern: new RegExp(`(?<![${WORD}])KKV(?![${WORD}])`) },
  { short: 'K+F+I', long: 'kutatás, fejlesztés és innováció', pattern: new RegExp(`(?<![${WORD}+])K\\+F\\+I(?![${WORD}+])`) },
];

/** What the app's EBITDA is: the statement reader adds the depreciation to the operating result (process-master-document/statement.ts). */
export const EBITDA_MEANING = 'üzemi eredmény + értékcsökkenés';

/** The abbreviations these texts hold, in the list's order, each once. */
export function abbreviationsIn(...texts: (string | null | undefined)[]): Abbreviation[] {
  const all = texts.filter(Boolean).join('\n');
  return ABBREVIATIONS.filter((a) => a.pattern.test(all));
}

/** One line for the reader: "KKV: kis- és középvállalkozás. K+F+I: kutatás, fejlesztés és innováció." Null when there is nothing to explain. */
export function abbreviationNote(...texts: (string | null | undefined)[]): string | null {
  const found = abbreviationsIn(...texts);
  return found.length ? found.map((a) => `${a.short}: ${a.long}.`).join(' ') : null;
}

/**
 * The issuer as it is shown. The listing names the programme by its code ("Széchenyi Terv Plusz / GINOP_PLUSZ"); the
 * programme writes itself "GINOP Plusz". Only the writing changes: the underscore becomes a space, and a "PLUSZ" that
 * stood after one is written "Plusz". Nothing is added and no name is looked up, so an unknown code stays readable too.
 */
export function providerLabel(provider: string | null | undefined): string | null {
  const text = provider?.trim();
  if (!text) return null;
  return text.replace(/_PLUSZ(?![A-Za-z\u00C0-\u017E0-9])/g, ' Plusz').replace(/_+/g, ' ').replace(/ {2,}/g, ' ');
}
