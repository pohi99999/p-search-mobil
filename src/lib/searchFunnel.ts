// The home screen's funnel (round 12-10, A4; Péter: "Mehet így"): open grants -> the ones closest to the company ->
// the ones that fit. Pure. Every number is one the app was given; a step whose number is not known yet says so, and
// there is no percentage and no timed progress, because the server answers only at the end of the search.
import { huArticleForNumber } from './huArticle';
import { nearestLine, nearestShort } from './homeSummary';
import type { SearchRunResult } from './searchSummary';

export interface FunnelStep {
  key: 'open' | 'closest' | 'fits';
  label: string;
  /** The number, or what stands in its place: 'running' = being worked on now, 'unknown' = not known yet. */
  value: number | 'running' | 'unknown';
}

export interface Funnel {
  state: 'searching' | 'done' | 'later';
  steps: FunnelStep[];
  // Under the numbers, and only what they do not say (Marveen, 12-10); null when there is nothing to add.
  note: string | null;
  // The whole sentence for a screen reader, which does not see the numbers side by side.
  spoken: string;
}

interface Input {
  searching: boolean;
  /** Open grants on the list (grantFreshness); null when unread. */
  openCount: number | null;
  /** The search finished in this session; null on a later visit. */
  lastSearch: SearchRunResult | null;
  /** Fresh matches on the list below (before the kind filter). */
  matchCount: number;
  /** Days to the nearest open deadline among them; null when none has one. */
  nearestDays: number | null;
}

const SEARCHING = 'Az AI most veti össze a cégprofilodat a hozzád legközelebb álló kiírásokkal.';
/**
 * The search found nothing, but the list below still holds earlier matches (the ones the user acted on). "Egyik sem
 * illik" over a list of matches contradicts it (Ellenőr 11462), so here the words are about this search alone.
 */
const nothingNewText = (earlier: number) =>
  `Ez a keresés nem hozott új találatot. ${earlier === 1 ? 'A korábbi találatod lent van.' : 'A korábbi találataid lent vannak.'}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Null when there is nothing true to show: no search running, none finished, no match on the list. */
export function searchFunnel({ searching, openCount, lastSearch, matchCount, nearestDays }: Input): Funnel | null {
  // The open count is left out when it cannot be true beside the next number (the two are read at different moments).
  const open = (next: number): FunnelStep[] =>
    openCount !== null && openCount >= next ? [{ key: 'open', label: 'nyitott kiírás cégeknek', value: openCount }] : [];

  if (searching) {
    return {
      state: 'searching',
      steps: [
        ...open(1),
        { key: 'closest', label: 'értékeljük', value: 'running' },
        { key: 'fits', label: 'illik hozzád', value: 'unknown' },
      ],
      note: SEARCHING,
      spoken: SEARCHING,
    };
  }

  const near = nearestDays !== null ? nearestShort(nearestDays) : null;
  const withNear = (s: string) => (nearestDays !== null ? `${s} ${nearestLine(nearestDays)}` : s);

  if (lastSearch) {
    const considered = lastSearch.candidatesConsidered;
    // The list hides a non-financial match the server counted, and keeps an older one the user acted on. The smaller
    // number is true of both: those fit out of the ones weighed, and they are on the list.
    const fits = Math.min(lastSearch.matchesFound, matchCount);
    const weighed: FunnelStep[] = considered > 0 ? [{ key: 'closest', label: 'AI értékelte', value: considered }] : [];
    const nothingNew = lastSearch.matchesFound === 0 && matchCount > 0;
    const looked = considered > 0
      ? `${capital(huArticleForNumber(considered))} ${considered} legközelebbit az AI értékelte`
      : 'Lefuttattuk a keresést';
    return {
      state: 'done',
      steps: [
        ...open(Math.max(considered, fits)),
        ...weighed,
        { key: 'fits', label: nothingNew ? 'új találat' : 'illik hozzád', value: fits },
      ],
      // The nearest deadline belongs to the ones that fit; an older match on the list is not among them.
      note: nothingNew ? nothingNewText(matchCount) : fits > 0 ? near : null,
      spoken: nothingNew
        ? `${looked}. ${nothingNewText(matchCount)}`
        : fits > 0
          ? withNear(`${looked}, ${fits} illik a cégedhez.`)
          : `${looked}, most egyik sem illik a cégedhez.`,
    };
  }

  if (matchCount === 0) return null;
  // A later visit: how many were weighed is not known any more, so that step is left out and nothing is claimed of it.
  // The last step says then that the choice is the AI's.
  return {
    state: 'later',
    steps: [...open(matchCount), { key: 'fits', label: 'AI szerint illik', value: matchCount }],
    note: near,
    spoken: withNear(`A hozzád legközelebb állókat az AI értékelte, ez ${huArticleForNumber(matchCount)} ${matchCount} illik a cégedhez.`),
  };
}
