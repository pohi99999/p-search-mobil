// Round 12-24 (D2, owner decision 21713): the full, searchable list of open calls on a free account too, and what it must
// not open with it: the plan and the document stay Pro, and a call with no match leads to neither, on any account.
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { FlatList, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ALL_GRANTS_NONE, AllGrantsScreen, NOT_CHECKED, OTHER_CALLS_NOTE, OTHER_CALLS_TITLE, SEARCH_TIP } from '../AllGrantsScreen';
import { GrantDetailScreen, NOT_A_MATCH } from '../GrantDetailScreen';
import { MatchListControls } from '../../components/home/MatchListControls';
import { NO_SCORE } from '../../components/MatchCard';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { useActionPlan } from '../../hooks/useActionPlan';
import { loadCallTexts, resetCallTextsForTest } from '../../lib/callTexts';
import { fetchGrantFreshness } from '../../lib/grantFreshness';
import { listedOnly } from '../../lib/listedGrant';
import { trackCalls } from '../../test-utils/events';

jest.mock('../../context/BillingContext', () => ({ useBilling: jest.fn() }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: jest.fn() }));
jest.mock('../../hooks/useActionPlan', () => ({ useActionPlan: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

// A small database: it applies the filters it is asked for, so a call that is over is really there to be left out.
type Row = Record<string, any>;
let mockTables: Record<string, Row[]> = {};
let mockFailing: string | null = null;
const mockInvoke = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    from: (table: string) => {
      let rows = [...(mockTables[table] ?? [])];
      const answer = (data: unknown) => (mockFailing === table ? { data: null, count: null, error: { message: 'Failed to fetch' } } : { data, count: rows.length, error: null });
      const q: any = {
        select: () => q,
        order: () => q,
        limit: () => q,
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
        is: (c: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) === v); return q; },
        or: (f: string) => {
          const from = f.split('deadline.gte.')[1];
          rows = rows.filter((r) => r.deadline === null || r.deadline >= from);
          return q;
        },
        maybeSingle: () => Promise.resolve(answer(rows[0] ?? null)),
        then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(answer(rows)).then(ok, no),
      };
      return q;
    },
  },
}));

const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const grant = (id: string, title: string, days: number | null, over: Row = {}): Row => ({
  id, title, description: 'Leírás.', provider: 'GINOP', grant_type: 'hitel', amount_min: null, amount_max: null, updated_at: '2026-12-24T05:00:00Z',
  deadline: days === null ? null : inDays(days), eligibility_criteria: null, source_url: 'https://www.palyazat.gov.hu/', created_at: '', source_closed_at: null, ...over,
});
const match = (grantId: string, score: number, over: Row = {}): Row => ({
  id: `m-${grantId}`, business_id: 'b', grant_id: grantId, match_score: score, match_reasoning: 'Illik hozzád.', status: 'new', created_at: '', feedback: null, ...over,
});

const navigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), navigate: jest.fn(), popTo: jest.fn() } as any;
let tree: renderer.ReactTestRenderer | undefined;
async function show(screen: React.ReactElement, bottom = 0) {
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom } }}>
        <PaperProvider>{screen}</PaperProvider>
      </SafeAreaProvider>,
    );
  });
  await act(async () => {});
}
const showList = () => show(<AllGrantsScreen navigation={navigation} route={{ key: 'a', name: 'AllGrants' } as never} />);
const showDetail = (m: unknown, bottom = 0) => show(<GrantDetailScreen navigation={navigation} route={{ key: 'd', name: 'GrantDetail', params: { match: m as never } }} />, bottom);
const texts = () => tree!.root.findAll((n) => typeof n.type === 'string').flatMap((n) => n.children.filter((c) => typeof c === 'string')).join(' | ');
const button = (id: string) => tree!.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const press = async (id: string) => { await act(async () => { button(id).props.onPress(); }); };
const type = async (t: string) => {
  const input = tree!.root.findAll((n) => n.props.testID === 'all-grants-search' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { input.props.onChangeText(t); });
};
const listed = () => tree!.root.findByType(FlatList).props.data.map((m: Row) => m.grant_id);

const account = (isPro: boolean) => (useBilling as jest.Mock).mockReturnValue({ isPro, trial: { available: true } });

beforeEach(() => {
  jest.clearAllMocks();
  mockFailing = null;
  mockTables = {
    grants: [
      grant('late', 'Beruházási hitel', 200, { description: 'Gépek beszerzésére.' }),
      grant('soon', 'Innovációs felhívás', 20, { grant_type: 'Vissza nem térítendő támogatás (VNT)' }),
      grant('none', 'Határidő nélküli hitel', null),
      grant('over', 'Lejárt hitel', -3),
      grant('closed', 'A forrásnál lezárt hitel', 100, { source_closed_at: '2026-12-01T00:00:00Z' }),
    ],
    grant_matches: [match('soon', 84), match('over', 90)],
  };
  account(false);
  (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'b', user_id: 'u1' } });
  (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});

describe('the full list of open calls', () => {
  it.each([['free', false], ['Pro', true]])('%s account: every open call, nearest deadline first, and none that is over', async (_name, isPro) => {
    account(isPro);
    await showList();
    expect(listed()).toEqual(['soon', 'late', 'none']);
    expect(texts()).toContain('3 találat');
  });

  it('it is as long as the number on the home screen says', async () => {
    await showList();
    expect((await fetchGrantFreshness())?.openCount).toBe(listed().length);
  });

  it('a percentage only where the AI gave one; the others say there is none', async () => {
    await showList();
    const t = texts();
    expect(t.match(/84|%/g)).toEqual(['84', '%']);
    expect(t.split(NO_SCORE)).toHaveLength(3);
  });

  it('a stored exclusion whose rules cannot be read is not shown as 0%', async () => {
    mockTables.grant_matches = [match('soon', 0, { match_reasoning: 'Kizáró ok: a létszám.' })];
    await showList();
    expect(texts()).not.toContain('%');
    expect(texts().split(NO_SCORE)).toHaveLength(4);
  });

  it('a call with submission windows closes when its open window does, not on the day of its old text', async () => {
    mockTables.grants[0].source_url = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=GINOP_PLUSZ-2.1.3-24';
    mockTables.grant_windows = [
      { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '1. szakasz', opens_at: inDays(-30), closes_at: inDays(5), amount_min: null, amount_max: null, checked_on: '2026-12-10' },
    ];
    await showList();
    // "late" would be second by its own 200 days, and would not be within 30 days.
    expect(listed()).toEqual(['late', 'soon', 'none']);
    await press('all-grants-within-30');
    expect(listed()).toEqual(['late', 'soon']);
  });

  it('a call that surely rules the company out says why, in place of the stored percentage', async () => {
    mockTables.grants[1].source_url = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=KEHOP_PLUSZ-5.1.0-26';
    const rules = JSON.parse(readFileSync(join(__dirname, '../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
    mockTables.grant_call_texts = rules;
    const at = async (project_county: string) => {
      (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'b', user_id: 'u1', project_county } });
      await showList();
      const t = texts();
      act(() => tree!.unmount());
      return t;
    };
    try {
      await act(loadCallTexts);
      const out = await at('Zala');
      expect(out).toContain('Kizáró ok: a megvalósítás helye');
      expect(out).not.toContain('84');
      const fits = await at('Baranya');
      expect(fits).not.toContain('Kizáró ok');
      expect(fits).toContain('84');
    } finally {
      resetCallTextsForTest();
    }
  });

  describe('when what rules the company out cannot be known, the list says so (12-31)', () => {
    const rules = JSON.parse(readFileSync(join(__dirname, '../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
    const company = { id: 'b', user_id: 'u1', project_county: 'Zala' };
    beforeEach(() => {
      resetCallTextsForTest();
      mockTables.grants[1].source_url = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=KEHOP_PLUSZ-5.1.0-26';
      mockTables.grant_call_texts = rules;
    });
    afterEach(resetCallTextsForTest);

    it('the rules: the list stays, and reading them again marks the call', async () => {
      (useProfile as jest.Mock).mockReturnValue({ profile: company });
      mockFailing = 'grant_call_texts';
      await showList();
      expect(listed()).toHaveLength(3);
      expect(texts()).toContain(NOT_CHECKED);
      await press('all-grants-check-retry');
      expect(texts()).toContain(NOT_CHECKED);
      mockFailing = null;
      await press('all-grants-check-retry');
      expect(texts()).not.toContain(NOT_CHECKED);
      expect(texts()).toContain('Kizáró ok: a megvalósítás helye');
    });

    it('the company: the same line, and the button reads the company again', async () => {
      const refreshProfile = jest.fn(async () => {});
      (useProfile as jest.Mock).mockReturnValue({ profile: null, failed: true, refreshProfile });
      await showList();
      expect(texts()).toContain(NOT_CHECKED);
      await press('all-grants-check-retry');
      expect(refreshProfile).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['everything was read', { profile: company, failed: false }, null],
      ['a later read of the company failed, the earlier one is there', { profile: company, failed: true }, null],
      ['the account has no company', { profile: null, failed: false }, 'grant_call_texts'],
    ])('no such line when %s', async (_name, answer, failing) => {
      (useProfile as jest.Mock).mockReturnValue(answer);
      mockFailing = failing;
      await showList();
      expect(texts()).not.toContain(NOT_CHECKED);
    });
  });

  it('the search, the deadline filter and their reset', async () => {
    await showList();
    await type('gép');
    expect(listed()).toEqual(['late']);
    expect(texts()).toContain('1 találat a 3 közül');
    expect(texts()).toContain('ezekre is kerestünk: berendezés');
    await press('all-grants-within-30');
    expect(listed()).toEqual([]);
    expect(texts()).toContain(ALL_GRANTS_NONE);
    await press('all-grants-reset');
    expect(listed()).toHaveLength(3);
    await press('all-grants-within-30');
    expect(listed()).toEqual(['soon']);
  });

  // Round 12-31 (Stratéga 4): "asztalos" found nothing, and the owner read it as "there is nothing for me".
  describe('a word that finds nothing', () => {
    const tips = () => ['gép', 'napelem', 'weboldal', 'hitel'].filter((w) => button(`all-grants-tip-${w}`));

    it('offers the words that find a call today, only those, and the matches', async () => {
      await showList();
      expect(texts()).not.toContain(SEARCH_TIP);
      await type('asztalos');
      expect(texts()).toContain(SEARCH_TIP);
      expect(tips()).toEqual(['gép', 'hitel']);
      await press('all-grants-to-matches');
      expect(navigation.popTo).toHaveBeenCalledWith('Home');
      await press('all-grants-tip-gép');
      expect(listed()).toEqual(['late']);
      expect(texts()).not.toContain(SEARCH_TIP);
      expect(mockInvoke).not.toHaveBeenCalled();
    });

    it('a word found only among the calls that are not for companies, or outside the filters, is not offered', async () => {
      mockTables.grants.push(grant('state', 'Napelem állami szerveknek', 90, { eligibility_criteria: 'non-profit szervezet államháztartáson belül' }));
      await showList();
      await type('asztalos');
      expect(tips()).toEqual(['gép', 'hitel']);
      await press('all-grants-within-30');
      expect(tips()).toEqual([]);
      expect(texts()).not.toContain(SEARCH_TIP);
      expect(texts()).toContain(ALL_GRANTS_NONE);
    });

    it('filters alone that find nothing: the reset, no words', async () => {
      mockTables.grants = mockTables.grants.filter((g) => g.id !== 'soon');
      await showList();
      await press('all-grants-within-30');
      expect(texts()).toContain(ALL_GRANTS_NONE);
      expect(tips()).toEqual([]);
      expect(button('all-grants-to-matches')).toBeUndefined();
      await press('all-grants-reset');
      expect(listed()).toEqual(['late', 'none']);
    });
  });

  it('opens the details with the match, or with the stand-in, and asks no AI', async () => {
    await showList();
    const cards = tree!.root.findAll((n) => n.props.testID === 'match-card-open' && typeof n.props.onPress === 'function' && !!n.props.accessibilityHint);
    const seen = new Set<unknown>();
    for (const c of cards) if (!seen.has(c.props.accessibilityLabel)) { seen.add(c.props.accessibilityLabel); act(() => c.props.onPress()); }
    expect(navigation.navigate.mock.calls.map(([to, p]: [string, Row]) => [to, p.match.id])).toEqual([
      ['GrantDetail', 'm-soon'], ['GrantDetail', 'kiiras-late'], ['GrantDetail', 'kiiras-none'],
    ]);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it.each(['grants', 'grant_matches'])('a failed read of %s is said and can be tried again, never shown as an empty or a scoreless list', async (table) => {
    mockFailing = table;
    await showList();
    expect(texts()).toContain('A kiírások most nem töltődtek be.');
    expect(tree!.root.findAllByType(FlatList)).toHaveLength(0);
    mockFailing = null;
    await press('all-grants-retry');
    expect(listed()).toHaveLength(3);
  });
});

describe('the calls a company cannot apply to (card b560b412)', () => {
  const STATE = 'non-profit szervezet államháztartáson belül, költségvetési szerv';
  const heading = () => tree!.root.findAll((n) => n.props.testID === 'all-grants-others' && typeof n.type === 'string');
  /** The titles and the heading in the order they are drawn. */
  const drawn = () => texts().split(' | ').filter((t) => t === OTHER_CALLS_TITLE || mockTables.grants.some((g) => g.title === t));

  beforeEach(() => {
    mockTables.grants.push(
      grant('state', 'Vízumrendszer fejlesztése', 5, { eligibility_criteria: STATE, description: 'Gépek a határra.' }),
      grant('frame', 'Hitelprogram - technikai felhívás', 400, { eligibility_criteria: 'kisvállalkozás' }),
    );
  });

  it('stand at the end under their own heading, though one closes first; nothing is left out', async () => {
    await showList();
    expect(listed()).toEqual(['soon', 'late', 'none', 'state', 'frame']);
    expect(drawn()).toEqual(['Innovációs felhívás', 'Beruházási hitel', 'Határidő nélküli hitel', OTHER_CALLS_TITLE, 'Vízumrendszer fejlesztése', 'Hitelprogram - technikai felhívás']);
    expect(heading()).toHaveLength(1);
    expect(texts()).toContain(OTHER_CALLS_NOTE);
  });

  it('are not in the number, here or on the home screen, and the two are the same', async () => {
    await showList();
    expect(texts()).toContain('3 találat');
    expect((await fetchGrantFreshness())?.openCount).toBe(3);
  });

  it('nor in the numbers of the kind filter, which filters both parts', async () => {
    await showList();
    const filter = () => tree!.root.findByType(MatchListControls).props;
    expect(filter().kinds.map((k: Row) => [k.kind, k.count])).toEqual([['grant', 1], ['loan', 2]]);
    await act(async () => filter().onKind('loan'));
    expect(listed()).toEqual(['late', 'none', 'state', 'frame']);
  });

  it('a call moves over when the source changes who it is for, and both numbers follow', async () => {
    mockTables.grants[0].eligibility_criteria = STATE;
    await showList();
    expect(listed()).toEqual(['soon', 'none', 'state', 'late', 'frame']);
    expect(texts()).toContain('2 találat');
    expect((await fetchGrantFreshness())?.openCount).toBe(2);
  });

  it('the search and the filters look in both parts, and the order is the same in both', async () => {
    await showList();
    await type('gép');
    expect(listed()).toEqual(['late', 'state']);
    expect(texts()).toContain('1 találat a cégeknek szólók között, 1 az egyéb kiírások között');
    await type('vízum');
    // Found only among the others: the heading stands alone, and it is not "nothing found".
    expect(listed()).toEqual(['state']);
    expect(heading()).toHaveLength(1);
    expect(texts()).toContain('0 találat a cégeknek szólók között, 1 az egyéb kiírások között');
    expect(texts()).not.toContain(ALL_GRANTS_NONE);
    await type('');
    await press('all-grants-within-30');
    expect(listed()).toEqual(['soon', 'state']);
  });

  it('no heading when nothing stands under it', async () => {
    await showList();
    await type('innovációs');
    expect(listed()).toEqual(['soon']);
    expect(texts()).toContain('1 találat a 3 közül');
    expect(heading()).toHaveLength(0);
  });

  it('a submission window with its own amount does not part the list from the number', async () => {
    mockTables.grants.push(grant('member', 'Klaszter minősítés', 90, { source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=GINOP_PLUSZ-2.1.3-24' }));
    mockTables.grant_windows = [
      { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '1. szakasz', opens_at: inDays(-30), closes_at: inDays(5), amount_min: 1_000_000, amount_max: 5_000_000, checked_on: '2026-12-10' },
    ];
    await showList();
    expect(listed().slice(0, 3)).toEqual(['soon', 'late', 'none']);
    expect(listed()).toContain('member');
    expect((await fetchGrantFreshness())?.openCount).toBe(3);
  });
});

describe('the details of a call from the full list', () => {
  const PRO_WAYS = ['grant-detail-plan', 'grant-detail-upgrade', 'grant-detail-copilot'];
  const ways = () => PRO_WAYS.filter((id) => button(id));

  it.each([['free', false], ['Pro', true]])('%s account, no match: the call itself, following, and no way to the plan, the Copilot or the feedback', async (_name, isPro) => {
    account(isPro);
    await showDetail(listedOnly(mockTables.grants[0] as never));
    expect(texts()).toContain('Beruházási hitel');
    expect(texts()).toContain(NOT_A_MATCH);
    expect(button('grant-detail-source')).toBeDefined();
    expect(button('follow-button')).toBeDefined();
    expect(ways()).toEqual([]);
    // the page says the call is not among the results: the way on is a new search
    await press('grant-detail-new-search');
    expect(navigation.popTo).toHaveBeenCalledWith('Home', { search: 'idle' });
    expect(texts()).not.toContain('%');
    expect(texts()).not.toContain('Hasznos volt?');
    expect(texts()).not.toContain('Készülj fel a beadásra');
    // The event needs a stored match; its id is not one.
    expect(trackCalls('match_open')).toHaveLength(0);
  });

  // Owner's phone, 2027-01-01: without the bottom bar the page's last line stood behind the navigation buttons.
  it('the last line stays above the phone\'s navigation buttons; with the bar, the bar keeps that place, once', async () => {
    const paddingOf = (id: string, prop: string) =>
      StyleSheet.flatten(tree!.root.findAll((n) => n.props.testID === id && n.props[prop])[0]?.props[prop])?.paddingBottom;
    await showDetail(listedOnly(mockTables.grants[0] as never), 48);
    expect(button('grant-detail-copilot')).toBeUndefined();
    expect(paddingOf('grant-detail-scroll', 'contentContainerStyle')).toBe(16 + 48);
    act(() => tree!.unmount());
    await showDetail({ ...mockTables.grant_matches[0], grants: mockTables.grants[1] }, 48);
    expect(paddingOf('grant-detail-bar', 'style')).toBe(12 + 48);
    expect(paddingOf('grant-detail-scroll', 'contentContainerStyle')).toBeUndefined();
  });

  it('a call with a match is as it was: free gets the offer, never the plan', async () => {
    await showDetail({ ...mockTables.grant_matches[0], grants: mockTables.grants[1] });
    expect(ways()).toEqual(['grant-detail-upgrade', 'grant-detail-copilot']);
    await press('grant-detail-upgrade');
    expect(navigation.navigate.mock.calls[0][0]).toBe('Paywall');
    expect(texts()).not.toContain(NOT_A_MATCH);
  });

  it('and Pro gets the plan', async () => {
    account(true);
    await showDetail({ ...mockTables.grant_matches[0], grants: mockTables.grants[1] });
    expect(ways()).toEqual(['grant-detail-plan', 'grant-detail-copilot']);
    await press('grant-detail-plan');
    expect(navigation.navigate).toHaveBeenCalledWith('ActionPlan', expect.objectContaining({ matchId: 'm-soon', create: true }));
  });

  it('opened from its address: the call alone, and the match once a search has found it', async () => {
    await showDetail('kiiras-late');
    expect(texts()).toContain('Beruházási hitel');
    expect(texts()).toContain(NOT_A_MATCH);
    act(() => tree!.unmount());
    mockTables.grant_matches = [{ ...match('late', 77), grants: mockTables.grants[0] }];
    await showDetail('kiiras-late');
    expect(texts()).not.toContain(NOT_A_MATCH);
    expect(texts()).toContain('77');
    expect(ways()).toContain('grant-detail-upgrade');
    act(() => tree!.unmount());
    await showDetail('kiiras-nincs');
    expect(button('grant-detail-home')).toBeDefined();
  });
});
