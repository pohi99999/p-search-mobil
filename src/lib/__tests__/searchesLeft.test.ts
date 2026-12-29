import { FREE_DAILY_SEARCHES, searchesLeft } from '../planLimits';

// Round 12-29 (D): "ma még N keresésed van" only from the server's own count, never a guess.
describe('searchesLeft', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  const row = (daily_search_count?: number | null, daily_search_date?: string | null) => ({ daily_search_count, daily_search_date });

  it('counts down from the free day\'s searches', () => {
    expect([0, 1, 2, 3, 20].map((n) => searchesLeft(row(n, '2026-12-29'), now))).toEqual([FREE_DAILY_SEARCHES, 2, 1, 0, 0]);
  });

  it('a count of another day is over, by the server\'s UTC day', () => {
    expect(searchesLeft(row(3, '2026-12-28'), now)).toBe(3);
    expect(searchesLeft(row(0, null), now)).toBe(3);
    // 00:30 on the 30th in Budapest is still the 29th for the server
    expect(searchesLeft(row(3, '2026-12-29'), new Date('2026-12-29T23:30:00Z'))).toBe(0);
    expect(searchesLeft(row(3, '2026-12-29'), new Date('2026-12-30T00:00:00Z'))).toBe(3);
  });

  it('says nothing when the row was not read or has no count', () => {
    expect([searchesLeft(null, now), searchesLeft(row(), now), searchesLeft(row(null, null), now)]).toEqual([null, null, null]);
  });
});
