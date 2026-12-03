import { sortMatches, kindOptions, filterByKind, perProjectAmount } from './matchSort';
import type { MatchWithGrant } from '../hooks/useHomeData';

const NOW = new Date(2026, 11, 3, 10, 0, 0);
const day = (n: number) => new Date(2026, 11, 3 + n, 0, 0, 0).toISOString();
const m = (id: string, g: Partial<MatchWithGrant['grants']>): MatchWithGrant =>
  ({ id, grant_id: `g-${id}`, match_score: 80, grants: { title: id, ...g } } as unknown as MatchWithGrant);

const list = [
  m('a', { deadline: day(40), amount_max: 5_000_000, grant_type: 'Vissza nem térítendő támogatás (VNT)' }),
  m('b', { deadline: day(5), amount_max: 50_000_000, grant_type: 'Pénzügyi eszköz– hitel' }),
  m('c', { deadline: null, amount_min: 1, amount_max: 138_937_500_000, grant_type: 'Vissza nem térítendő támogatás (VNT)' }),
  m('d', { deadline: day(12), amount_min: 2_000_000, amount_max: null, grant_type: null }),
];

describe('sortMatches', () => {
  it('recommended keeps the incoming order and does not change the input', () => {
    const before = list.map((x) => x.id);
    expect(sortMatches(list, 'recommended', NOW).map((x) => x.id)).toEqual(before);
    expect(list.map((x) => x.id)).toEqual(before);
  });

  it('deadline: the soonest first, no deadline last', () => {
    expect(sortMatches(list, 'deadline', NOW).map((x) => x.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('deadline: an expired grant goes after the ones without a deadline', () => {
    const withExpired = [...list, m('e', { deadline: day(-2) })];
    expect(sortMatches(withExpired, 'deadline', NOW).map((x) => x.id)).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('amount: biggest per-project amount first; a programme budget is not a per-project amount', () => {
    expect(sortMatches(list, 'amount', NOW).map((x) => x.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('equal keys keep their recommended order', () => {
    const same = [m('x', { deadline: day(3) }), m('y', { deadline: day(3) }), m('z', { deadline: day(3) })];
    expect(sortMatches(same, 'deadline', NOW).map((x) => x.id)).toEqual(['x', 'y', 'z']);
  });
});

describe('perProjectAmount', () => {
  it('a real max wins, a placeholder min and a programme budget give nothing', () => {
    expect(perProjectAmount(list[0])).toBe(5_000_000);
    expect(perProjectAmount(list[2])).toBeNull();
    expect(perProjectAmount(list[3])).toBe(2_000_000);
  });
});

describe('kindOptions and filterByKind', () => {
  it('lists the kinds in first-seen order with counts; an unlabelled grant is not a kind', () => {
    expect(kindOptions(list)).toEqual([
      { kind: 'grant', label: 'Támogatás', count: 2 },
      { kind: 'loan', label: 'Hitel', count: 1 },
    ]);
  });

  it('filters to one kind, null keeps all', () => {
    expect(filterByKind(list, 'loan').map((x) => x.id)).toEqual(['b']);
    expect(filterByKind(list, 'grant').map((x) => x.id)).toEqual(['a', 'c']);
    expect(filterByKind(list, null)).toBe(list);
  });
});
