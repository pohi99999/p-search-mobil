import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { AMOUNT_MIN_WIDTH, CONDITIONS_UNREAD, MatchCard, NEW_BADGE_BG, STALE_CARD_BG, amountInPieces, dayBoxColors, dayBoxText } from '../MatchCard';
import { MatchFeedback, QUIET_SELECTED_BG } from '../MatchFeedback';
import { formatDeadline } from '../../lib/deadline';
import { contrastRatio, textColor } from '../../test-utils/contrast';
import type { MatchWithGrant } from '../../hooks/useHomeData';
import { tokens } from '../../config/tokens';
import { resetMatchFeedbackStoreForTest } from '../../lib/matchFeedbackStore';

// (the events service, which saves a feedback press, is mocked for every suite in setupJest.js)

// "B) Idővonal" (Péter 20098, Marveen 10667): the timeline card. The earlier rounds' rules this file guarded stay, in
// the new card's terms: no invented amounts (378073ce), a stale match says so and fades nothing (2428c38f, 9293), the
// deadline leads ([A]), the open area holds no button (P2-2), "Új" (11-21 #2), the feedback stays on every card ([G2]).

// calendar days: 207 times 24 hours crosses the spring clock change, and late in the evening that is a day more
const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString();
};
const match = (over: Partial<MatchWithGrant> = {}, grants: Record<string, unknown> = {}): MatchWithGrant =>
  ({
    id: 'm1',
    business_id: 'b1',
    grant_id: 'g1',
    match_score: 85,
    match_reasoning: 'Indoklás',
    status: 'new',
    created_at: '2026-12-01',
    ...over,
    grants: {
      id: 'g1',
      title: 'Zöld Energia Hitelprogram',
      description: 'Leírás',
      provider: 'Kiíró',
      grant_type: 'hitel',
      amount_min: 10_000_000,
      amount_max: 100_000_000,
      deadline: day(9),
      ...grants,
    },
  }) as unknown as MatchWithGrant;

const render = (props: Partial<React.ComponentProps<typeof MatchCard>> & { item?: MatchWithGrant } = {}) => {
  const onPress = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(<MatchCard item={props.item ?? match()} onPress={onPress} {...props} />);
  });
  return { t, onPress };
};
const host = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const textOf = (n: renderer.ReactTestInstance) => [n.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
/** All text under a node, in order. */
const allText = (n: renderer.ReactTestInstance) => n.findAll((x) => typeof x.type === 'string' && textOf(x) !== '').map(textOf).join('');
const open = (t: renderer.ReactTestRenderer) => t.root.findAll((n) => n.props.testID === 'match-card-open' && typeof n.props.onPress === 'function')[0];

/** Every host text with its own colour, measured against the nearest background above it (or the card's). */
function textContrasts(t: renderer.ReactTestRenderer, cardBg: string) {
  const out: { text: string; ratio: number }[] = [];
  for (const n of t.root.findAll((x) => typeof x.type === 'string' && textOf(x) !== '')) {
    const color = textColor(n.props.style);
    if (!/^#[0-9a-f]{6}$/i.test(color)) continue;
    let bg = cardBg;
    for (let p: renderer.ReactTestInstance | null = n.parent; p; p = p.parent) {
      const b = (StyleSheet.flatten(p.props?.style) as { backgroundColor?: string } | undefined)?.backgroundColor;
      if (typeof p.type === 'string' && typeof b === 'string' && /^#[0-9a-f]{6}$/i.test(b)) { bg = b; break; }
    }
    out.push({ text: textOf(n), ratio: contrastRatio(color, bg) });
  }
  return out;
}

beforeEach(() => jest.useFakeTimers());
// The feedback store is module state: an answer pressed in one test must not become another test's answer.
afterEach(() => {
  resetMatchFeedbackStoreForTest();
  jest.useRealTimers();
});

describe('the timeline card', () => {
  it('shows the days, the title, the kind, the score and the short amount', () => {
    const { t } = render();
    expect(textOf(host(t, 'match-day-big')[0])).toBe('9');
    expect(textOf(host(t, 'match-title')[0])).toBe('Zöld Energia Hitelprogram');
    expect(t.root.findAll((n) => typeof n.type === 'string' && textOf(n) === 'Hitel').length).toBeGreaterThan(0);
    expect(allText(host(t, 'match-score')[0])).toContain('85%');
    expect(textOf(host(t, 'match-amount')[0])).toBe('10–100 M Ft');
  });

  it('missing fields: a fallback title, no amount, "nincs határidő"', () => {
    const { t } = render({ item: match({}, { title: null, amount_min: null, amount_max: null, deadline: null, grant_type: null }) });
    expect(textOf(host(t, 'match-title')[0])).toBe('Ismeretlen pályázat');
    expect(host(t, 'match-amount')).toHaveLength(0);
    expect(textOf(host(t, 'match-day-big')[0])).toBe('nincs');
  });

  it.each([
    [null, 150_000_000, 'max. 150 M Ft'],
    [5_000_000, null, 'min. 5 M Ft'],
    // card 378073ce: a 1 Ft placeholder and a programme budget are never a range
    [1, 138_937_500_000, 'keret 138,9 Mrd Ft'],
  ])('the amount from min %p and max %p is "%s"', (amount_min, amount_max, text) => {
    const { t } = render({ item: match({}, { amount_min, amount_max }) });
    expect(textOf(host(t, 'match-amount')[0])).toBe(text);
  });

  it('a tap anywhere on the card body opens the details; it is one button named by what it shows', () => {
    const { t, onPress } = render({ isNew: true });
    const area = open(t);
    act(() => area.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(area.props.accessibilityRole).toBe('button');
    expect(area.props.accessibilityHint).toBe('Megnyitja a részleteket');
    // voice control: the name starts with what the card shows first
    expect(area.props.accessibilityLabel).toMatch(/^Új\. Zöld Energia Hitelprogram\. Még 9 nap a beadásig/);
    expect(area.props.accessibilityLabel).toContain('Egyezés 85%');
    expect(area.props.accessibilityLabel).toContain('Összeg: 10–100 millió forint');
  });

  // The web: the card open in the wide layout's side panel is marked current (accessibilityState does not reach the DOM).
  it('the card open in the side panel is aria-current; the others carry no aria-current', () => {
    const on = open(render({ selected: true }).t);
    expect(on.props.accessibilityState).toEqual({ selected: true });
    expect(on.props['aria-current']).toBe('true');
    expect(open(render({ selected: false }).t).props['aria-current']).toBeUndefined();
  });

  it('no button inside the open area; the feedback sits outside it and does not open the details', () => {
    const { t, onPress } = render({ rank: 2 });
    const area = open(t);
    // the open area's own inner nodes carry its role and name; any other button inside would be a nested one
    const nested = area.findAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel !== area.props.accessibilityLabel);
    expect(nested).toHaveLength(0);
    expect(area.findAll((n) => typeof n.props.accessibilityLabel === 'string' && /Hasznos|Nem releváns/.test(n.props.accessibilityLabel))).toHaveLength(0);
    const useful = t.root.findAll((n) => n.props.testID === 'feedback-useful-m1' && typeof n.props.onPress === 'function')[0];
    expect(area.findAll((n) => n === useful)).toHaveLength(0);
    act(() => { useful.props.onPress(); });
    expect(onPress).not.toHaveBeenCalled();
  });

  it('the feedback only when the card knows its rank ([G2])', () => {
    expect(render().t.root.findAll((n) => n.props.testID === 'feedback-useful-m1')).toHaveLength(0);
    expect(render({ rank: 1 }).t.root.findAll((n) => n.props.testID === 'feedback-useful-m1').length).toBeGreaterThan(0);
  });

  // Calls that differ only at the end of a long title looked the same at three lines (2027-01-01).
  it('the title may take six lines; the reasoning is on the details, not on the list', () => {
    const { t } = render();
    expect(host(t, 'match-title')[0].props.numberOfLines).toBe(6);
    expect(t.root.findAll((n) => typeof n.type === 'string' && textOf(n) === 'Indoklás')).toHaveLength(0);
  });
});

// Owner, Telegram 23028 (2027-01-01): a lower card, the amount in the row of the two thumbs.
describe('the amount beside the two thumbs', () => {
  type Box = { marginTop?: number; marginBottom?: number; paddingBottom?: number; paddingRight?: number; paddingHorizontal?: number; width?: number; height?: number; pointerEvents?: string; flexWrap?: string; flexBasis?: number; flexShrink?: number };
  const style = (n: renderer.ReactTestInstance) => (StyleSheet.flatten(n.props.style) ?? {}) as Box;
  const inside = (t: renderer.ReactTestRenderer, id: string, outer: string) => host(t, outer)[0].findAll((n) => typeof n.type === 'string' && n.props.testID === id).length;

  it('stands there once, in the open area, and the thumbs lie over the place kept free for them', () => {
    const { t, onPress } = render({ rank: 1 });
    expect(host(t, 'match-amount')).toHaveLength(1);
    expect(inside(t, 'match-amount', 'match-amount-row')).toBe(1);
    expect(open(t).findAll((n) => typeof n.type === 'string' && n.props.testID === 'match-amount-row')).toHaveLength(1);
    const foot = style(host(t, 'match-foot')[0]);
    const place = style(host(t, 'match-amount-row')[0].findAll((n) => typeof n.type === 'string' && style(n).height === 44)[0]);
    const row = style(host(t, 'match-row')[0]);
    const feedback = StyleSheet.flatten(t.root.findByType(MatchFeedback).props.style) as Box;
    // the foot is drawn up by exactly the height kept free: the thumbs' 44 px and the space under them
    expect(foot.marginTop).toBe(-(place.height! + row.paddingBottom!));
    expect(feedback.paddingBottom).toBe(row.paddingBottom);
    // and the place is as wide as the thumbs (44 + 4 + 44) up to the card's edge
    expect(place.width! + row.paddingHorizontal!).toBe(44 + 4 + 44 + feedback.paddingRight!);
    // beside the thumbs a tap reaches the card under the foot
    expect(foot.pointerEvents).toBe('box-none');
    expect(feedback.pointerEvents).toBe('box-none');
    act(() => open(t).props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('the day box is centred beside what stands above that row', () => {
    expect(style(host(render({ rank: 1 }).t, 'match-day-box')[0]).marginBottom).toBe(44);
    expect(style(host(render().t, 'match-day-box')[0]).marginBottom).toBeUndefined();
  });

  it.each([
    ['without an amount', { item: match({}, { amount_min: null, amount_max: null }), rank: 1 }, 0],
    ['without thumbs (the full list)', {}, 1],
    ['where the row says that the conditions were not checked', { item: match({ conditions_unread: true } as Partial<MatchWithGrant>), rank: 1 }, 1],
  ] as const)('%s the card is as it was', (_name, props, amounts) => {
    const { t } = render(props as Parameters<typeof render>[0]);
    expect(host(t, 'match-amount')).toHaveLength(amounts);
    expect(host(t, 'match-amount-row')).toHaveLength(0);
    expect(style(host(t, 'match-foot')[0]).marginTop).toBeUndefined();
    expect(style(host(t, 'match-row')[0]).paddingBottom).toBe(10);
  });

  it('a long amount breaks between its parts only', () => {
    const pieces = (text: string) => amountInPieces(text).split(' ').map((p) => p.replace(/\u00a0/g, ' '));
    expect(pieces('150 M Ft – 1 Mrd Ft')).toEqual(['150 M Ft –', '1 Mrd Ft']);
    expect(pieces('keret 138,9 Mrd Ft')).toEqual(['keret', '138,9 Mrd Ft']);
    expect(pieces('max. 150 M Ft')).toEqual(['max.', '150 M Ft']);
    expect(pieces('min. 5 M Ft')).toEqual(['min.', '5 M Ft']);
    expect(pieces('30–100 M Ft')).toEqual(['30–100 M Ft']);
    // at twice the font "138,9 Mrd Ft" ran out of a 360 px card: there any space may break
    expect(amountInPieces('keret 138,9 Mrd Ft', 1.5)).toContain('\u00a0');
    expect(amountInPieces('keret 138,9 Mrd Ft', 2)).toBe('keret 138,9 Mrd Ft');
  });

  it('at a larger font it asks for more room, and the thumbs go under it where there is none', () => {
    const spy = jest.spyOn(require('react-native'), 'useWindowDimensions');
    try {
      for (const [fontScale, basis] of [[1, AMOUNT_MIN_WIDTH], [1.3, AMOUNT_MIN_WIDTH * 1.3], [2, AMOUNT_MIN_WIDTH * 2], [0.85, AMOUNT_MIN_WIDTH]]) {
        spy.mockReturnValue({ width: 360, height: 640, scale: 2, fontScale });
        const { t } = render({ rank: 1 });
        const amount = style(host(t, 'match-amount')[0]);
        expect([fontScale, amount.flexBasis]).toEqual([fontScale, basis]);
        expect(amount.flexShrink).toBe(1);
        expect(style(host(t, 'match-amount-row')[0]).flexWrap).toBe('wrap');
        expect(host(t, 'match-amount')[0].props.numberOfLines).toBeUndefined();
        expect(/\u00a0/.test(textOf(host(t, 'match-amount')[0]))).toBe(fontScale <= 1.5);
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the day box (quick fix 5: the days lead, the date goes to the details)', () => {
  it.each([
    [-3, 'Lejárt'],
    [0, 'ma'],
    [5, '5'],
    [20, '20'],
    [207, '207'],
  ])('%i days: "%s", readable on its box', (n, big) => {
    const info = formatDeadline(day(n));
    expect(dayBoxText(info).big).toBe(big);
    const c = dayBoxColors(info);
    expect(contrastRatio(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(tokens.ink2, c.bg)).toBeGreaterThanOrEqual(4.5); // the small "nap"
  });

  it('closer is warmer: under 14 days warn, within 30 saffron, later quiet', () => {
    expect(dayBoxColors(formatDeadline(day(5))).fg).toBe(tokens.warn);
    expect(dayBoxColors(formatDeadline(day(20))).fg).toBe(tokens.accent);
    expect(dayBoxColors(formatDeadline(day(60))).fg).toBe(tokens.ink);
    expect(dayBoxColors(formatDeadline(day(-1))).fg).toBe(tokens.bad);
  });

  it('it is read with the date', () => {
    const info = formatDeadline(day(9));
    expect(dayBoxText(info).spoken).toBe(`Még 9 nap a beadásig, ${info.date}`);
  });
});

describe('a stale match (card 2428c38f, Ellenőr 9293)', () => {
  const stale = (days: number) => match({ status: 'stale', match_score: 50 }, { deadline: day(days) });

  it('says it is an older result with its old score, may wrap, and draws no score bar', () => {
    const { t } = render({ item: stale(40) });
    const line = host(t, 'match-stale-line')[0];
    expect(textOf(line)).toBe('Korábbi keresés találata (egyezés akkor: 50%)');
    expect(line.props.numberOfLines).toBeUndefined();
    expect(host(t, 'match-score')).toHaveLength(0);
  });

  it.each([-3, 5, 40])('deadline in %i days: nothing fades, and every text is AA on its own background', (days) => {
    const { t } = render({ item: stale(days) });
    const hosts = t.root.findAll((n) => typeof n.type === 'string');
    expect(hosts.map((n) => (StyleSheet.flatten(n.props?.style) as { opacity?: number } | undefined)?.opacity).filter((o) => typeof o === 'number' && o < 1)).toEqual([]);
    expect(hosts.some((n) => (StyleSheet.flatten(n.props?.style) as { backgroundColor?: string } | undefined)?.backgroundColor === STALE_CARD_BG)).toBe(true);
    const all = textContrasts(t, STALE_CARD_BG);
    expect(all.map((x) => x.text)).toEqual(expect.arrayContaining(['Korábbi keresés találata (egyezés akkor: 50%)', '10–100 M Ft']));
    for (const x of all) expect([x.text, x.ratio >= 4.5]).toEqual([x.text, true]);
  });
});

describe('a fresh card is AA everywhere', () => {
  it.each([95, 80, 79, 60, 59, 10])('score %i%%: every text on its own background', (score) => {
    const { t } = render({ item: match({ match_score: score }), isNew: true });
    for (const x of textContrasts(t, tokens.surface)) expect([x.text, x.ratio >= 4.5]).toEqual([x.text, true]);
  });
});

describe('the "Új" label (round 11-21 #2)', () => {
  it('only on a new card', () => {
    expect(host(render({ isNew: true }).t, 'match-new-badge')).toHaveLength(1);
    expect(host(render({ isNew: false }).t, 'match-new-badge')).toHaveLength(0);
  });

  it('is readable on its label', () => {
    expect(contrastRatio(tokens.onFill, NEW_BADGE_BG)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the quiet feedback (Marveen 10667: on every card, quiet, the card stays the main action)', () => {
  it('two named 44 px icons; a chosen answer is a grey step, not the main colour', () => {
    const item = match({ feedback: 'not_relevant' } as Partial<MatchWithGrant>);
    const { t } = render({ item, rank: 1 });
    const btn = (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
    const useful = btn('feedback-useful-m1');
    const notRel = btn('feedback-not-relevant-m1');
    expect([useful.props.accessibilityLabel, notRel.props.accessibilityLabel]).toEqual(['Hasznos találat', 'Nem releváns találat']);
    for (const b of [useful, notRel]) {
      const st = StyleSheet.flatten(b.props.style) as { width?: number; height?: number };
      expect([st.width, st.height]).toEqual([44, 44]);
    }
    expect(notRel.props.accessibilityState.selected).toBe(true);
    // the web: React Native Web drops accessibilityState, so the state also goes as aria-* (measured 12-05)
    expect([useful.props['aria-pressed'], notRel.props['aria-pressed']]).toEqual([false, true]);
    expect(notRel.props['aria-busy']).toBe(false);
    expect(notRel.props.containerColor).toBe(QUIET_SELECTED_BG);
    expect(notRel.props.containerColor).not.toBe(tokens.fill);
    // Ellenőr 10677 (M1b): the grey step must differ from the card it sits on, or only the filled icon would show it.
    expect([tokens.surface, tokens.bg]).not.toContain(QUIET_SELECTED_BG);
    expect(contrastRatio(QUIET_SELECTED_BG, tokens.surface)).toBeGreaterThanOrEqual(1.5);
    expect(notRel.props.icon).toBe('thumb-down');
    expect(useful.props.icon).toBe('thumb-up-outline');
    // the chosen icon is readable on its grey step (a non-text graphic needs 3:1; it meets text AA)
    expect(contrastRatio(notRel.props.iconColor, QUIET_SELECTED_BG)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(useful.props.iconColor, tokens.surface)).toBeGreaterThanOrEqual(4.5);
  });
});

it('round 12-10 (C1): a call that opens later shows the opening day on the card and in its spoken name', () => {
  const { t } = render({ item: match({}, { opens_at: day(60), deadline: day(300) }) });
  expect(allText(host(t, 'match-day-box')[0])).toMatch(/^[a-záéíóöőúüű]+\. \d+\.nyílik$/);
  expect(open(t).props.accessibilityLabel).toContain('Nyílik: ');
  expect(open(t).props.accessibilityLabel).not.toContain('nap a beadásig');
});

describe('round 12-10 (C3): a match without a percentage', () => {
  const REASON = 'Kizáró ok: éves árbevétel, saját tőke';

  it('a surely excluded grant says why, on the card and in its spoken name, and shows no percentage', () => {
    const { t } = render({ item: match({ exclusion_reason: REASON }) });
    expect(allText(host(t, 'match-excluded')[0]).replace(/\u00a0/g, ' ')).toContain(REASON);
    expect(host(t, 'match-score')).toHaveLength(0);
    expect(open(t).props.accessibilityLabel).toContain(REASON);
    expect(open(t).props.accessibilityLabel).not.toMatch(/%/);
  });

  it('an earlier one neither', () => {
    const { t } = render({ item: match({ exclusion_reason: REASON, status: 'stale' }) });
    expect(textOf(host(t, 'match-stale-line')[0])).toBe('Korábbi keresés találata');
    expect(open(t).props.accessibilityLabel).not.toMatch(/%/);
  });

  it('one that waits for its score says so instead of 0%', () => {
    const { t } = render({ item: match({ match_score: 0, awaits_score: true, exclusion_reason: null }) });
    expect(textOf(host(t, 'match-awaits-score')[0])).toBe('Az egyezést a következő keresés számolja ki.');
    expect(host(t, 'match-score')).toHaveLength(0);
    expect(open(t).props.accessibilityLabel).not.toMatch(/%/);
  });

  it('every text of both is readable', () => {
    for (const over of [{ exclusion_reason: REASON }, { match_score: 0, awaits_score: true }]) {
      for (const { text, ratio } of textContrasts(render({ item: match(over) }).t, tokens.surface)) expect([text, ratio >= 4.5]).toEqual([text, true]);
    }
  });
});

// Round 12-10 (Marveen 11533): a call we have not read says so, quietly, beside the two icons.
describe('MatchCard, conditions not checked yet', () => {
  const unread = (over: Partial<MatchWithGrant> = {}, grants: Record<string, unknown> = {}) => render({ item: match({ conditions_unread: true, ...over }, grants), rank: 1 }).t;
  const shown = (t: renderer.ReactTestRenderer) => host(t, 'match-conditions-unread').map(textOf);

  it('says it on the card and in its name, once for a screen reader', () => {
    const t = unread();
    expect(shown(t)).toEqual([CONDITIONS_UNREAD]);
    expect(open(t).props.accessibilityLabel.split('. ').filter((s: string) => s === CONDITIONS_UNREAD)).toHaveLength(1);
    expect(host(t, 'match-conditions-unread')[0].props).toMatchObject({ 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' });
  });

  it('stands in the row of the two icons, outside the open area, so the card does not grow', () => {
    const line = host(unread(), 'match-conditions-unread')[0];
    let row = line.parent;
    while (row && StyleSheet.flatten(row.props.style)?.flexDirection !== 'row') row = row.parent;
    expect(row!.findAll((n) => n.props.testID === 'feedback-useful-m1').length).toBeGreaterThan(0);
    expect(row!.findAll((n) => n.props.testID === 'match-card-open')).toHaveLength(0);
  });

  // Ellenőr 11575: without any of these the message ran 115 px off a 320 px screen at x2 (measured there).
  it('leaves room for "could not be saved": the row wraps, the text may be narrow, the icons\' block gives way', () => {
    const t = unread();
    const line = host(t, 'match-conditions-unread')[0];
    let row = line.parent;
    while (row && StyleSheet.flatten(row.props.style)?.flexDirection !== 'row') row = row.parent;
    expect(StyleSheet.flatten(row!.props.style).flexWrap).toBe('wrap');
    const text = StyleSheet.flatten(line.props.style);
    expect(text.flexShrink).toBe(1);
    // the text and the two 44 px icons fit one line of the narrowest card (320 - 2 * 16 px)
    expect((text.flexBasis as number) + 2 * 44 + 16).toBeLessThanOrEqual(288);
    expect(StyleSheet.flatten(t.root.findByType(MatchFeedback).props.style).flexShrink).toBe(1);
  });

  it('is quiet (the secondary text colour), and readable on both card surfaces', () => {
    expect(textColor(host(unread(), 'match-conditions-unread')[0].props.style)).toBe(tokens.ink2);
    for (const bg of [tokens.surface, STALE_CARD_BG]) expect(contrastRatio(tokens.ink2, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('is not there for a call we have read, a closed grant, or one the last search did check', () => {
    expect(shown(render({ rank: 1 }).t)).toEqual([]);
    expect(shown(unread({}, { deadline: day(-2) }))).toEqual([]);
    const stored = unread({ match_score: 0, match_reasoning: 'Kizáró ok: a megvalósítás helye' });
    expect(shown(stored)).toEqual([]);
    expect(open(stored).props.accessibilityLabel).not.toContain(CONDITIONS_UNREAD);
  });
});
