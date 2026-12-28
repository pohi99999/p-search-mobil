import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { MatchListControls, matchCountText } from './MatchListControls';
import { huArticleForNumber } from '../../lib/huArticle';
import { tokens } from '../../config/tokens';

const kinds = [
  { kind: 'grant' as const, label: 'Támogatás', count: 2 },
  { kind: 'loan' as const, label: 'Hitel', count: 1 },
];

// The sheet (Paper's Modal) animates its close after the test's last step: every tree is unmounted after its test, so
// the animation never updates a finished test's tree.
const mounted: renderer.ReactTestRenderer[] = [];
afterEach(() => {
  act(() => { while (mounted.length) mounted.pop()!.unmount(); });
});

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
  mounted.push(t);
  return { t, onSort, onKind };
};
/** "B) Idővonal": the chips are in the sheet the "Szűrés" button opens. */
const openSheet = (t: renderer.ReactTestRenderer) => {
  const btn = t.root.findAll((n) => n.props.testID === 'match-list-filter' && typeof n.props.onPress === 'function')[0];
  act(() => btn.props.onPress());
  return t;
};

describe('MatchListControls (UX round 2026-12-03, Lumen #3)', () => {
  it('the count says how many, and with a filter, of how many', () => {
    expect(matchCountText(3, 3)).toBe('3 találat');
    expect(matchCountText(2, 3)).toBe('2 találat a 3 közül');
    expect(matchCountText(2, 5)).toBe('2 találat az 5 közül');
    // The full list: what the filter found among the other calls is said too, and nothing is said of them without a filter.
    expect(matchCountText(0, 28, 2)).toBe('0 találat a cégeknek szólók között, 2 az egyéb kiírások között');
    expect(matchCountText(5, 28, 4)).toBe('5 találat a cégeknek szólók között, 4 az egyéb kiírások között');
    expect(matchCountText(28, 28, 27)).toBe('28 találat');
    expect(matchCountText(0, 28, 0)).toBe('0 találat a 28 közül');
    expect(matchCountText(0, 0, 3)).toBe('0 találat a cégeknek szólók között, 3 az egyéb kiírások között');
  });

  it('the article before a number: az 1, 5, 50, 500, 1000, 5000, 1 000 000; a 2, 3, 4, 10, 12, 100, 2000, 10 000', () => {
    for (const n of [1, 5, 50, 51, 500, 1000, 1999, 5000, 1000000]) expect([n, huArticleForNumber(n)]).toEqual([n, 'az']);
    for (const n of [2, 3, 4, 6, 10, 12, 19, 100, 150, 2000, 10000, 100000]) expect([n, huArticleForNumber(n)]).toEqual([n, 'a']);
  });

  it('three orders as chips, each a 44 px target with a spoken name; the chosen one is selected', () => {
    const { t, onSort } = render({ sort: 'deadline' });
    openSheet(t);
    const flat = (st: any) => Object.assign({}, ...[st].flat(Infinity).filter(Boolean));
    const chips = ['recommended', 'deadline', 'amount'].map((s) => t.root.findAll((n) => n.props.testID === `match-sort-${s}` && typeof n.props.onPress === 'function')[0]);
    expect(chips.map((c) => c.props.accessibilityLabel)).toEqual(['Rendezés: Ajánlott', 'Rendezés: Határidő', 'Rendezés: Összeg']);
    expect(chips.map((c) => c.props.accessibilityState.selected)).toEqual([false, true, false]);
    for (const c of chips) expect(flat(c.props.style).minHeight).toBeGreaterThanOrEqual(44);
    // Round 12-18: the press target is Paper's inner part, as tall as the label with its margins (20 px line); it was 32.
    for (const c of chips) expect(20 + 2 * flat(c.props.textStyle).marginVertical).toBeGreaterThanOrEqual(44);
    act(() => chips[2].props.onPress());
    expect(onSort).toHaveBeenCalledWith('amount');
  });

  it('the chosen order chip draws its icon in onFill on the fill (was the theme blue, 1.5:1; visual review 12-05)', () => {
    const { t } = render({ sort: 'recommended' });
    openSheet(t);
    const icons = (s: string) => {
      const chip = t.root.findAll((n) => n.props.testID === `match-sort-${s}`)[0];
      return chip.findAll((n) => n.props.source !== undefined && typeof n.props.color === 'string').map((n) => n.props.color);
    };
    expect(icons('recommended')).toContain(tokens.onFill);
    expect(icons('deadline')).toContain(tokens.accentInk);
    expect(icons('deadline')).not.toContain(tokens.onFill);
  });

  it('one line says the order and the count; the chips stay hidden until "Szűrés" opens them, "Kész" closes', () => {
    const { t } = render({ sort: 'deadline', shown: 2, total: 3, kind: 'loan' });
    const count = t.root.findAll((n) => n.props.testID === 'match-list-count' && typeof n.type === 'string')[0];
    expect([count.props.children].flat().join('')).toBe('Határidő szerint · 2 találat a 3 közül · Hitel');
    const chips = () => t.root.findAll((n) => n.props.testID === 'match-sort-deadline' && typeof n.props.onPress === 'function');
    expect(chips()).toHaveLength(0);
    const btn = t.root.findAll((n) => n.props.testID === 'match-list-filter' && typeof n.props.onPress === 'function')[0];
    expect(btn.props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
    expect(btn.props.accessibilityLabel).toBe('Szűrés és rendezés. Határidő szerint · 2 találat a 3 közül, Hitel');
    openSheet(t);
    expect(chips().length).toBeGreaterThan(0);
    const done = t.root.findAll((n) => n.props.testID === 'match-filter-done' && typeof n.props.onPress === 'function')[0];
    expect(done.props.contentStyle.minHeight).toBeGreaterThanOrEqual(44);
    act(() => done.props.onPress());
    expect(t.root.findAll((n) => n.props.testID === 'match-filter-sheet' && n.props.visible === true)).toHaveLength(0);
  });

  it('the sheet lists the timeline order first', () => {
    const { t } = render();
    openSheet(t);
    const ids = t.root
      .findAll((n) => typeof n.props.testID === 'string' && /^match-sort-/.test(n.props.testID) && typeof n.props.onPress === 'function')
      .map((n) => n.props.testID);
    expect([...new Set(ids)]).toEqual(['match-sort-deadline', 'match-sort-recommended', 'match-sort-amount']);
  });

  it('the kind chips: all + one per kind, 44 px tall; pressing the chosen one again clears it', () => {
    const { t, onKind } = render({ kind: 'loan' });
    openSheet(t);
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
    openSheet(t);
    expect(t.root.findAll((n) => n.props.testID === 'match-kind-all')).toHaveLength(0);
  });
});

it('at a large font the button stays on the row and the text wraps next to it (Péter\'s phone, 12-10)', () => {
  const { t } = render();
  const count = t.root.findAll((n) => n.props.testID === 'match-list-count' && typeof n.type === 'string')[0];
  const row = t.root.findAll((n) => n.props.testID === 'match-list-controls' && typeof n.type === 'string')[0].children[0] as renderer.ReactTestInstance;
  const flat = (s: any) => Object.assign({}, ...[s].flat(9).filter(Boolean));
  expect(flat(row.props.style)).toMatchObject({ flexDirection: 'row' });
  expect(flat(row.props.style).flexWrap).toBeUndefined();
  expect(flat(count.props.style)).toMatchObject({ flex: 1, minWidth: 0 });
});
