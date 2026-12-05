import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { MatchListControls, huArticleForNumber, matchCountText } from './MatchListControls';
import { tokens } from '../../config/tokens';

const kinds = [
  { kind: 'grant' as const, label: 'Támogatás', count: 2 },
  { kind: 'loan' as const, label: 'Hitel', count: 1 },
];

const render = (props: Partial<React.ComponentProps<typeof MatchListControls>> = {}) => {
  const onSort = jest.fn();
  const onKind = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider>
        <MatchListControls shown={3} total={3} sort="recommended" onSort={onSort} kinds={kinds} kind={null} onKind={onKind} {...props} />
      </PaperProvider>
    );
  });
  return { t, onSort, onKind };
};

describe('MatchListControls (UX round 2026-12-03, Lumen #3)', () => {
  it('the count says how many, and with a filter, of how many', () => {
    expect(matchCountText(3, 3)).toBe('3 találat');
    expect(matchCountText(2, 3)).toBe('2 találat a 3 közül');
    expect(matchCountText(2, 5)).toBe('2 találat az 5 közül');
  });

  it('the article before a number: az 1, 5, 50, 500, 1000, 5000, 1 000 000; a 2, 3, 4, 10, 12, 100, 2000, 10 000', () => {
    for (const n of [1, 5, 50, 51, 500, 1000, 1999, 5000, 1000000]) expect([n, huArticleForNumber(n)]).toEqual([n, 'az']);
    for (const n of [2, 3, 4, 6, 10, 12, 19, 100, 150, 2000, 10000, 100000]) expect([n, huArticleForNumber(n)]).toEqual([n, 'a']);
  });

  it('three orders as chips, each a 44 px target with a spoken name; the chosen one is selected', () => {
    const { t, onSort } = render({ sort: 'deadline' });
    const flat = (st: any) => Object.assign({}, ...[st].flat(Infinity).filter(Boolean));
    const chips = ['recommended', 'deadline', 'amount'].map((s) => t.root.findAll((n) => n.props.testID === `match-sort-${s}` && typeof n.props.onPress === 'function')[0]);
    expect(chips.map((c) => c.props.accessibilityLabel)).toEqual(['Rendezés: Ajánlott', 'Rendezés: Határidő', 'Rendezés: Összeg']);
    expect(chips.map((c) => c.props.accessibilityState.selected)).toEqual([false, true, false]);
    for (const c of chips) expect(flat(c.props.style).minHeight).toBeGreaterThanOrEqual(44);
    act(() => chips[2].props.onPress());
    expect(onSort).toHaveBeenCalledWith('amount');
  });

  it('the chosen order chip draws its icon in onFill on the fill (was the theme blue, 1.5:1; visual review 12-05)', () => {
    const { t } = render({ sort: 'recommended' });
    const icons = (s: string) => {
      const chip = t.root.findAll((n) => n.props.testID === `match-sort-${s}`)[0];
      return chip.findAll((n) => n.props.source !== undefined && typeof n.props.color === 'string').map((n) => n.props.color);
    };
    expect(icons('recommended')).toContain(tokens.onFill);
    expect(icons('deadline')).toContain(tokens.accentInk);
    expect(icons('deadline')).not.toContain(tokens.onFill);
  });

  it('the header search button: 44 px, starts a search, and while searching it says so and does nothing', () => {
    const onSearch = jest.fn();
    const { t } = render({ onSearch });
    const btn = () => t.root.findAll((n) => n.props.testID === 'match-list-search' && typeof n.props.onPress === 'function')[0];
    expect(btn().props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
    act(() => btn().props.onPress());
    expect(onSearch).toHaveBeenCalledTimes(1);
    const busy = render({ onSearch, searching: true }).t;
    const b2 = busy.root.findAll((n) => n.props.testID === 'match-list-search' && typeof n.props.onPress === 'function')[0];
    expect(b2.props.accessibilityLabel).toBe('Keresés folyamatban');
    act(() => b2.props.onPress());
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('the kind chips: all + one per kind, 44 px tall; pressing the chosen one again clears it', () => {
    const { t, onKind } = render({ kind: 'loan' });
    const chip = (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
    expect(chip('match-kind-all')).toBeTruthy();
    expect(chip('match-kind-grant')).toBeTruthy();
    act(() => chip('match-kind-loan').props.onPress());
    expect(onKind).toHaveBeenCalledWith(null);
    act(() => chip('match-kind-grant').props.onPress());
    expect(onKind).toHaveBeenCalledWith('grant');
    const flat = (s: any) => Object.assign({}, ...[s].flat(Infinity).filter(Boolean));
    // the pressable inside is the box minus the 1 px border on each side: 46 - 2 = 44
    expect(flat(chip('match-kind-grant').props.style).minHeight).toBeGreaterThanOrEqual(46);
  });

  it('no kind chips when the list has fewer than two kinds', () => {
    const { t } = render({ kinds: [kinds[0]] });
    expect(t.root.findAll((n) => n.props.testID === 'match-kind-all')).toHaveLength(0);
  });
});
