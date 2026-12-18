// The words the grant search looks for (card 63a125ae, 2026-12-11). Postgres' Hungarian dictionary finds a word in any of
// its forms, but not that "új kemence" is what a call names "technológiai beruházás": the topics below do that step.
// Measured on the 70 live calls with 20 made-up companies against the embedding search: the numbers are in the pull request.
// Plain TypeScript, no Deno API.

import { isSmeCandidate } from './candidate-filter.ts';
import type { RagChunk } from './chat-context.ts';

/**
 * Which search runs: GRANT_SEARCH=words switches to this one, anything else (and no value) is the embedding search. A
 * secret, so going back needs no deploy.
 */
export const wordSearchOn = (env: (name: string) => string | undefined): boolean => env('GRANT_SEARCH') === 'words';

/** Small letters without accents: many type "gepbeszerzes". */
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const INVEST = ['beruházás', 'tárgyi eszköz', 'technológiai', 'termelékenység'];

/**
 * What a company calls its plan (a pattern on the folded text), and what the calls call the same thing. Each row is a
 * general topic, never the name of a call, and a plan may belong to several.
 */
const TOPICS: readonly (readonly [RegExp, readonly string[]])[] = [
  [/gep|berendez|eszkoz|muszer|szerszam|technologi|automatiz|gyart|kemence|szarito/, ['gép', 'berendezés', ...INVEST, 'lízing']],
  [/beszerz|vasarla|vasarol|\bvenni\b|\bvenne|megven|megvesz|cserel|csereje/, ['gép', 'berendezés', ...INVEST]],
  [/jarmu|teherauto|\bauto(?!m)|traktor|flotta|busz/, ['haszongépjármű', 'lízing', 'gép', ...INVEST]],
  [/felujit|bovit|epites|epitkez|epiten|telephely|uzem|csarnok|ingatlan|szallashely|konyha|helyiseg|raktar|muhely|istallo|\bbolt|(?<!meg)rendelo/, ['ingatlan', 'építés', 'fejlesztés', ...INVEST]],
  [/energi|napelem|megujulo|hoszivattyu|szigetel|elektromos|tolto|futes|hutes/, ['energiahatékonyság', 'energia', 'megújuló', 'zöld', ...INVEST]],
  [/digit|szoftver|webaruhaz|online|felho|szamitogep|informatik|ugyvitel|telemedicin/, ['digitális', 'digitalizáció', 'informatikai']],
  [/kutat|innov|prototipus|szabadalom|mesterseges|uj termek/, ['kutatás', 'innováció', 'K+F', 'kísérleti fejlesztés']],
  [/\btoke|befektet|startup|start-up|indulo/, ['kockázati tőke', 'startup', 'induló', 'korai']],
  [/hitel|kolcson|forgoeszkoz|lizing|finansz/, ['hitel', 'kamat', 'lízing', 'kölcsön']],
  [/hulladek|korforg|kornyezet|kibocsat|ujrahaszn/, ['zöld', 'környezet', 'kibocsátás', 'technológiai']],
  [/export|kulpiac|kulfold/, ['versenyképesség', 'nemzetközi', 'piac']],
  [/kepzes|kepezn|oktat|tanfolyam/, ['képzés']],
];

/** In nearly every call, or only in how one asks: they would only blur the order. */
const GENERIC = /^(palyaz|tamogat|program|lehetoseg|keres|szeretn|ajanl|nyitott|milyen|valami|kaphat|erdekel|jelenleg|ceg|vallalkozas|forras)/;

/** At most this many words of the text: the goals may be 2000 characters long. */
const MAX_WORDS = 60;

const ownWords = (text: string): string[] =>
  [...new Set(text.split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length > 2 && !GENERIC.test(fold(w))))].slice(0, MAX_WORDS);

const topicWords = (text: string): string[] => [...new Set(TOPICS.filter(([topic]) => topic.test(fold(text))).flatMap(([, words]) => words))];

/**
 * For a company: its goals, nothing else of the profile. Without a topic the words of an investment are added, which is
 * what most companies look for, so an empty goal finds something too.
 */
export function companySearchWords(goals: string | null | undefined): string[] {
  const text = goals ?? '';
  const topics = topicWords(text);
  return [...new Set([...ownWords(text), ...(topics.length ? topics : INVEST)])];
}

/** For a chat question. Without a topic only its own words: "Mi a határideje?" must not bring calls nobody asked about. */
export function questionSearchWords(question: string): string[] {
  return [...new Set([...ownWords(question), ...topicWords(question)])];
}

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

/** The open calls that hold any of the words, the best first (migration 20261211160000). Throws when the database does. */
export async function searchGrantIds(supabase: SupabaseClient, words: string[], openFrom: string, count: number): Promise<string[]> {
  if (words.length === 0) return [];
  const { data, error } = await supabase.rpc('search_grants', { search_words: words, open_from: openFrom, match_count: count });
  if (error) throw Object.assign(new Error('search_grants'), { code: error.code });
  return (data ?? []).map((row: { grant_id: string }) => row.grant_id);
}

/** More than the chat shows, since the calls no company may apply to are dropped after. */
const QUESTION_COUNT = 12;

/** The knowledge for a chat question, in the shape buildRagContext takes: each call once, with its whole text. */
export async function chunksForQuestion(supabase: SupabaseClient, question: string, openFrom: string): Promise<RagChunk[]> {
  const ids = await searchGrantIds(supabase, questionSearchWords(question), openFrom, QUESTION_COUNT);
  if (ids.length === 0) return [];
  const { data, error } = await supabase.from('grants').select('id, title, description, eligibility_criteria, amount_min, amount_max').in('id', ids);
  if (error) throw Object.assign(new Error('grants'), { code: error.code });
  return (data ?? [])
    .filter(isSmeCandidate)
    .sort((a: { id: string }, b: { id: string }) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .map((g: { id: string; title: string; description: string | null; eligibility_criteria: string | null }) => ({
      grant_id: g.id,
      grant_title: g.title,
      content: [g.description, g.eligibility_criteria && `Feltételek: ${g.eligibility_criteria}`].filter(Boolean).join(' '),
      similarity: 1,
    }));
}
