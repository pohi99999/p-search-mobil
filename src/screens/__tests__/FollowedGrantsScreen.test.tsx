import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FollowedGrantsScreen, FOLLOWED_EMPTY, FOLLOWED_EMPTY_ACTION, CLOSED_AT_SOURCE, followedCountLine } from '../FollowedGrantsScreen';
import { followGrant, loadFollowed, resetFollowedForTest, setFollowRemoteForTest } from '../../lib/followedGrants';
import { listedOnly } from '../../lib/listedGrant';
import { followedKey } from '../../lib/followedGrants';
import { LOAD_RETRY_LABEL } from '../../lib/loadRetry';
import { createMemoryFollowRemote } from '../../test-utils/followRemote';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { supabase } from '../../lib/supabase';
import { BRAND_BLUE } from '../../config/brand';
import { tokens } from '../../config/tokens';

jest.mock('../../context/BillingContext', () => ({ useBilling: jest.fn() }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('../../lib/supabase', () => ({ supabase: { from: jest.fn() } }));

const NOW = new Date(2026, 10, 21, 10, 0);
const match = (n: number, deadline: Date | null) =>
  ({
    id: `m${n}`, business_id: 'b', grant_id: `g${n}`, match_score: 80, match_reasoning: '', status: 'new', created_at: '',
    grants: { id: `g${n}`, title: `Pályázat ${n}`, deadline: deadline ? deadline.toISOString() : null },
  }) as any;

let mockRows: unknown[] = [];
const grantsRead = () => ({ select: () => ({ in: (_c: string, ids: string[]) => Promise.resolve({ data: (mockRows as { id: string }[]).filter((r) => ids.includes(r.id)), error: null }) }) });

const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) } as any;

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <FollowedGrantsScreen navigation={navigation} route={{ key: 'f', name: 'FollowedGrants' } as any} />
      </SafeAreaProvider>,
    );
  });
  await act(async () => {});
  return tree!;
};
const strings = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string').map((n) => n.props.children as string);
const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function');

describe('FollowedGrantsScreen (round 11-21 #5)', () => {
  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
    jest.clearAllMocks();
    resetFollowedForTest();
    setFollowRemoteForTest(createMemoryFollowRemote().remote);
    await AsyncStorage.clear();
    mockRows = [];
    (supabase.from as jest.Mock).mockImplementation(grantsRead);
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp', user_id: 'u1' } });
  });
  afterEach(() => jest.useRealTimers());

  it('says how to follow when the list is empty', async () => {
    const tree = await render();
    expect(strings(tree)).toContain(FOLLOWED_EMPTY);
  });

  it('lists the nearest deadline first, with the countdown and the free counter', async () => {
    await followGrant('u1', match(1, new Date(2026, 11, 20)), false);
    await followGrant('u1', match(2, new Date(2026, 10, 25)), false);
    await followGrant('u1', match(3, null), false);
    const tree = await render();
    const deadlines = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'followed-deadline').map((n) => n.props.children);
    expect(deadlines).toEqual([
      `Beadás: ${new Date(2026, 10, 25).toLocaleDateString('hu-HU')} (még 4 nap)`,
      `Beadás: ${new Date(2026, 11, 20).toLocaleDateString('hu-HU')} (még 29 nap)`,
      'Beadási határidő: nincs megadva',
    ]);
    expect(strings(tree)).toContain(followedCountLine(3, false));
    expect(followedCountLine(3, false)).toBe('3 / 3 követett pályázat (ingyenes fiók)');
    expect(followedCountLine(5, true)).toBe('5 követett pályázat');
    // not known whether the account is Pro: it is not called free, and no limit is said
    (useBilling as jest.Mock).mockReturnValue({ isPro: false, unknown: true });
    expect(strings(await render()).filter((s) => s.includes('követett pályázat'))).toEqual(['3 követett pályázat']);
  });

  it("today's grant row wins: a moved deadline and a closing at the source show", async () => {
    await followGrant('u1', match(1, new Date(2026, 11, 20)), false);
    await followGrant('u1', match(2, new Date(2026, 11, 22)), false);
    mockRows = [
      { id: 'g1', title: 'Pályázat 1', deadline: new Date(2026, 10, 30).toISOString(), source_closed_at: null },
      { id: 'g2', title: 'Pályázat 2', deadline: new Date(2026, 11, 22).toISOString(), source_closed_at: '2026-11-20T00:00:00Z' },
    ];
    const tree = await render();
    const deadlines = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'followed-deadline').map((n) => n.props.children);
    expect(deadlines).toEqual([`Beadás: ${new Date(2026, 10, 30).toLocaleDateString('hu-HU')} (még 9 nap)`, CLOSED_AT_SOURCE]);
  });

  it('round 12-10 (C1): a deadline that moved since, a call that opens later, and an open window', async () => {
    const day = (d: Date) => d.toLocaleDateString('hu-HU');
    const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${code}`;
    const late = new Date(2027, 4, 4);
    const row = (n: number, over: object) => ({ id: `g${n}`, title: `Pályázat ${n}`, deadline: late.toISOString(), source_closed_at: null, ...over });
    const changed = { previous_deadline: new Date(2026, 10, 30).toISOString(), deadline_changed_at: new Date(2026, 10, 21, 11).toISOString() };
    setFollowRemoteForTest(createMemoryFollowRemote({ pro: ['u1'] }).remote);
    for (const n of [1, 2, 3, 4]) await followGrant('u1', match(n, late), true);
    mockRows = [row(1, changed), row(2, { source_url: link('JTF') }), row(3, { source_url: link('GINOP') }), row(4, { ...changed, source_closed_at: '2026-11-20T00:00:00Z' })];
    const w = (call_code: string, opens_at: Date, closes_at: Date) => ({ call_code, label: '', opens_at: opens_at.toISOString(), closes_at: closes_at.toISOString(), amount_min: null, amount_max: null, checked_on: '2026-11-21' });
    const windows = [w('JTF', new Date(2027, 1, 1), new Date(2027, 9, 31)), w('GINOP', new Date(2026, 10, 1), new Date(2027, 1, 2))];
    (supabase.from as jest.Mock).mockImplementation((t: string) => (t === 'grant_windows' ? { select: () => Promise.resolve({ data: windows, error: null }) } : grantsRead()));
    const tree = await render();
    const shown = (id: string) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id).map((n) => n.props.children);
    expect(shown('followed-deadline')).toEqual([
      `Beadás: ${day(new Date(2027, 1, 2))} (még 73 nap)`,
      `Beadás: ${day(late)} (még 164 nap)`,
      `Nyílik: ${day(new Date(2027, 1, 1))}`,
      CLOSED_AT_SOURCE,
    ]);
    // Only the first one moved: the last is closed, and then nothing else matters.
    expect(shown('followed-changed').map((x) => x.replace(/\u00a0/g, ' '))).toEqual([`Módosult határidő: ${day(new Date(2026, 10, 30))} helyett ${day(late)}`]);
  });

  // Ellenőr 11464 (W22): the source also moves a deadline back, and then the call may be over by now.
  it('a deadline that moved and has passed since: "Lejárt" alone, without the line about the move', async () => {
    const before = new Date(2026, 11, 20);
    const past = new Date(2026, 10, 19);
    await followGrant('u1', match(1, before), false);
    const moved = { previous_deadline: before.toISOString(), deadline_changed_at: new Date(2026, 10, 21, 11).toISOString(), source_closed_at: null };
    const changedLines = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'followed-changed').length;
    mockRows = [{ id: 'g1', title: 'Pályázat 1', deadline: past.toISOString(), ...moved }];
    const expired = await render();
    expect(strings(expired).filter((x) => /^Lejárt/.test(x))).toHaveLength(1);
    expect(changedLines(expired)).toBe(0);
    // the same move to a day still ahead does show
    mockRows = [{ id: 'g1', title: 'Pályázat 1', deadline: new Date(2026, 10, 30).toISOString(), ...moved }];
    expect(changedLines(await render())).toBe(1);
  });

  // The read-error list of 2026-12-30, items 2 and 3: a user who follows grants was told "Még nem követsz pályázatot…", and with the
  // company's read failed the page had its title only.
  describe('what could not be read', () => {
    const has = (tree: renderer.ReactTestRenderer, id: string) => tree.root.findAll((n) => n.props.testID === id && typeof n.type === 'string').length > 0;
    const press = async (tree: renderer.ReactTestRenderer) => { await act(async () => { byTestId(tree, 'followed-retry')[0].props.onPress(); }); await act(async () => {}); };
    let server: ReturnType<typeof createMemoryFollowRemote>;
    beforeEach(() => {
      server = createMemoryFollowRemote();
      setFollowRemoteForTest(server.remote);
      server.rows.set('u1', [1, 2].map((n) => ({ grantId: `g${n}`, followedAt: '2026-11-20T10:00:00.000Z', match: match(n, null) })));
    });

    it('the list: the read is offered again, not "you follow none"; then the list is there', async () => {
      server.state.failList = true;
      const tree = await render();
      expect(strings(tree)).toContain(LOAD_RETRY_LABEL);
      expect(strings(tree)).not.toContain(FOLLOWED_EMPTY);
      expect(has(tree, 'followed-empty-home')).toBe(false);
      await press(tree); // still no answer
      expect(strings(tree)).toContain(LOAD_RETRY_LABEL);
      server.state.failList = false;
      await press(tree);
      expect(strings(tree)).toEqual(expect.arrayContaining(['Pályázat 1', 'Pályázat 2', followedCountLine(2, false)]));
      expect(strings(tree)).not.toContain(LOAD_RETRY_LABEL);
    });

    it('the list, with some kept on the device: those are shown, not counted as all, and the retry stands over them', async () => {
      await AsyncStorage.setItem(followedKey('u1'), JSON.stringify([{ grantId: 'g1', followedAt: '2026-11-20T10:00:00.000Z', match: match(1, null) }]));
      server.state.failList = true;
      const tree = await render();
      expect(strings(tree)).toEqual(expect.arrayContaining(['Pályázat 1', LOAD_RETRY_LABEL]));
      expect(has(tree, 'followed-count')).toBe(false);
      server.state.failList = false;
      await press(tree);
      expect(strings(tree)).toEqual(expect.arrayContaining(['Pályázat 1', 'Pályázat 2', followedCountLine(2, false)]));
    });

    it('the company: it is the one asked for again, and nothing is said of the list', async () => {
      const refreshProfile = jest.fn().mockResolvedValue(undefined);
      (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false, failed: true, refreshProfile });
      const tree = await render();
      expect(strings(tree)).toContain(LOAD_RETRY_LABEL);
      expect(strings(tree)).not.toContain(FOLLOWED_EMPTY);
      await press(tree);
      expect(refreshProfile).toHaveBeenCalledTimes(1);
      expect(server.state.calls.list).toBe(0);
    });

    it('while the company or the list is read, that is shown', async () => {
      (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: true, failed: false });
      const company = await render();
      expect(has(company, 'followed-reading')).toBe(true);
      expect(strings(company)).not.toContain(FOLLOWED_EMPTY);
      (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp', user_id: 'u1' } });
      setFollowRemoteForTest({ ...server.remote, list: () => new Promise(() => {}) });
      const list = await render();
      expect(has(list, 'followed-reading')).toBe(true);
      expect(strings(list)).not.toContain(FOLLOWED_EMPTY);
    });

    it('an account without a company follows nothing, and reads so', async () => {
      (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false, failed: false });
      const tree = await render();
      expect(strings(tree)).toContain(FOLLOWED_EMPTY);
      expect(strings(tree)).not.toContain(LOAD_RETRY_LABEL);
    });
  });

  it('a tap opens the detail view with the match; the remove button unfollows', async () => {
    await followGrant('u1', match(1, new Date(2026, 11, 20)), false);
    const tree = await render();
    await act(async () => { byTestId(tree, 'followed-open')[0].props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('GrantDetail', { match: expect.objectContaining({ id: 'm1', grant_id: 'g1' }) });
    const remove = byTestId(tree, 'followed-remove')[0];
    expect(remove.props.accessibilityLabel).toBe('Követés leállítása: Pályázat 1');
    await act(async () => { remove.props.onPress(); });
    await act(async () => {});
    expect(await loadFollowed('u1')).toEqual([]);
    expect(strings(tree)).toContain(FOLLOWED_EMPTY);
  });

  it('round 12-24 (D2): a call followed from the full list opens by its id, so a match found since then shows', async () => {
    await followGrant('u1', listedOnly(match(1, new Date(2026, 11, 20)).grants), false);
    const tree = await render();
    await act(async () => { byTestId(tree, 'followed-open')[0].props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('GrantDetail', { match: 'kiiras-g1' });
  });

  it('round 6 (P2-4): the empty list has a way on to the matches', async () => {
    const tree = await render();
    expect(strings(tree)).toContain(FOLLOWED_EMPTY_ACTION);
    const btn = byTestId(tree, 'followed-empty-home')[0];
    expect(btn).toBeDefined();
    act(() => btn.props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('Home');
    // AA on the page grey (#f5f5f5): BRAND_BLUE is 5.27:1, the old #1976D2 was 4.22:1 (measured in the browser).
    const button = tree.root.findAll((n) => n.props.testID === 'followed-empty-home' && n.props.textColor !== undefined)[0];
    expect(button.props.textColor).toBe(BRAND_BLUE);
  });

  it('the heading has the headings\' own face, with no weight added (round 12-31), and their colour', async () => {
    const tree = await render();
    const h = tree.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading')[0];
    const style = Object.assign({}, ...[h.props.style].flat(Infinity).filter(Boolean));
    expect(style.fontWeight).not.toBe('bold');
    expect(style.color).toBe(tokens.heading);
  });

  it('the screen is a level-1 heading "Követett pályázataim"', async () => {
    const tree = await render();
    const h = tree.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading');
    expect(h.map((n) => [n.props['aria-level'], n.props.children])).toEqual([[1, 'Követett pályázataim']]);
  });
});
