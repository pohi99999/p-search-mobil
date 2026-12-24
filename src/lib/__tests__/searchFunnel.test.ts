import { searchFunnel } from '../searchFunnel';

const base = { searching: false, openCount: 63 as number | null, lastSearch: null as any, matchCount: 4, nearestDays: 0 as number | null };
const steps = (over: Partial<typeof base>) => searchFunnel({ ...base, ...over })?.steps.map((s) => [s.key, s.value]);

// Round 12-10 (A4; Péter: "Mehet így"): the funnel only shows what the app was given.
describe('searchFunnel', () => {
  it('while searching: the open count is the only number, whatever an earlier search or the list said', () => {
    const f = searchFunnel({ ...base, searching: true, lastSearch: { matchesFound: 4, candidatesConsidered: 12 } })!;
    expect(f.state).toBe('searching');
    expect(f.steps).toEqual([
      { key: 'open', label: 'nyitott kiírás cégeknek', value: 63 },
      { key: 'closest', label: 'értékeljük', value: 'running' },
      { key: 'fits', label: 'illik hozzád', value: 'unknown' },
    ]);
    expect(f.spoken).toBe('Az AI most veti össze a cégprofilodat a hozzád legközelebb álló kiírásokkal.');
    expect(steps({ searching: true, openCount: null, matchCount: 0 })).toEqual([['closest', 'running'], ['fits', 'unknown']]);
  });

  it('when done: the three numbers of the search, and the nearest deadline', () => {
    const f = searchFunnel({ ...base, lastSearch: { matchesFound: 4, candidatesConsidered: 12 } })!;
    expect(f.state).toBe('done');
    expect(f.steps).toEqual([
      { key: 'open', label: 'nyitott kiírás cégeknek', value: 63 },
      { key: 'closest', label: 'AI értékelte', value: 12 },
      { key: 'fits', label: 'illik hozzád', value: 4 },
    ]);
    expect(f.spoken).toBe('A 12 legközelebbit az AI értékelte, 4 illik a cégedhez. A legközelebbi határidő ma jár le.');
    expect(searchFunnel({ ...base, nearestDays: null, lastSearch: { matchesFound: 1, candidatesConsidered: 5 } })!.spoken)
      .toBe('Az 5 legközelebbit az AI értékelte, 1 illik a cégedhez.');
  });

  // The list hides non-financial matches the server counted, and keeps older ones the user marked.
  it.each([
    [5, 4, 4],
    [3, 4, 3],
    [0, 2, 0],
    [2, 0, 0],
  ])('the server found %i, the list has %i: %i fit', (matchesFound, matchCount, fits) => {
    expect(steps({ matchCount, lastSearch: { matchesFound, candidatesConsidered: 12 } })).toEqual([['open', 63], ['closest', 12], ['fits', fits]]);
  });

  it('a search that found nothing over a list of earlier matches speaks of this search only, without their deadline', () => {
    const f = searchFunnel({ ...base, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } })!;
    expect(f.steps.map((s) => [s.label, s.value])).toEqual([['nyitott kiírás cégeknek', 63], ['AI értékelte', 12], ['új találat', 0]]);
    expect(f.note).toBe('Ez a keresés nem hozott új találatot. A korábbi találataid lent vannak.');
    expect(f.spoken).toBe('A 12 legközelebbit az AI értékelte. Ez a keresés nem hozott új találatot. A korábbi találataid lent vannak.');
    expect(f.spoken).not.toContain('illik');
  });

  // Ellenőr 11597: the limit between an empty list and a list, which no test held
  it('a search that found nothing over one earlier match: the same, in the singular', () => {
    const f = searchFunnel({ ...base, matchCount: 1, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } })!;
    expect([f.steps[2].label, f.steps[2].value]).toEqual(['új találat', 0]);
    expect(f.note).toBe('Ez a keresés nem hozott új találatot. A korábbi találatod lent van.');
    expect(f.spoken).toBe('A 12 legközelebbit az AI értékelte. Ez a keresés nem hozott új találatot. A korábbi találatod lent van.');
    // Ellenőr 11647: two are already the plural
    const two = searchFunnel({ ...base, matchCount: 2, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } })!;
    expect(two.note).toBe('Ez a keresés nem hozott új találatot. A korábbi találataid lent vannak.');
  });

  it('a search that found nothing, and an empty list: none fits', () => {
    const empty = searchFunnel({ ...base, matchCount: 0, nearestDays: null, lastSearch: { matchesFound: 0, candidatesConsidered: 12 } })!;
    expect([empty.steps[2].label, empty.note, empty.spoken]).toEqual(['illik hozzád', null, 'A 12 legközelebbit az AI értékelte, most egyik sem illik a cégedhez.']);
    const none = searchFunnel({ ...base, matchCount: 0, nearestDays: null, lastSearch: { matchesFound: 0, candidatesConsidered: 0 } })!;
    expect(none.steps.map((s) => [s.key, s.value])).toEqual([['open', 63], ['fits', 0]]);
    expect(none.spoken).toBe('Lefuttattuk a keresést, most egyik sem illik a cégedhez.');
  });

  it('on a later visit the number weighed is left out, and the sentence does not claim all 63 were read', () => {
    const f = searchFunnel(base)!;
    expect(f.state).toBe('later');
    expect(f.steps.map((s) => [s.key, s.value])).toEqual([['open', 63], ['fits', 4]]);
    expect(f.spoken).toBe('A hozzád legközelebb állókat az AI értékelte, ez a 4 illik a cégedhez. A legközelebbi határidő ma jár le.');
    expect(f.spoken).not.toContain('63');
    expect(searchFunnel({ ...base, matchCount: 5, nearestDays: 9 })!.spoken)
      .toBe('A hozzád legközelebb állókat az AI értékelte, ez az 5 illik a cégedhez. A legközelebbi határidő 9 nap múlva jár le.');
  });

  it('on the screen the note only adds the nearest deadline; the AI is named on a step, also on a later visit', () => {
    const ran = { lastSearch: { matchesFound: 4, candidatesConsidered: 12 } };
    for (const over of [ran, {}]) {
      const f = searchFunnel({ ...base, nearestDays: 9, ...over })!;
      expect(f.note).toBe('Legközelebbi határidő: 9 nap');
      expect(f.steps.some((s) => s.label.startsWith('AI '))).toBe(true);
      expect(searchFunnel({ ...base, nearestDays: 0, ...over })!.note).toBe('Legközelebbi határidő: ma');
      expect(searchFunnel({ ...base, nearestDays: null, ...over })!.note).toBeNull();
    }
    expect(searchFunnel({ ...base, searching: true })!.note).toContain('Az AI most veti össze');
  });

  it('an unread open count, or one smaller than the next step, is not shown', () => {
    expect(steps({ openCount: null })).toEqual([['fits', 4]]);
    expect(steps({ openCount: 3 })).toEqual([['fits', 4]]);
    expect(steps({ openCount: 4 })).toEqual([['open', 4], ['fits', 4]]);
    expect(steps({ openCount: 11, lastSearch: { matchesFound: 4, candidatesConsidered: 12 } })).toEqual([['closest', 12], ['fits', 4]]);
    expect(steps({ openCount: 0, searching: true })).toEqual([['closest', 'running'], ['fits', 'unknown']]);
  });

  it('nothing to show: no search and no match', () => {
    expect(searchFunnel({ ...base, matchCount: 0 })).toBeNull();
  });
});
