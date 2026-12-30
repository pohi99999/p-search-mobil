// Round 12-10 (Péter: three of the four matches on top were ones already marked "Nem releváns"): a rejected match
// leaves the list, no number counts it, and it can be brought back. Real cards, real buttons, real store.
import React from 'react';
import { FlatList } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HomeScreen } from '../HomeScreen';
import { useHomeData } from '../../hooks/useHomeData';
import { setMatchFeedback } from '../../services/events';
import { resetMatchFeedbackStoreForTest } from '../../lib/matchFeedbackStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HIDE_HINT, resetHideHintForTest } from '../../lib/hideHint';
import { SearchFunnel } from '../../components/home/SearchFunnel';
import { HomeStatusLine } from '../../components/home/HomeStatusLine';
import { MatchListControls } from '../../components/home/MatchListControls';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));
jest.mock('../../hooks/useHomeData');
jest.mock('../../hooks/useTesterDays', () => ({ useTesterDays: () => null }));
jest.mock('../../hooks/useHomeStatus', () => ({ useHomeStatus: () => ({ previousVisit: '2026-01-01T00:00:00Z', freshness: { openCount: 63, updatedAt: null } }) }));
jest.mock('../../components/AdBanner', () => ({ AdBanner: () => null }));
jest.mock('../GrantDetailScreen', () => ({ GrantDetailView: 'GrantDetailView' }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('../../context/BillingContext', () => ({ useBilling: () => ({ trial: null, subscribed: false }) }));
let mockMode: 'compact' | 'wide' = 'compact';
jest.mock('../../lib/layoutMode', () => ({ ...jest.requireActual('../../lib/layoutMode'), useLayoutMode: () => mockMode }));

const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const match = (id: string, days: number, extra: object = {}) => ({
  id, grant_id: `g-${id}`, status: 'new', match_score: 80, created_at: '2026-06-01T00:00:00Z', feedback: null,
  grants: { title: `Kiírás ${id}`, deadline: inDays(days), grant_type: 'grant', amount_min: null, amount_max: null }, ...extra,
});
const navigation = { navigate: jest.fn(), replace: jest.fn() } as any;
let tree: renderer.ReactTestRenderer;
let searching = false;
let lastSearch: any = null;

const element = () => (
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } }}>
    <PaperProvider><HomeScreen navigation={navigation} /></PaperProvider>
  </SafeAreaProvider>
);
const load = (matches: any[]) =>
  (useHomeData as jest.Mock).mockReturnValue({ loading: false, loadError: null, searching, lastSearch, hasSearched: true, profile: { user_id: 'u' }, matches, isPro: false, fetchData: jest.fn(), retryLoad: jest.fn(), handleNewSearch: jest.fn() });
const show = async (matches: any[]) => { load(matches); await act(async () => { tree = renderer.create(element()); }); };
const reload = async (matches: any[]) => { load(matches); await act(async () => { tree.update(element()); }); };
const byId = (id: string) => tree.root.findAll((n) => n.props.testID === id && typeof n.type === 'string');
const press = async (id: string) => {
  const b = tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  await act(async () => { b.props.onPress(); });
};
// Every text on the screen (the tree holds FlatList props, so it cannot be turned into JSON).
const texts = () => tree.root.findAll((n) => typeof n.type === 'string').flatMap((n) => n.children.filter((c) => typeof c === 'string')).join(' | ');
const listed = () => tree.root.findByType(FlatList).props.data.map((m: any) => m.id);
const controls = () => { const c = tree.root.findAllByType(MatchListControls)[0]; return c ? [c.props.shown, c.props.total] : null; };
const rejected = { feedback: 'not_relevant' };

beforeEach(async () => {
  jest.clearAllMocks();
  resetMatchFeedbackStoreForTest();
  resetHideHintForTest();
  await AsyncStorage.clear();
  (setMatchFeedback as jest.Mock).mockResolvedValue(undefined);
  mockMode = 'compact'; searching = false; lastSearch = null;
});
afterEach(() => act(() => tree.unmount()));

it('a match rejected earlier is under "Elrejtettek", fresh or stale, and no number counts it', async () => {
  await show([match('a', 5, rejected), match('b', 20), match('c', 40), match('d', 9, { ...rejected, status: 'stale' }), match('e', 50, { status: 'stale' })]);
  expect(listed()).toEqual(['b', 'c']);
  expect(controls()).toEqual([2, 2]);
  expect(tree.root.findByType(HomeStatusLine).props.newCount).toBe(2); // b and c; an older match is never new
  const funnel = tree.root.findByType(SearchFunnel).props.funnel;
  expect(funnel.steps.find((s: any) => s.key === 'fits').value).toBe(2);
  // the nearest deadline is b's (20), not the rejected a's (5)
  expect(funnel.note).toContain('20 nap');
  const text = texts();
  expect(text).toContain('Korábbi találatok (1)');
  expect(text).toContain('Elrejtettek (2)');
  expect(byId('hidden-match-a')).toHaveLength(0); // collapsed
  await press('home-hidden-toggle');
  expect([byId('hidden-match-a').length, byId('hidden-match-d').length]).toEqual([1, 1]);
});

// Round 12-24 (D2): the home screen's number leads to the calls it counts, with an empty list of matches too.
it.each([['with matches', [match('a', 5)]], ['with none', []]])('the way to every open call is there %s', async (_name, rows) => {
  await show(rows as any[]);
  expect(texts()).toContain('Nyitott kiírások cégeknek (63)');
  await press('home-all-grants');
  expect(navigation.navigate).toHaveBeenCalledWith('AllGrants');
});

it('rejecting a card: its place keeps a short row with an undo, the numbers drop at once, the next load moves it', async () => {
  const rows = [match('a', 5), match('b', 20)];
  await show(rows);
  await press('feedback-not-relevant-a');
  expect(setMatchFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ match_id: 'a', rank: 1 }), 'not_relevant');
  expect(listed()).toEqual(['a', 'b']);
  expect(byId('hidden-match-a')).toHaveLength(1);
  expect(texts()).toContain('Visszavonás');
  expect(controls()).toEqual([1, 1]);
  expect(byId('home-hidden-section')).toHaveLength(0);
  await reload([match('a', 5, rejected), match('b', 20)]);
  expect(listed()).toEqual(['b']);
  expect(texts()).toContain('Elrejtettek (1)');
});

// Round 2026-12-29 (P8): what the thumb did is said once, in the row that took the card's place.
it('the first hide says what happened, the second does not, and a later app session neither', async () => {
  await show([match('a', 5), match('b', 20), match('c', 40)]);
  expect(texts()).not.toContain(HIDE_HINT);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-hint-a')).toHaveLength(1);
  expect(texts()).toContain(HIDE_HINT);
  await press('feedback-not-relevant-b');
  expect(byId('hidden-match-b')).toHaveLength(1);
  expect(byId('hidden-match-hint-b')).toHaveLength(0);
  expect(byId('hidden-match-hint-a')).toHaveLength(1); // the first row keeps it while it stands there
  // the next load moves the rows under "Elrejtettek": no line there
  await reload([match('a', 5, rejected), match('b', 20, rejected), match('c', 40)]);
  await press('home-hidden-toggle');
  expect(byId('hidden-match-a')).toHaveLength(1);
  expect(texts()).not.toContain(HIDE_HINT);
  // a new app session on the same device
  resetHideHintForTest();
  resetMatchFeedbackStoreForTest();
  await press('feedback-not-relevant-c');
  expect(byId('hidden-match-c')).toHaveLength(1);
  expect(texts()).not.toContain(HIDE_HINT);
});

it('undo takes the line away with the row, and hiding the same match again shows the row without it', async () => {
  await show([match('a', 5), match('b', 20)]);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-hint-a')).toHaveLength(1);
  await press('hidden-match-undo-a');
  expect(byId('hidden-match-a')).toHaveLength(0);
  expect(texts()).not.toContain(HIDE_HINT);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-a')).toHaveLength(1);
  expect(texts()).not.toContain(HIDE_HINT);
});

it('a hide that could not be saved brings the card back without the line, and the next hide gets it', async () => {
  (setMatchFeedback as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await show([match('a', 5), match('b', 20)]);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-a')).toHaveLength(0);
  expect(texts()).not.toContain(HIDE_HINT);
  await press('feedback-not-relevant-b');
  expect(byId('hidden-match-hint-b')).toHaveLength(1);
});

it('undo in place, and bringing one back from the section; rejecting that one again leaves the undo row again', async () => {
  await show([match('a', 5), match('b', 20, rejected)]);
  await press('feedback-not-relevant-a');
  await press('hidden-match-undo-a');
  expect(setMatchFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ match_id: 'a' }), null);
  expect(byId('hidden-match-a')).toHaveLength(0);
  await press('home-hidden-toggle');
  await press('hidden-match-undo-b');
  expect(setMatchFeedback).toHaveBeenLastCalledWith(expect.objectContaining({ match_id: 'b' }), null);
  expect(listed()).toEqual(['a', 'b']);
  expect(controls()).toEqual([2, 2]);
  expect(byId('home-hidden-section')).toHaveLength(0);
  await press('feedback-not-relevant-b');
  expect(listed()).toEqual(['a', 'b']);
  expect(byId('hidden-match-b')).toHaveLength(1);
});

it('a failed save is said where the match ended up: on the card, and on the hidden row', async () => {
  (setMatchFeedback as jest.Mock).mockRejectedValue(new Error('offline'));
  await show([match('a', 5), match('b', 20, rejected)]);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-a')).toHaveLength(0);
  expect(byId('feedback-error-a')).toHaveLength(1);
  await press('home-hidden-toggle');
  await press('hidden-match-undo-b');
  expect(byId('hidden-match-b')).toHaveLength(1);
  expect(byId('hidden-match-error-b')).toHaveLength(1);
});

it('every match hidden: says so, not "nothing fits" and not "no search yet"; the section is there', async () => {
  lastSearch = { matchesFound: 0, candidatesConsidered: 12 };
  await show([match('a', 5, rejected), match('b', 20, rejected)]);
  expect(listed()).toEqual([]);
  expect(byId('empty-hidden').length).toBeGreaterThan(0);
  expect(byId('empty-none')).toHaveLength(0);
  expect(byId('empty-never')).toHaveLength(0);
  expect(tree.root.findAllByType(SearchFunnel)).toHaveLength(0);
  expect(texts()).toContain('Elrejtettek (2)');
});

it('every match rejected just now: the undo rows stay, and the funnel does not say that none fits', async () => {
  lastSearch = { matchesFound: 1, candidatesConsidered: 12 };
  await show([match('a', 5)]);
  await press('feedback-not-relevant-a');
  expect(byId('hidden-match-a')).toHaveLength(1);
  expect(byId('empty-hidden')).toHaveLength(0);
  expect(tree.root.findAllByType(SearchFunnel)).toHaveLength(0);
});

it('a search over a fully hidden list shows the running funnel, not the empty card', async () => {
  searching = true;
  await show([match('a', 5, rejected)]);
  expect(tree.root.findAllByType(SearchFunnel)).toHaveLength(1);
  expect(byId('empty-hidden')).toHaveLength(0);
});

it('a hidden match still opens its details (its action plan is reached only from there)', async () => {
  const a = match('a', 5, rejected);
  await show([a, match('b', 20)]);
  await press('home-hidden-toggle');
  await press('hidden-match-open-a');
  expect(navigation.navigate).toHaveBeenCalledWith('GrantDetail', { match: a, rank: 2 });
});

it('wide: the details start with the first match not rejected; a picked hidden one shows there too', async () => {
  mockMode = 'wide';
  await show([match('a', 5), match('b', 20), match('c', 30, rejected)]);
  const pane = () => (tree.root.findAll((n) => (n.type as any) === 'GrantDetailView')[0]?.props as any)?.match.id;
  expect(pane()).toBe('a');
  await press('feedback-not-relevant-a');
  expect(pane()).toBe('b');
  await press('home-hidden-toggle');
  await press('hidden-match-open-c');
  expect(pane()).toBe('c');
});
