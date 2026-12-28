// The search field and the deadline filter of the full list of open calls (round 12-24, D2). On the device: the whole
// list is loaded, and no AI is asked. Pure module.
import type { MatchWithGrant } from '../hooks/useHomeData';
import type { Grant } from '../types/database';
import { grantDeadline } from './grantSchedule';
import { grantKindLabel } from './grantKind';

/** Lower case without accents: "Képzés" is found by "kepzes" too. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * What people type (a pattern on one folded word), and what the calls say for the same thing: no open call has the word
 * "napelem" in it, they write "energia". General topics, never the name of a call. The server's own list
 * (supabase/functions/_shared/grant-search.ts) orders calls, so it may be broad; this one filters, so it is short.
 */
const RELATED: readonly (readonly [RegExp, readonly string[]])[] = [
  [/napelem|napener|megujulo|hoszivattyu|szigetel|^futes|^energi/, ['energia', 'zöld']],
  [/(?<!szamito)gep|berendez|szerszam|eszkozbeszer/, ['gép', 'berendezés', 'tárgyi eszköz', 'termelékenység', 'beruházás']],
  [/jarmu|teherauto|furgon|^auto(?!m)/, ['gépjármű', 'lízing']],
  [/szoftver|webaruhaz|weboldal|informatik|szamitogep|digit/, ['digitális', 'informatika']],
  [/felujit|telephely|csarnok|raktar|ingatlan/, ['ingatlan', 'beruházás']],
  [/^oktat|tanfolyam|trening/, ['képzés']],
  [/^export|kulpiac/, ['export', 'külpiac']],
];

const wordsOf = (query: string): string[] => foldText(query).split(/\s+/).filter(Boolean);
const relatedTo = (word: string): string[] => RELATED.filter(([typed]) => typed.test(word)).flatMap(([, words]) => words);
/** The ending of a longer word may differ in the call: "energia" is there as "energetikai" too. */
const stem = (word: string): string => foldText(word).replace(/^energia$/, 'energ').replace(/^(digit|informatik)a.*$/, '$1');

/** The words looked for besides the typed ones, for the screen to say so; [] when there are none. */
export function relatedWords(query: string): string[] {
  const typed = wordsOf(query);
  return [...new Set(typed.flatMap(relatedTo))].filter((w) => !typed.includes(foldText(w)));
}

/**
 * Every typed word, or one of its related ones, must be somewhere in the call. Parts of words count, as Hungarian joins
 * them ("gép" finds "munkagép").
 */
export function filterByText(list: MatchWithGrant[], query: string): MatchWithGrant[] {
  const words = wordsOf(query).map((w) => [w, ...relatedTo(w).map(stem)]);
  if (words.length === 0) return list;
  return list.filter(({ grants: g }) => {
    const text = foldText([g.title, g.provider, g.description, g.eligibility_criteria, g.grant_type, grantKindLabel(g.grant_type)?.label].filter(Boolean).join(' '));
    return words.every((any) => any.some((w) => text.includes(w)));
  });
}

export type DeadlineFilter = 30 | 90;

/** Calls that can be submitted now and close within so many days. One that opens later, or has no deadline, is not among them. */
export function closesWithin(grant: Grant, days: DeadlineFilter, now: Date = new Date()): boolean {
  const info = grantDeadline(grant, now);
  return !info.opens && info.daysLeft !== undefined && info.daysLeft <= days;
}

export function filterByDeadline(list: MatchWithGrant[], days: DeadlineFilter | null, now: Date = new Date()): MatchWithGrant[] {
  return days === null ? list : list.filter((m) => closesWithin(m.grants, days, now));
}
