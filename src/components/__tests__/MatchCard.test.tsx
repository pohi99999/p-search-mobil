import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { MatchCard, STALE_CARD_BG } from '../MatchCard';
import { MatchWithGrant } from '../../hooks/useHomeData';
import { tokens } from '../../config/tokens';

describe('MatchCard', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const baseMatch: MatchWithGrant = {
    id: '1',
    business_id: 'b1',
    grant_id: 'g1',
    match_score: 85,
    match_reasoning: 'Detailed reasoning for the match',
    status: 'active',
    created_at: '2023-01-01',
    grants: {
      id: 'g1',
      title: 'Test Grant',
      description: 'Grant description',
      provider: 'Test Provider',
      grant_type: 'Test',
      amount_min: 1000000,
      amount_max: 5000000,
      deadline: '2023-12-31',
      eligibility_criteria: 'Criteria',
      source_url: 'http://test.com',
      created_at: '2023-01-01'
    }
  };

  it('renders correctly with full grant data', () => {
    const onPressMock = jest.fn();

    let root: renderer.ReactTestRenderer | undefined;
    act(() => {
      root = renderer.create(<MatchCard item={baseMatch} onPress={onPressMock} />);
    });

    // Test title
    const titleInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Test Grant'
    );
    expect(titleInstances.length).toBeGreaterThan(0);

    // Test match score
    const scoreInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Egyezés: 85%'
    );
    expect(scoreInstances.length).toBeGreaterThan(0);

    // Test provider
    const providerInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Test Provider'
    );
    expect(providerInstances.length).toBeGreaterThan(0);

    // Test match reasoning
    const reasoningInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Detailed reasoning for the match'
    );
    expect(reasoningInstances.length).toBeGreaterThan(0);

    // Test amount
    const amountInstances = root!.root.findAll(
      (node) => {
        if (node.type !== 'Text' || !node.props.children) return false;

        // toLocaleString('hu-HU') creates non-breaking spaces (char code 160)
        // Let's check by flattening children to a string, ignoring exact spaces if needed,
        // or just looking for '1 000 000 Ft' with whatever spaces it produced.
        // It's safer to just check if it contains 'Ft' and the numbers.

        let childrenStr = Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children);
        // Normalize spaces
        childrenStr = childrenStr.replace(/\s+/g, ' ').replace(/\u00A0/g, ' ');
        return childrenStr === 'Összeg: 1 000 000 Ft - 5 000 000 Ft';
      }
    );
    expect(amountInstances.length).toBeGreaterThan(0);
  });

  it('renders correctly with missing optional fields', () => {
    const onPressMock = jest.fn();

    const missingDataMatch: MatchWithGrant = {
      ...baseMatch,
      match_reasoning: null,
      grants: {
        ...baseMatch.grants,
        title: '',
        amount_min: null,
        amount_max: null,
      } as any // as any to bypass strict type check for title='' if needed, but in our case it's string so it's fine. Wait, let's remove grants entirely if possible?
    };

    // Alternatively, let's just make missingDataMatch lack title and amounts.
    missingDataMatch.grants = {
      ...baseMatch.grants,
      title: '',
      description: 'Fallback description',
      amount_min: null,
      amount_max: null,
    };

    let root: renderer.ReactTestRenderer | undefined;
    act(() => {
      root = renderer.create(<MatchCard item={missingDataMatch} onPress={onPressMock} />);
    });

    // Test fallback title
    const titleInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Ismeretlen pályázat'
    );
    expect(titleInstances.length).toBeGreaterThan(0);

    // Test fallback description
    const descInstances = root!.root.findAll(
      (node) => node.type === 'Text' && node.props.children === 'Fallback description'
    );
    expect(descInstances.length).toBeGreaterThan(0);

    // Verify amount is not rendered
    const amountInstances = root!.root.findAll(
      (node) => {
        if (node.type !== 'Text' || !node.props.children) return false;
        const childrenStr = Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children);
        return childrenStr.includes('Összeg:');
      }
    );
    expect(amountInstances.length).toBe(0);
  });

  it('renders amount correctly when only amount_min is present', () => {
    const onPressMock = jest.fn();

    const match: MatchWithGrant = {
      ...baseMatch,
      grants: {
        ...baseMatch.grants,
        amount_min: 500000,
        amount_max: null,
      }
    };

    let root: renderer.ReactTestRenderer | undefined;
    act(() => {
      root = renderer.create(<MatchCard item={match} onPress={onPressMock} />);
    });

    const amountInstances = root!.root.findAll(
      (node) => {
        if (node.type !== 'Text' || !node.props.children) return false;
        let childrenStr = Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children);
        childrenStr = childrenStr.replace(/\s+/g, ' ').replace(/\u00A0/g, ' ');
        return childrenStr === 'Összeg: legalább 500 000 Ft';
      }
    );
    expect(amountInstances.length).toBeGreaterThan(0);
  });

  it('renders amount correctly when only amount_max is present', () => {
    const onPressMock = jest.fn();

    const match: MatchWithGrant = {
      ...baseMatch,
      grants: {
        ...baseMatch.grants,
        amount_min: null,
        amount_max: 2000000,
      }
    };

    let root: renderer.ReactTestRenderer | undefined;
    act(() => {
      root = renderer.create(<MatchCard item={match} onPress={onPressMock} />);
    });

    const amountInstances = root!.root.findAll(
      (node) => {
        if (node.type !== 'Text' || !node.props.children) return false;
        let childrenStr = Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children);
        childrenStr = childrenStr.replace(/\s+/g, ' ').replace(/\u00A0/g, ' ');
        return childrenStr === 'Összeg: legfeljebb 2 000 000 Ft';
      }
    );
    expect(amountInstances.length).toBeGreaterThan(0);
  });

  it('calls onPress when the button is pressed', () => {
    const onPressMock = jest.fn();

    let root: renderer.ReactTestRenderer | undefined;
    act(() => {
      root = renderer.create(<MatchCard item={baseMatch} onPress={onPressMock} />);
    });

    // To safely trigger, we can just find the button that is supposed to be pressed
    // react-native-paper Button forwards onPress to TouchableRipple or similar.
    // Let's just find the node by text "Részletek" and traverse up to find onPress, or just use findByType.

    const btn = root!.root.find((node) => {
        return node.type === require('react-native-paper').Button || node.props.testID === 'details-button';
    });

    act(() => {
      btn.props.onPress();
    });

    expect(onPressMock).toHaveBeenCalledTimes(1);
  });
});

// Card 378073ce: the owner's cards said "1 Ft - 138 937 500 000 Ft" (a placeholder minimum and the
// programme budget as a maximum). The card now says what the data supports.
it('does not invent a range from a 1 Ft placeholder and a programme budget', async () => {
  const item = { id: 'm', business_id: 'b', grant_id: 'g', match_score: 70, match_reasoning: '', status: 'new', created_at: '', grants: { id: 'g', title: 'Kombinált keret', provider: 'GINOP Plusz', description: '', amount_min: 1, amount_max: 138937500000 } } as any;
  let tree: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MatchCard item={item} onPress={() => {}} />); });
  const json = JSON.stringify(tree!.toJSON());
  // The Text renders ["Összeg: ", "<amount line>"] as two children, so match the amount line itself.
  expect(json).toContain('keretösszeg 138 937 500 000 Ft');
  expect(json).not.toContain('1 Ft');
});

// Card 2428c38f: a match the latest scan did not re-score is labelled, not shown as fresh.
it('labels a stale match as a result of an earlier search', async () => {
  const item = { id: 'm1', business_id: 'b', grant_id: 'g', match_score: 50, match_reasoning: 'régi indoklás', status: 'stale', created_at: '', grants: { id: 'g', title: 'Régi pályázat', provider: 'X', description: '', amount_min: null, amount_max: null } } as any;
  let tree: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MatchCard item={item} onPress={() => {}} />); });
  const json = JSON.stringify(tree!.toJSON());
  expect(json).toContain('Korábbi keresés találata');
  expect(json).not.toContain('Egyezés: 50%');
});

// Péter's test 2026-11-07: the stale line was cut at "egyezés akk...", before the percentage.
it('the stale line may wrap, so its percentage stays visible', async () => {
  const item = { id: 'm1', business_id: 'b', grant_id: 'g', match_score: 50, match_reasoning: '', status: 'stale', created_at: '', grants: { id: 'g', title: 'Régi', provider: 'X', description: '', amount_min: null, amount_max: null } } as any;
  let tree: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MatchCard item={item} onPress={() => {}} />); });
  const node = tree!.root.findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string' && n.props.children.startsWith('Korábbi keresés találata'))[0];
  expect(node.props.children).toContain('50%');
  expect(node.props.numberOfLines).toBeGreaterThanOrEqual(2);
});

// Péter's test 2026-11-07 (P2-2, P2-3, the kind label).
describe('the open area, the kind label and the button column', () => {
  const { StyleSheet } = require('react-native');
  const item = (grant_type: string | null) => ({ id: 'm1', grant_id: 'g', business_id: 'b', match_score: 70, match_reasoning: 'Indoklás', status: 'new', created_at: '', grants: { id: 'g', title: 'Cím', provider: 'X', description: '', amount_min: null, amount_max: null, grant_type } }) as any;
  const mount = async (el: React.ReactElement) => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(el); });
    return tree!;
  };
  const openArea = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => n.props.testID === 'match-card-open' && typeof n.props.onPress === 'function')[0];

  it('a tap on the card body opens the details', async () => {
    const onPress = jest.fn();
    const tree = await mount(<MatchCard item={item('hitel')} onPress={onPress} />);
    act(() => { openArea(tree).props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('no button sits inside the open area, and the feedback does not open the details', async () => {
    const onPress = jest.fn();
    const tree = await mount(<MatchCard item={item('hitel')} onPress={onPress} rank={1} />);
    const inside = openArea(tree).findAll((n) => typeof n.props.accessibilityLabel === 'string' && /Részletek|Hasznos|Nem releváns/.test(n.props.accessibilityLabel));
    expect(inside).toHaveLength(0);
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Nem releváns találat').length).toBeGreaterThan(0);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('the card body keeps the title, the deadline and the text', async () => {
    const tree = await mount(<MatchCard item={item('hitel')} onPress={() => {}} />);
    const text = JSON.stringify(openArea(tree).findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string').map((n) => n.props.children));
    for (const t of ['Cím', 'Egyezés: 70%', 'Indoklás']) expect(text).toContain(t);
  });

  it.each([['hitel', 'Hitel'], ['Vissza nem térítendő támogatás (VNT)', 'Támogatás']])('%s shows %s on the card', async (grantType, label) => {
    const tree = await mount(<MatchCard item={item(grantType)} onPress={() => {}} />);
    expect(JSON.stringify(tree.toJSON())).toContain(`"${label}"`);
  });

  it.each([[null], ['Test']])('%p shows no label', async (grantType) => {
    const tree = await mount(<MatchCard item={item(grantType)} onPress={() => {}} />);
    expect(tree.root.findAll((n) => n.props.testID === 'grant-kind-badge')).toHaveLength(0);
  });

  // 16 px screen margin + 56 px button - 16 px card margin + 8 px gap.
  it('the actions keep out of the round search button column', async () => {
    const tree = await mount(<MatchCard item={item('hitel')} onPress={() => {}} />);
    const details = tree.root.findAll((n) => n.props.accessibilityLabel === 'Részletek: Cím')[0];
    let row: any = details;
    while (row && !(StyleSheet.flatten(row.props?.style)?.paddingRight >= 64)) row = row.parent;
    expect(row).toBeTruthy();
  });
});

// Card [A]: the deadline is on the card, expired ones in red.
describe('deadline line (card [A])', () => {
  const withDeadline = (deadline: string | null) => ({ id: 'm2', business_id: 'b', grant_id: 'g', match_score: 60, match_reasoning: '', status: 'new', created_at: '', grants: { id: 'g', title: 'Határidős pályázat', provider: 'X', description: '', amount_min: null, amount_max: null, deadline } } as any);
  const deadlineText = async (deadline: string | null) => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<MatchCard item={withDeadline(deadline)} onPress={() => {}} />); });
    const node = tree!.root.findAll((n) => n.props.testID === 'match-deadline' && typeof n.props.children === 'string')[0];
    return { text: node.props.children as string, style: JSON.stringify(node.props.style) };
  };

  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(2026, 9, 25, 10, 0, 0)); });
  afterEach(() => { jest.useRealTimers(); });

  it('shows the days left for an open grant', async () => {
    const { text } = await deadlineText(new Date(2026, 11, 30, 12).toISOString());
    expect(text).toBe('Beadás: 2026. 12. 30. (még 66 nap)');
  });

  it('marks an expired grant in red', async () => {
    const { text, style } = await deadlineText(new Date(2026, 9, 1, 12).toISOString());
    expect(text).toBe('Lejárt: 2026. 10. 01.');
    expect(style).toContain(tokens.bad);
  });

  it('says when there is no deadline', async () => {
    const { text } = await deadlineText(null);
    expect(text).toBe('Beadási határidő: nincs megadva');
  });
});

// Round 2 (Lumen P2-6, P2-7).
describe('round 2: the details button name and the stale subtitle contrast', () => {
  const { contrastRatio, textColor } = require('../../test-utils/contrast');
  const { StyleSheet } = require('react-native');

  it('the details button name starts with the word it shows, then names the grant', async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<MatchCard item={{ id: 'm', business_id: 'b', grant_id: 'g', match_score: 70, match_reasoning: '', status: 'new', created_at: '', grants: { id: 'g', title: 'GINOP Plusz', provider: 'X', description: '', amount_min: null, amount_max: null } } as any} onPress={() => {}} />); });
    const labels = tree!.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /GINOP Plusz/.test(n.props.accessibilityLabel)).map((n) => n.props.accessibilityLabel);
    expect(labels).toContain('Részletek: GINOP Plusz');
  });

  // Round 6 follow-up (Ellenőr 9293): the stale card faded its text with opacity 0.75; four of eight colours fell under
  // AA. Now nothing on the card fades, the card has its own background, and every text colour is AA on it.
  it.each([
    ['expired', -3],
    ['soon', 5],
    ['normal', 40],
  ])('a stale card (%s deadline): no opacity anywhere, and its texts are AA on its background', async (_tone, days) => {
    const deadline = new Date(Date.now() + (days as number) * 864e5).toISOString().slice(0, 10);
    const item = { id: 'm1', business_id: 'b', grant_id: 'g', match_score: 50, match_reasoning: 'Régi indoklás', status: 'stale', created_at: '', grants: { id: 'g', title: 'Régi pályázat', provider: 'Kiíró', description: '', amount_min: 1000000, amount_max: 5000000, deadline } } as any;
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<MatchCard item={item} onPress={() => {}} />); });
    // host elements only: a composite passes the same style down
    const hosts = tree.root.findAll((n) => typeof n.type === 'string');
    const opacities = hosts.map((n) => StyleSheet.flatten(n.props?.style)?.opacity).filter((o) => typeof o === 'number' && o < 1);
    expect(opacities).toEqual([]);
    const card = tree.root.findAll((n) => typeof n.type !== 'string' && StyleSheet.flatten(n.props?.style)?.backgroundColor === STALE_CARD_BG);
    expect(card.length).toBeGreaterThan(0);
    const colours = hosts
      .filter((n) => typeof n.props.children === 'string' || (Array.isArray(n.props.children) && n.props.children.every((c: unknown) => typeof c === 'string')))
      .map((n) => ({ text: [n.props.children].flat().join(''), color: textColor(n.props.style) }))
      .filter((x) => /^#[0-9a-f]{6}$/i.test(x.color));
    // the deadline, the provider, the stale line and the amount are all among them
    expect(colours.map((x) => x.text).join(' | ')).toMatch(/Korábbi keresés találata/);
    expect(colours.some((x) => x.text.startsWith('Összeg'))).toBe(true);
    for (const x of colours) expect([x.text, contrastRatio(x.color, STALE_CARD_BG) >= 4.5]).toEqual([x.text, true]);
    act(() => tree.unmount());
  });
});

// Round 11-21 (#2): the "Új" label of a match that came in after the previous visit.
describe('round 11-21: the "Új" label', () => {
  const { contrastRatio } = require('../../test-utils/contrast');
  const { NEW_BADGE_BG } = require('../MatchCard');
  const item = (grantType: string | null, status = 'new') =>
    ({ id: 'm', business_id: 'b', grant_id: 'g', match_score: 70, match_reasoning: '', status, created_at: '2026-11-21T09:00:00Z', grants: { id: 'g', title: 'GINOP Plusz', provider: 'X', description: '', grant_type: grantType, amount_min: null, amount_max: null } }) as any;
  const render = async (props: Record<string, unknown>) => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<MatchCard onPress={() => {}} {...(props as any)} />); });
    return tree!;
  };
  const badges = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'match-new-badge');

  it('shows "Új" only when the card is new, next to the kind label', async () => {
    const fresh = await render({ item: item('Vissza nem térítendő támogatás (VNT)'), isNew: true });
    expect(badges(fresh)).toHaveLength(1);
    expect(fresh.root.findAll((n) => typeof n.type === 'string' && n.props.children === 'Új').length).toBeGreaterThan(0);
    expect(fresh.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'grant-kind-badge')).toHaveLength(1);
    expect(badges(fresh)[0].props.accessibilityLabel).toBe('Új találat a legutóbbi látogatásod óta');
    expect(badges(await render({ item: item('Vissza nem térítendő támogatás (VNT)') }))).toHaveLength(0);
    expect(badges(await render({ item: item('Vissza nem térítendő támogatás (VNT)'), isNew: false }))).toHaveLength(0);
  });

  it('a new card without a kind label still gets the label, and the title keeps the row\'s spacing', async () => {
    const tree = await render({ item: item(null), isNew: true });
    expect(badges(tree)).toHaveLength(1);
    const title = tree.root.findAll((n) => n.props.title === 'GINOP Plusz' && n.props.style)[0];
    expect(title.props.style.paddingTop).toBe(4);
  });

  it('the label text stays at least 4.5:1 on the label (the stale card no longer fades it)', () => {
    expect(contrastRatio(tokens.onFill, NEW_BADGE_BG)).toBeGreaterThanOrEqual(4.5);
  });
});

// Round 6 (Lumen P2-1): "Részletek" is the main action of a fresh card; the two answers are quiet text buttons.
describe('the card actions (round 6, P2-1)', () => {
  const card = (status: string) => ({ id: 'm1', grant_id: 'g', business_id: 'b', match_score: 70, match_reasoning: 'Indoklás', status, created_at: '', grants: { id: 'g', title: 'Cím', provider: 'X', description: '', amount_min: null, amount_max: null, grant_type: null } }) as any;
  const mountCard = async (status: string) => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<MatchCard item={card(status)} onPress={() => {}} rank={1} />); });
    return tree;
  };
  const byLabel = (tree: renderer.ReactTestRenderer, label: string) => tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.type !== 'string' && n.props.mode !== undefined)[0];
  const heightOf = (node: any) => {
    const { StyleSheet } = require('react-native');
    return StyleSheet.flatten(node.props.contentStyle)?.minHeight;
  };

  it('a fresh card: Részletek is filled, the answers are text buttons, all three 44 px tall', async () => {
    const tree = await mountCard('new');
    expect(byLabel(tree, 'Részletek: Cím').props.mode).toBe('contained');
    expect(byLabel(tree, 'Hasznos találat').props.mode).toBe('text');
    expect(byLabel(tree, 'Nem releváns találat').props.mode).toBe('text');
    for (const l of ['Részletek: Cím', 'Hasznos találat', 'Nem releváns találat']) expect(heightOf(byLabel(tree, l))).toBeGreaterThanOrEqual(44);
    act(() => tree.unmount());
  });

  it('a stale card keeps the outlined Részletek (white on the faded blue would be under AA)', async () => {
    const tree = await mountCard('stale');
    expect(byLabel(tree, 'Részletek: Cím').props.mode).toBe('outlined');
    act(() => tree.unmount());
  });

  it('the answers keep their icon and visible label', async () => {
    const tree = await mountCard('new');
    expect(byLabel(tree, 'Hasznos találat').props.icon).toBe('thumb-up-outline');
    expect(byLabel(tree, 'Hasznos találat').props.children).toBe('Hasznos');
    expect(byLabel(tree, 'Nem releváns találat').props.children).toBe('Nem releváns');
    act(() => tree.unmount());
  });
});

// UX round 2026-12-03 (Lumen #2): score and deadline as labels, the reason readable, the amount not in the link blue.
describe('UX round 2026-12-03: the card labels', () => {
  const { contrastRatio, textColor } = require('../../test-utils/contrast');
  const { scorePillColors, DEADLINE_PILL_BG } = require('../MatchCard');
  const { BRAND_BLUE } = require('../../config/brand');
  const item = (over: any = {}) => ({ id: 'm', business_id: 'b', grant_id: 'g', match_score: 85, match_reasoning: 'Indoklás', status: 'new', created_at: '', grants: { id: 'g', title: 'Cím', provider: 'Kiíró', description: '', amount_min: 1000000, amount_max: 5000000, deadline: new Date(Date.now() + 40 * 864e5).toISOString() }, ...over }) as any;
  const render = async (it: any) => { let t!: renderer.ReactTestRenderer; await act(async () => { t = renderer.create(<MatchCard item={it} onPress={() => {}} rank={1} />); }); return t; };

  it.each([[95], [80], [79], [60], [59], [10]])('the score %i%% label is AA on its own background', (score) => {
    const { bg, fg } = scorePillColors(score as number);
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['expired', tokens.bad],
    ['soon', tokens.warn],
    ['normal', tokens.ink2],
    ['unknown', tokens.ink3],
  ])('the %s deadline colour is AA on its label background', (tone, fg) => {
    expect(contrastRatio(fg as string, (DEADLINE_PILL_BG as any)[tone as string])).toBeGreaterThanOrEqual(4.5);
  });

  it('a fresh card shows the score as a label next to the deadline label; a stale card shows only the deadline label', async () => {
    const fresh = await render(item());
    expect(fresh.root.findAllByProps({ testID: 'match-score-pill' }).length).toBeGreaterThan(0);
    expect(fresh.root.findAllByProps({ testID: 'match-deadline-pill' }).length).toBeGreaterThan(0);
    const stale = await render(item({ status: 'stale' }));
    expect(stale.root.findAllByProps({ testID: 'match-score-pill' })).toHaveLength(0);
    expect(stale.root.findAllByProps({ testID: 'match-deadline-pill' }).length).toBeGreaterThan(0);
  });

  it('the reason is 14 px text (bodyMedium) of at most four lines', async () => {
    const t = await render(item());
    const reason = t.root.findAll((n) => n.props.children === 'Indoklás' && n.props.variant);
    expect(reason[0].props.variant).toBe('bodyMedium');
    expect(reason[0].props.numberOfLines).toBe(4);
  });

  it('the amount is not in the link blue, and it is AA on the card surface', async () => {
    const t = await render(item());
    const amount = t.root.findAll((n) => typeof n.type === 'string' && [n.props.children].flat().join('').startsWith('Összeg:'))[0];
    const c = textColor(amount.props.style);
    expect(c.toLowerCase()).not.toBe(BRAND_BLUE.toLowerCase());
    expect(contrastRatio(c, tokens.surface)).toBeGreaterThanOrEqual(4.5);
  });
});
