import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GO_PRO_LABEL, GrantDetailScreen, GrantDetailView, PLAN_LIST_READING_LABEL, PLAN_LIST_RETRY_LABEL, TRY_PRO_LABEL, followedLine, isOpenableUrl, offerNoteText } from '../GrantDetailScreen';
import { StyleSheet } from 'react-native';
import { STALE_MATCH_STATUS } from '../../lib/matchStatus';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { useActionPlan } from '../../hooks/useActionPlan';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../types/navigation';
import type { MatchWithGrant } from '../../hooks/useHomeData';
import { setMatchFeedback } from '../../services/events';
import { metasOutsideWhitelist, trackCalls } from '../../test-utils/events';
import { tokens } from '../../config/tokens';
import { FONT } from '../../config/fonts';
import { contrastRatio } from '../../test-utils/contrast';
import { readFileSync } from 'fs';
import { join } from 'path';
import { supabase } from '../../lib/supabase';
import { loadCallTexts, resetCallTextsForTest } from '../../lib/callTexts';
import { AiReport } from '../../components/AiReport';
import { STARTER_QUESTIONS } from '../../components/copilot/StarterQuestions';
import { EligibilityPanel } from '../../components/detail/EligibilityPanel';

jest.mock('../../context/BillingContext', () => ({ useBilling: jest.fn() }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: jest.fn() }));
jest.mock('../../hooks/useActionPlan', () => ({ useActionPlan: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn() } }));
// Round 6: FollowButton's list lives on the server now (followedGrants -> supabase); no real client in this test.
jest.mock('../../lib/supabase', () => ({ supabase: {} }));

// Card [B]: the grant itself (deadline, official link, eligibility) on a free view, the Pro offer below it.
const NOW = new Date(2026, 9, 25, 10, 0, 0);

const makeMatch = (grant: Partial<MatchWithGrant['grants']> = {}, status = 'new'): MatchWithGrant => ({
  id: 'match-1',
  business_id: 'bp-1',
  grant_id: 'g-1',
  match_score: 87,
  match_reasoning: 'A cég létszáma és tevékenysége illik a kiíráshoz.',
  status,
  created_at: '',
  grants: {
    id: 'g-1',
    title: 'KKV Digitalizációs Támogatás',
    description: 'Eszközbeszerzés és felhőszolgáltatás támogatása.',
    provider: 'GINOP Plusz',
    grant_type: 'támogatás',
    amount_min: 5_000_000,
    amount_max: 25_000_000,
    deadline: new Date(2026, 11, 15, 12).toISOString(),
    eligibility_criteria: 'Legalább 1 éve működő KKV.',
    source_url: 'https://palyazat.gov.hu/kiiras',
    created_at: '',
    ...grant,
  },
} as MatchWithGrant);

const createNavigation = () =>
  ({ canGoBack: jest.fn().mockReturnValue(true), goBack: jest.fn(), navigate: jest.fn() }) as unknown as
    NativeStackNavigationProp<RootStackParamList, 'GrantDetail'>;

async function renderScreen(match: MatchWithGrant, navigation = createNavigation(), rank?: number) {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <GrantDetailScreen navigation={navigation} route={{ key: 'grant-detail', name: 'GrantDetail', params: { match, rank } }} />
      </SafeAreaProvider>,
    );
  });
  // The hero holds the amount's digit groups together with no-break spaces; the tests read them as spaces.
  const text = JSON.stringify(tree!.toJSON()).replace(/\u00a0/g, ' ');
  const byTestId = (id: string) => tree!.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  return { tree: tree!, text, navigation, byTestId };
}

describe('GrantDetailScreen submission windows (round 12-10, C1)', () => {
  beforeEach(() => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    (useProfile as jest.Mock).mockReturnValue({ profile: null });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());
  const shown = (tree: renderer.ReactTestRenderer, id: string) =>
    tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id).map((n) => n.props.children);

  it('opens later: the day it opens is the big text, its closing is named, and the plan can be started', async () => {
    const { tree, byTestId } = await renderScreen(makeMatch({ opens_at: new Date(2026, 10, 2).toISOString() }));
    expect(shown(tree, 'grant-hero-days-big')).toEqual(['nov. 2.']);
    expect(shown(tree, 'grant-hero-date')).toEqual(['Beadási határidő: 2026. 12. 15.']);
    expect(byTestId('grant-detail-plan')).toBeDefined();
  });

  it('open now and again later: the days, the date, and the next opening', async () => {
    const { tree } = await renderScreen(makeMatch({ reopens_at: new Date(2027, 3, 2).toISOString() }));
    expect(shown(tree, 'grant-hero-days-big')).toEqual(['51']);
    expect(shown(tree, 'grant-hero-date')).toEqual(['2026. 12. 15.']);
    expect(shown(tree, 'grant-hero-reopens')).toEqual(['Újra nyílik: 2027. 04. 02.']);
  });

  it('an expired grant names no next opening, one without windows neither', async () => {
    const expired = await renderScreen(makeMatch({ deadline: new Date(2026, 8, 1).toISOString(), reopens_at: new Date(2027, 3, 2).toISOString() }));
    expect(shown(expired.tree, 'grant-hero-reopens')).toEqual([]);
    expect(shown((await renderScreen(makeMatch())).tree, 'grant-hero-reopens')).toEqual([]);
  });
});

// Round 12-31 (Stratéga 1): the call can be handed on, whoever looks at it; only a web link goes out with it.
describe('GrantDetailScreen share button', () => {
  beforeEach(() => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: null });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  });
  it('stands in the header with the grant and its checked link; without a grant there is none', async () => {
    const { ShareGrantButton } = require('../../components/detail/ShareGrantButton');
    const { tree } = await renderScreen(makeMatch({ source_url: ' https://pelda.hu/kiiras ' }));
    expect(tree.root.findByType(ShareGrantButton).props).toMatchObject({ grant: { id: 'g-1' }, sourceUrl: 'https://pelda.hu/kiiras' });
    const odd = await renderScreen(makeMatch({ source_url: 'javascript:alert(1)' }));
    expect(odd.tree.root.findByType(ShareGrantButton).props.sourceUrl).toBeNull();
    const none = await renderScreen({ ...makeMatch(), grants: null } as never);
    expect(none.tree.root.findAllByType(ShareGrantButton)).toHaveLength(0);
  });
});

// Round 11-21 (#5): the follow button sits on the view, for the signed-in user, and opens the paywall at the limit.
describe('GrantDetailScreen follow button (round 11-21)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  });
  afterEach(() => jest.useRealTimers());

  it('is shown with the user id and the Pro state, and its paywall goes to the grant detail source', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1', user_id: 'u-1' } });
    const { tree, navigation } = await renderScreen(makeMatch());
    const { FollowButton } = require('../../components/FollowButton');
    const button = tree.root.findByType(FollowButton);
    expect(button.props.userId).toBe('u-1');
    expect(button.props.isPro).toBe(false);
    expect(button.props.match.grant_id).toBe('g-1');
    button.props.onOpenPaywall();
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', { source: 'grant_detail' });
  });
});

describe('GrantDetailScreen (card [B])', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1' } });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  });
  afterEach(() => jest.useRealTimers());

  it('shows the deadline, amount, provider, eligibility, description and the official link', async () => {
    const { text, byTestId } = await renderScreen(makeMatch());
    expect(text).toContain('KKV Digitalizációs Támogatás');
    expect(text).toContain('"87","%"');
    expect(text).toContain('2026. 12. 15.');
    expect(text).toContain('5 000 000 Ft - 25 000 000 Ft');
    expect(text).toContain('GINOP Plusz');
    expect(text).toContain('Legalább 1 éve működő KKV.');
    expect(text).toContain('Eszközbeszerzés és felhőszolgáltatás támogatása.');
    expect(byTestId('grant-detail-source')).toBeDefined();
  });

  // Round 2026-12-29 (P5): "KKV" and "K+F+I" stood in the listing's texts without a word on what they are.
  it('says the listing\'s abbreviations in plain words once, under the head; nothing where there is none', async () => {
    const note = (tree: renderer.ReactTestRenderer) =>
      tree.root.findAll((n) => n.props.testID === 'grant-detail-abbreviations' && typeof n.type === 'string').map((n) => n.props.children);
    expect(note((await renderScreen(makeMatch())).tree)).toEqual(['KKV: kis- és középvállalkozás.']);
    expect(note((await renderScreen(makeMatch({ title: 'KKV-k számára nyújtandó K+F+I szolgáltatások' }))).tree))
      .toEqual(['KKV: kis- és középvállalkozás. K+F+I: kutatás, fejlesztés és innováció.']);
    // only in the description: still said
    expect(note((await renderScreen(makeMatch({ title: 'Kutatási program', eligibility_criteria: 'Vállalkozások.', description: 'Vállalati K+F+I projektek.' }))).tree))
      .toEqual(['K+F+I: kutatás, fejlesztés és innováció.']);
    expect(note((await renderScreen(makeMatch({ title: 'Eszközbeszerzés', eligibility_criteria: 'Mikrovállalkozások.', description: 'Gépek.' }))).tree)).toEqual([]);
  });

  it('the issuer is shown without the database code\'s underscore', async () => {
    const { text } = await renderScreen(makeMatch({ provider: 'Széchenyi Terv Plusz / GINOP_PLUSZ' }));
    expect(text).toContain('Széchenyi Terv Plusz / GINOP Plusz');
    expect(text).not.toContain('GINOP_PLUSZ');
  });

  // Péter's test 2026-11-07: a loan was nowhere called a loan on the view.
  it.each([
    ['hitel', 'Hitel'],
    ['Vissza nem térítendő és hitel', 'Vegyes: támogatás és hitel'],
    ['Pénzügyi eszköz – kockázati tőke', 'Kockázati tőke'],
  ])('%s shows its kind: %s', async (grant_type, label) => {
    const { text } = await renderScreen(makeMatch({ grant_type }));
    expect(text).toContain(`"${label}"`);
  });

  it.each([[null], ['Egyéb']])('%p shows no kind label', async (grant_type) => {
    const { tree } = await renderScreen(makeMatch({ grant_type }));
    expect(tree.root.findAll((n) => n.props.testID === 'grant-kind-badge')).toHaveLength(0);
  });

  // "B) Idővonal" PR 3: the title opens the night-blue block in Fraunces, light on the hero colour.
  it('the grant title is a 24/30 Fraunces heading on the hero block, readable on it', async () => {
    const { tree } = await renderScreen(makeMatch());
    const h2 = tree.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading' && n.props['aria-level'] === 2)[0];
    const style = Object.assign({}, ...[h2.props.style].flat(Infinity).filter(Boolean));
    expect([].concat(h2.props.children).join('')).toBe('KKV Digitalizációs Támogatás');
    expect(style.fontFamily).toBe(FONT.title);
    expect(style.fontSize).toBe(24);
    expect(style.lineHeight).toBe(30);
    expect(style.color).toBe(tokens.onHero);
    expect(contrastRatio(style.color, tokens.hero)).toBeGreaterThanOrEqual(4.5);
  });

  it('the header does not call a loan a grant', async () => {
    const { text } = await renderScreen(makeMatch({ grant_type: 'hitel', title: 'Hitel' }));
    expect(text).not.toContain('Pályázat részletei');
    expect(text).not.toContain('erre a pályázatra');
  });

  it('opens the official link in the browser', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { byTestId } = await renderScreen(makeMatch());
    await act(async () => { byTestId('grant-detail-source').props.onPress(); });
    expect(open).toHaveBeenCalledWith('https://palyazat.gov.hu/kiiras');
  });

  it('says what is missing instead of leaving gaps, and drops the link when there is none', async () => {
    const { text, byTestId } = await renderScreen(makeMatch({ deadline: null, amount_min: null, amount_max: null, eligibility_criteria: null, source_url: null }));
    // Feature 4: the deadline label says it as the list card does.
    expect(text).toContain('Beadási határidő: nincs megadva');
    expect(text).toContain('Az összeget a kiírás nem adja meg egyértelműen');
    expect(text).toContain('A jogosultsági feltételeket a hivatalos kiírás tartalmazza.');
    expect(byTestId('grant-detail-source')).toBeUndefined();
  });

  it('the smallest size is named as a size only on a call whose text was read', async () => {
    const eligibility_criteria = 'középvállalkozás, kisvállalkozás, mikrovállalkozás természetes személy';
    const at = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=x&op=y&code=${code}`;
    expect((await renderScreen(makeMatch({ eligibility_criteria, source_url: at('DIMOP_PLUSZ-1.2.3%2FA-24') }))).text).toContain('Mikro-, kis- és középvállalkozás');
    expect((await renderScreen(makeMatch({ eligibility_criteria, source_url: at('2025-3.1.1-ED') }))).text).toContain('Kis- és középvállalkozás, mikrovállalkozás (természetes személy)');
  });

  // Card [G2]: the usage events of the detail view and its feedback buttons.
  it('opening the view records match_open with the rank and the score band', async () => {
    await renderScreen(makeMatch(), createNavigation(), 3);
    expect(trackCalls('match_open')).toEqual([['match_open', { match_id: 'match-1', grant_id: 'g-1', rank: 3, score_band: '80-100' }]]);
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  it('the official link records source_link_open with the grant only', async () => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { byTestId } = await renderScreen(makeMatch(), createNavigation(), 1);
    await act(async () => { byTestId('grant-detail-source').props.onPress(); });
    expect(trackCalls('source_link_open')).toEqual([['source_link_open', { grant_id: 'g-1' }]]);
    expect(metasOutsideWhitelist()).toEqual([]);
  });

  it('the feedback buttons are on the view and save through setMatchFeedback', async () => {
    const { byTestId } = await renderScreen(makeMatch(), createNavigation(), 2);
    await act(async () => { byTestId('feedback-not-relevant-match-1').props.onPress(); });
    expect(setMatchFeedback).toHaveBeenCalledWith({ match_id: 'match-1', grant_id: 'g-1', rank: 2, score_band: '80-100' }, 'not_relevant');
  });

  it('a free user gets the Pro offer, which goes to the paywall', async () => {
    const { byTestId, navigation } = await renderScreen(makeMatch());
    expect(byTestId('grant-detail-plan')).toBeUndefined();
    await act(async () => { byTestId('grant-detail-upgrade').props.onPress(); });
    // vc23 (Lumen L7): the paywall gets the grant's title and deadline to name them.
    expect(navigation.navigate).toHaveBeenCalledWith('Paywall', {
      source: 'grant_detail',
      grantTitle: 'KKV Digitalizációs Támogatás',
      deadline: new Date(2026, 11, 15, 12).toISOString(),
      matchId: 'match-1',
    });
  });

  // Owner, Telegram 23026 (2027-01-01): "Kipróbálom 14 napig ingyen" did not say what one tries.
  it('the trial is available: the button says what it gives, and under it that this is Pro, free and without a card', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: true } });
    const { text, byTestId } = await renderScreen(makeMatch());
    const button = byTestId('grant-detail-upgrade');
    const shown = button.findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string').map((n) => n.props.children.replace(/\u00a0/g, ' '));
    expect(shown).toEqual(['Tervet kérek a beadáshoz', 'A Pro része: 14 napig ingyen, kártya nélkül']);
    expect(text).not.toContain('Kipróbálom');
    expect(text).toContain('Kártya nélkül.');
    expect(text).not.toContain('Pro-ra váltok');
  });

  it('a user who already had the trial gets no free offer', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: false } });
    const { text } = await renderScreen(makeMatch());
    expect(text).toContain('Pro-ra váltok');
    expect(text).not.toContain('Tervet kérek');
    expect(text).not.toContain('A Pro része');
    expect(text).not.toContain('ingyen');
    expect(text).not.toContain('Kártya nélkül');
  });

  it('without the trial the note names the price screen on the phone, and the mobile app on the web', () => {
    expect(offerNoteText(false, 'android')).toContain('Az árat');
    expect(offerNoteText(false, 'web')).toContain('Előfizetni a mobilappban tudsz');
    expect(offerNoteText(false, 'web')).not.toContain('árat');
    expect(offerNoteText(true, 'web')).toBe(offerNoteText(true, 'android'));
  });

  it('a Pro user goes to the action plan, labelled by whether one exists', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    const first = await renderScreen(makeMatch());
    expect(first.text).toContain('Akcióterv készítése');
    await act(async () => { first.byTestId('grant-detail-plan').props.onPress(); });
    expect(first.navigation.navigate).toHaveBeenCalledWith('ActionPlan', { matchId: 'match-1', deadline: new Date(2026, 11, 15, 12).toISOString(), create: true });

    (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready' });
    const again = await renderScreen(makeMatch());
    expect(again.text).toContain('Akcióterv megnyitása');
    await act(async () => { again.byTestId('grant-detail-plan').props.onPress(); });
    expect(again.navigation.navigate).toHaveBeenCalledWith('ActionPlan', expect.objectContaining({ create: false }));
  });

  // P1 (Péter, 12-29): a plan that was made stays readable when the trial or the subscription is over.
  describe('a free account and a plan made earlier', () => {
    const PROFILE = { id: 'bp-1' };
    beforeEach(() => {
      (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: false } });
      (useProfile as jest.Mock).mockReturnValue({ profile: PROFILE });
    });

    it('the plan of this grant opens, and is not made again', async () => {
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready' });
      const { text, byTestId, navigation, tree } = await renderScreen(makeMatch());
      // the plans are asked for with the company's id, whatever the tier
      expect((useActionPlan as jest.Mock).mock.calls.every(([id]) => id === 'bp-1')).toBe(true);
      expect(text).toContain('Akcióterv megnyitása');
      expect(text).not.toContain('Akcióterv készítése');
      expect(byTestId('grant-detail-upgrade')).toBeUndefined();
      expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-offer')).toHaveLength(0);
      await act(async () => { byTestId('grant-detail-plan').props.onPress(); });
      expect(navigation.navigate).toHaveBeenCalledTimes(1);
      expect(navigation.navigate).toHaveBeenCalledWith('ActionPlan', { matchId: 'match-1', deadline: new Date(2026, 11, 15, 12).toISOString(), create: false });
    });

    it('a grant without a plan still leads to the paywall: a plan of another grant does not count', async () => {
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p2', match_id: 'match-2' }], listState: 'ready' });
      const { text, byTestId, navigation, tree } = await renderScreen(makeMatch());
      expect(byTestId('grant-detail-plan')).toBeUndefined();
      expect(text).not.toContain('Akcióterv megnyitása');
      expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-offer').length).toBeGreaterThan(0);
      await act(async () => { byTestId('grant-detail-upgrade').props.onPress(); });
      expect(navigation.navigate).toHaveBeenCalledTimes(1);
      expect(navigation.navigate).toHaveBeenCalledWith('Paywall', expect.objectContaining({ source: 'grant_detail', matchId: 'match-1' }));
    });

    // Ellenőr, 12-29: with the list of plans slow or failed, an account with a plan saw "Pro-ra váltok".
    describe('while it is not known whether this grant has a plan', () => {
      const ids = ['grant-detail-plan', 'grant-detail-upgrade', 'grant-detail-plan-reading', 'grant-detail-plan-retry'];
      const shown = (tree: renderer.ReactTestRenderer) =>
        ids.filter((id) => tree.root.findAll((n) => n.props.testID === id && typeof n.type === 'string').length > 0);
      const offered = (tree: renderer.ReactTestRenderer) => tree.root.findAll((n) => n.props.testID === 'grant-detail-offer').length > 0;

      it('the list is being read: neither the plan nor Pro is offered, the place is held and cannot be pressed', async () => {
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'reading', refetch: jest.fn() });
        const { tree, text, navigation } = await renderScreen(makeMatch());
        expect(shown(tree)).toEqual(['grant-detail-plan-reading']);
        expect(offered(tree)).toBe(false);
        expect(text).toContain(PLAN_LIST_READING_LABEL);
        for (const word of [GO_PRO_LABEL, TRY_PRO_LABEL, 'A Pro része', 'Akcióterv készítése', 'Készülj fel a beadásra']) expect(text).not.toContain(word);
        const held = tree.root.findAll((n) => n.props.testID === 'grant-detail-plan-reading' && n.props.accessibilityState !== undefined)[0];
        expect(held.props.accessibilityState).toEqual({ disabled: true, busy: true });
        expect(held.props.disabled).toBe(true);
        // the Copilot stays in reach beside it
        expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-copilot').length).toBeGreaterThan(0);
        expect(navigation.navigate).not.toHaveBeenCalled();
      });

      it('the read failed: the list can be asked for again, and Pro is not offered', async () => {
        const refetch = jest.fn();
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'failed', refetch });
        const { tree, text, byTestId, navigation } = await renderScreen(makeMatch());
        expect(shown(tree)).toEqual(['grant-detail-plan-retry']);
        expect(offered(tree)).toBe(false);
        expect(text).toContain(PLAN_LIST_RETRY_LABEL);
        for (const word of [GO_PRO_LABEL, TRY_PRO_LABEL, 'A Pro része', 'Készülj fel a beadásra']) expect(text).not.toContain(word);
        await act(async () => { byTestId('grant-detail-plan-retry').props.onPress(); });
        expect(refetch).toHaveBeenCalledTimes(1);
        expect(refetch).toHaveBeenCalledWith();
        expect(navigation.navigate).not.toHaveBeenCalled();
      });

      it('it is not known whether the account is Pro: the retry reads that too, and Pro is not offered', async () => {
        const refetch = jest.fn(); const reload = jest.fn();
        (useBilling as jest.Mock).mockReturnValue({ isPro: false, unknown: true, reload, trial: { available: false } });
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready', refetch });
        const { tree, text, byTestId, navigation } = await renderScreen(makeMatch());
        expect(shown(tree)).toEqual(['grant-detail-plan-retry']);
        expect(offered(tree)).toBe(false);
        for (const word of [GO_PRO_LABEL, TRY_PRO_LABEL, 'A Pro része', 'Készülj fel a beadásra']) expect(text).not.toContain(word);
        await act(async () => { byTestId('grant-detail-plan-retry').props.onPress(); });
        expect([reload.mock.calls.length, refetch.mock.calls.length]).toEqual([1, 1]);
        expect(navigation.navigate).not.toHaveBeenCalled();
        // still being read: the wait, not the retry
        (useBilling as jest.Mock).mockReturnValue({ isPro: false, unknown: true, reading: true, reload, trial: { available: false } });
        const waiting = await renderScreen(makeMatch());
        expect([shown(waiting.tree), offered(waiting.tree)]).toEqual([['grant-detail-plan-reading'], false]);
        // a plan already made opens as ever
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready', refetch });
        expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-plan']);
      });

      it('the free trial is not offered in its place either', async () => {
        (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: true } });
        for (const listState of ['reading', 'failed']) {
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState, refetch: jest.fn() });
          const { tree, text } = await renderScreen(makeMatch());
          expect(shown(tree)).toEqual([listState === 'reading' ? 'grant-detail-plan-reading' : 'grant-detail-plan-retry']);
          expect(text).not.toContain(TRY_PRO_LABEL);
          expect(offered(tree)).toBe(false);
        }
      });

      it('once the list is read, a grant without a plan gets the Pro offer and one with a plan opens it', async () => {
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready', refetch: jest.fn() });
        const none = await renderScreen(makeMatch());
        expect(shown(none.tree)).toEqual(['grant-detail-upgrade']);
        expect(offered(none.tree)).toBe(true);
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready', refetch: jest.fn() });
        expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-plan']);
      });

      it('a plan known from an earlier read opens whatever the list says now', async () => {
        for (const listState of ['reading', 'failed']) {
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState, refetch: jest.fn() });
          const { tree, text } = await renderScreen(makeMatch());
          expect(shown(tree)).toEqual(['grant-detail-plan']);
          expect(text).toContain('Akcióterv megnyitása');
        }
      });

      it('while the company itself is read the place is held; an account without a company waits for nothing', async () => {
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'reading', refetch: jest.fn() });
        (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: true });
        expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-plan-reading']);
        (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false });
        expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-upgrade']);
      });

      // Marveen 15144 (the Ellenőr measured it on #449): with the company's own read failed, the profile is null as
      // for an account without a company, and an account with a plan saw "Pro-ra váltok".
      describe('the company\'s own read failed', () => {
        const refreshProfile = jest.fn();
        const refetch = jest.fn();
        beforeEach(() => {
          refreshProfile.mockClear(); refetch.mockClear();
          (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false, failed: true, refreshProfile });
          // without a company's id the plan hook reads nothing and says so
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'reading', refetch });
        });

        it('neither the plan nor Pro is offered; the retry reads the company again, not the list of plans', async () => {
          const { tree, text, byTestId, navigation } = await renderScreen(makeMatch());
          expect(shown(tree)).toEqual(['grant-detail-plan-retry']);
          expect(offered(tree)).toBe(false);
          expect(text).toContain(PLAN_LIST_RETRY_LABEL);
          for (const word of [GO_PRO_LABEL, TRY_PRO_LABEL, 'A Pro része', 'Akcióterv készítése', 'Készülj fel a beadásra']) expect(text).not.toContain(word);
          await act(async () => { byTestId('grant-detail-plan-retry').props.onPress(); });
          expect(refreshProfile).toHaveBeenCalledTimes(1);
          expect(refetch).not.toHaveBeenCalled();
          expect(navigation.navigate).not.toHaveBeenCalled();
        });

        it('the free trial is not offered in its place either', async () => {
          (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: true } });
          const { tree, text } = await renderScreen(makeMatch());
          expect(shown(tree)).toEqual(['grant-detail-plan-retry']);
          expect(text).not.toContain(TRY_PRO_LABEL);
          expect(offered(tree)).toBe(false);
        });

        it('while the company is read again the place is held', async () => {
          (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: true, failed: true, refreshProfile });
          const { tree } = await renderScreen(makeMatch());
          expect(shown(tree)).toEqual(['grant-detail-plan-reading']);
          expect(offered(tree)).toBe(false);
        });

        it('a failed refresh of a company that is there changes nothing: the list of plans decides, and its retry is its own', async () => {
          (useProfile as jest.Mock).mockReturnValue({ profile: PROFILE, loading: false, failed: true, refreshProfile });
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready', refetch });
          expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-plan']);
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready', refetch });
          expect(shown((await renderScreen(makeMatch())).tree)).toEqual(['grant-detail-upgrade']);
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'failed', refetch });
          const { byTestId } = await renderScreen(makeMatch());
          await act(async () => { byTestId('grant-detail-plan-retry').props.onPress(); });
          expect(refetch).toHaveBeenCalledTimes(1);
          expect(refreshProfile).not.toHaveBeenCalled();
        });

        // Marveen 15251 (the Stratéga measured it): "Akcióterv készítése" stood there for a Pro account whose plan was ready.
        it('a Pro account gets the retry too, and it reads the company again; a closed grant has nothing to wait for', async () => {
          (useBilling as jest.Mock).mockReturnValue({ isPro: true });
          const pro = await renderScreen(makeMatch());
          expect(shown(pro.tree)).toEqual(['grant-detail-plan-retry']);
          expect(pro.text).not.toContain('Akcióterv készítése');
          await act(async () => { pro.byTestId('grant-detail-plan-retry').props.onPress(); });
          expect(refreshProfile).toHaveBeenCalledTimes(1);
          expect(pro.navigation.navigate).not.toHaveBeenCalled();
          (useBilling as jest.Mock).mockReturnValue({ isPro: false, trial: { available: false } });
          const closed = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
          expect(shown(closed.tree)).toEqual([]);
          expect(closed.text).toContain('Ez a kiírás lezárult');
        });
      });

      it('a Pro account is led to the plan screen while the list is read, and gets the retry once that failed', async () => {
        (useBilling as jest.Mock).mockReturnValue({ isPro: true });
        const refetch = jest.fn();
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'reading', refetch });
        const reading = await renderScreen(makeMatch());
        expect(shown(reading.tree)).toEqual(['grant-detail-plan']);
        expect(reading.text).toContain('Akcióterv készítése');
        (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'failed', refetch });
        const failed = await renderScreen(makeMatch());
        expect(shown(failed.tree)).toEqual(['grant-detail-plan-retry']);
        expect(failed.text).not.toContain('Akcióterv készítése');
        await act(async () => { failed.byTestId('grant-detail-plan-retry').props.onPress(); });
        expect(refetch).toHaveBeenCalledTimes(1);
      });

      it('a closed grant has nothing to wait for', async () => {
        for (const listState of ['reading', 'failed']) {
          (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState, refetch: jest.fn() });
          const { tree, text } = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
          expect(shown(tree)).toEqual([]);
          // the closed grant's own note stands in the offer's place
          expect(text).toContain('Ez a kiírás lezárult');
          expect(text).not.toContain('Készülj fel a beadásra');
        }
      });
    });

    it('a closed grant has no plan button for a free account either', async () => {
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p1', match_id: 'match-1' }], listState: 'ready' });
      const { byTestId } = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
      expect(byTestId('grant-detail-plan')).toBeUndefined();
      expect(byTestId('grant-detail-upgrade')).toBeUndefined();
    });
  });

  it('an expired grant shows it is closed, without the Pro offer or the plan button', async () => {
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    const { text, byTestId } = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
    expect(text).toContain('"Lejárt"');
    expect(text).toContain('2026. 10. 01.');
    expect(text).toContain('Ez a kiírás lezárult');
    expect(byTestId('grant-detail-plan')).toBeUndefined();
    expect(byTestId('grant-detail-upgrade')).toBeUndefined();
  });

  // Round 12-29 (B): the chat's three questions are here too, and go into its input, not out.
  describe('the ready questions', () => {
    const questions = (tree: renderer.ReactTestRenderer) =>
      tree.root.findAll((n) => /^Megnyitás a Copilotban: /.test(n.props.accessibilityLabel ?? '') && typeof n.props.onPress === 'function' && n.props.accessibilityRole === 'button');

    it('open the chat on this match with the question handed over', async () => {
      const { tree, navigation } = await renderScreen(makeMatch());
      const spy = jest.spyOn(require('../../hooks/useCopilotChat'), 'handDraft');
      const one = questions(tree).find((n) => n.props.accessibilityLabel.endsWith(STARTER_QUESTIONS[1]))!;
      await act(async () => { one.props.onPress(); });
      expect(spy).toHaveBeenCalledWith('match-1', STARTER_QUESTIONS[1]);
      expect(navigation.navigate).toHaveBeenCalledWith('CopilotChat', { matchId: 'match-1' });
      spy.mockRestore();
    });

    it('are not offered on a closed grant', async () => {
      const open = (await renderScreen(makeMatch())).text;
      expect(open).toContain('Kérdezd meg az AI-segítőt');
      // "Hasznos volt?" is about the reasoning, so it stays right under it, not under the questions
      expect(open.indexOf('Hasznos volt?')).toBeLessThan(open.indexOf('Kérdezd meg az AI-segítőt'));
      const { tree, text } = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
      expect(questions(tree)).toHaveLength(0);
      expect(text).not.toContain('Kérdezd meg az AI-segítőt');
    });
  });

  it('the amount has its name, except when it is the whole programme\'s budget', async () => {
    expect((await renderScreen(makeMatch({ amount_min: 5_000_000, amount_max: 25_000_000 }))).text).toContain('Igényelhető összeg');
    const budget = (await renderScreen(makeMatch({ amount_min: 1, amount_max: 138_937_500_000 }))).text;
    expect(budget).toContain('keretösszeg 138 937 500 000 Ft');
    expect(budget).not.toContain('Igényelhető összeg');
    expect((await renderScreen(makeMatch({ amount_min: null, amount_max: null }))).text).not.toContain('Igényelhető összeg');
  });

  it('after "Követem" one line says where the grant went, and it goes with the unfollowing', async () => {
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1', user_id: 'u-1' } });
    const { tree } = await renderScreen(makeMatch());
    const { FollowButton } = require('../../components/FollowButton');
    const line = () => JSON.stringify(tree.toJSON());
    expect(line()).not.toContain('Felvettük');
    act(() => { tree.root.findByType(FollowButton).props.onChange(true); });
    expect(line()).toContain(followedLine(true));
    // nobody has measured that a reminder goes to this account, so none is promised
    expect(followedLine(true) + followedLine(false)).not.toMatch(/e-mail|szólunk/);
    act(() => { tree.root.findByType(FollowButton).props.onChange(false); });
    expect(line()).not.toContain('Felvettük');
  });

  it('the Copilot button opens the chat on this match', async () => {
    const { byTestId, navigation } = await renderScreen(makeMatch());
    await act(async () => { byTestId('grant-detail-copilot').props.onPress(); });
    expect(navigation.navigate).toHaveBeenCalledWith('CopilotChat', { matchId: 'match-1' });
  });
});

// vc23 (Lumen L6): the offer comes right after the summary, the long part after it, the description folded.
describe('GrantDetailScreen order and folding (vc23 L6)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1' } });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  });
  afterEach(() => jest.useRealTimers());

  const LONG = 'A felhívás célja a kkv-k versenyképességének javítása eszközbeszerzéssel. '.repeat(6).trim();

  // Feature 4 (Péter 20014, 12-05): the official listing moved up, next to "Követem", right under the two labels.
  it('reads: the labels and the official link, then the reasoning, the Pro offer, eligibility and description', async () => {
    const { text } = await renderScreen(makeMatch());
    const at = (s: string) => text.indexOf(s);
    expect(at('Egyezés')).toBeGreaterThan(-1);
    expect(at('Hivatalos kiírás')).toBeGreaterThan(at('Egyezés'));
    expect(at('A cég létszáma és tevékenysége illik a kiíráshoz.')).toBeGreaterThan(at('Hivatalos kiírás'));
    expect(at('Készülj fel a beadásra')).toBeGreaterThan(at('A cég létszáma és tevékenysége illik a kiíráshoz.'));
    expect(at('Legalább 1 éve működő KKV.')).toBeGreaterThan(at('Készülj fel a beadásra'));
    expect(text).not.toContain('Hivatalos kiírás megnyitása');
  });

  // "B) Idővonal" PR 3: the days lead, as on the timeline card; the date and the exact amount beside them.
  it('the hero leads with the days to the deadline, then the date, the exact amount and the match', async () => {
    const { tree, text } = await renderScreen(makeMatch());
    // Every string under the node, joined: what the node shows.
    const allText = (n: renderer.ReactTestInstance | string): string[] => (typeof n === 'string' ? [n.replace(/\u00a0/g, ' ')] : n.children.flatMap(allText));
    const textOf = (id: string) => JSON.stringify(allText(tree.root.findAll((n) => n.props.testID === id && typeof n.type === 'string')[0]));
    expect(textOf('grant-hero-days')).toContain('"51"');
    expect(textOf('grant-hero-days')).toContain('nap a beadásig');
    expect(textOf('grant-hero-date')).toContain('2026. 12. 15.');
    expect(textOf('grant-hero-amount')).toContain('5 000 000 Ft - 25 000 000 Ft');
    // The number groups are held together on screen (no-break spaces): at ×1.3 the line breaks only at the dash.
    const amountNode = tree.root.findAll((n) => n.props.testID === 'grant-hero-amount' && typeof n.type === 'string')[0];
    expect([].concat(amountNode.props.children).join('')).toBe('5\u00A0000\u00A0000\u00A0Ft - 25\u00A0000\u00A0000\u00A0Ft');
    expect(textOf('grant-hero-score')).toContain('"Egyezés","87","%"');
    expect(text.indexOf('"51"')).toBeLessThan(text.indexOf('2026. 12. 15.'));

    const stale = await renderScreen(makeMatch({}, STALE_MATCH_STATUS));
    expect(stale.tree.root.findAll((n) => n.props.testID === 'grant-hero-score')).toHaveLength(0);
    expect(stale.text).toContain('Korábbi keresés találata (egyezés akkor: 87%)');
  });

  // The old deadline label ran 12 px off a 360 px screen at ×1.3: the facts row now wraps instead.
  it('the days and the facts sit in a row that wraps at a large font', async () => {
    const { tree } = await renderScreen(makeMatch());
    const row = tree.root.findAll((n) => n.props.testID === 'grant-hero-facts' && typeof n.type === 'string')[0];
    expect(row.findAll((n) => n.props.testID === 'grant-hero-days').length).toBeGreaterThan(0);
    const style = Object.assign({}, ...[row.props.style].flat(Infinity).filter(Boolean));
    expect(style.flexDirection).toBe('row');
    expect(style.flexWrap).toBe('wrap');
  });

  // Marveen 10667: the feedback stays, quiet; the main action is the only emphasis, in the bottom bar.
  it('the feedback is the quiet pair, and the bottom bar holds the main action and the Copilot', async () => {
    const { MatchFeedback } = require('../../components/MatchFeedback');
    const free = await renderScreen(makeMatch());
    expect(free.tree.root.findByType(MatchFeedback).props.quiet).toBe(true);
    const bar = () => free.tree.root.findAll((n) => n.props.testID === 'grant-detail-bar')[0];
    const inBar = (t: renderer.ReactTestInstance, id: string) => t.findAll((n) => n.props.testID === id).length > 0;
    expect(inBar(bar(), 'grant-detail-upgrade')).toBe(true);
    expect(inBar(bar(), 'grant-detail-copilot')).toBe(true);

    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    const pro = await renderScreen(makeMatch());
    const proBar = pro.tree.root.findAll((n) => n.props.testID === 'grant-detail-bar')[0];
    expect(inBar(proBar, 'grant-detail-plan')).toBe(true);
    expect(pro.tree.root.findAll((n) => n.props.testID === 'grant-detail-offer')).toHaveLength(0);

    const expired = await renderScreen(makeMatch({ deadline: new Date(2026, 9, 1, 12).toISOString() }));
    const expiredBar = expired.tree.root.findAll((n) => n.props.testID === 'grant-detail-bar')[0];
    expect(inBar(expiredBar, 'grant-detail-plan')).toBe(false);
    expect(inBar(expiredBar, 'grant-detail-copilot')).toBe(true);
    expect(JSON.stringify(expired.tree.toJSON())).toContain('Kérdezz a Copilottól');
  });

  it('a long description is folded to a few lines until "Teljes leírás"', async () => {
    const { tree } = await renderScreen(makeMatch({ description: LONG }));
    const desc = () => tree.root.findAll((n) => n.props.testID === 'grant-detail-description' && n.props.numberOfLines !== undefined)[0];
    const toggle = () => tree.root.findAll((n) => n.props.testID === 'grant-detail-description-toggle' && typeof n.props.onPress === 'function')[0];
    expect(desc().props.numberOfLines).toBe(6);
    expect(JSON.stringify(tree.toJSON())).toContain('Teljes leírás');
    await act(async () => { toggle().props.onPress(); });
    expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-description' && n.props.numberOfLines !== undefined)).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Kevesebb');
  });

  it('a short description is shown whole, with no toggle', async () => {
    const { tree } = await renderScreen(makeMatch());
    expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-description-toggle')).toHaveLength(0);
    expect(tree.root.findAll((n) => n.props.testID === 'grant-detail-description' && n.props.numberOfLines !== undefined)).toHaveLength(0);
  });
});

describe('isOpenableUrl', () => {
  it('opens only http(s) links from the scraped data', () => {
    expect(isOpenableUrl('https://palyazat.gov.hu')).toBe(true);
    expect(isOpenableUrl(' http://example.hu ')).toBe(true);
    expect(isOpenableUrl('javascript:alert(1)')).toBe(false);
    expect(isOpenableUrl('intent://x#Intent;end')).toBe(false);
    expect(isOpenableUrl('')).toBe(false);
    expect(isOpenableUrl(null)).toBe(false);
  });
});

// Round 11-21 (Ellenőr after #263, D3, D4): the view's heading structure of #264 had no test.
describe('GrantDetailScreen headings (round 11-21)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1' } });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  });
  afterEach(() => jest.useRealTimers());

  it('one level-1 heading for the view, the grant title as level 2', async () => {
    const { tree } = await renderScreen(makeMatch());
    const headings = tree.root
      .findAll((n) => typeof n.type === 'string' && n.props.role === 'heading')
      .map((n) => [n.props['aria-level'], [].concat(n.props.children).join('')]);
    expect(headings.filter(([level]) => level === 1)).toHaveLength(1);
    expect(headings).toContainEqual([2, 'KKV Digitalizációs Támogatás']);
  });

  // Ellenőr 10682 (A17): beside the list (1280 px) the page has its own h1 ("P-Search"); the panel must not add one.
  it('embedded beside the list: no level-1 heading; "Részletek" level 2, the title and the panels level 3', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <GrantDetailView match={makeMatch()} navigation={createNavigation() as any} embedded />
        </SafeAreaProvider>,
      );
    });
    const headings = tree.root
      .findAll((n) => typeof n.type === 'string' && n.props.role === 'heading')
      .map((n) => [n.props['aria-level'], [].concat(n.props.children).join('')]);
    expect(headings.filter(([level]) => level === 1)).toHaveLength(0);
    expect(headings).toContainEqual([2, 'Részletek']);
    expect(headings).toContainEqual([3, 'KKV Digitalizációs Támogatás']);
    expect(headings).toContainEqual([3, 'Miért ajánljuk']);
  });
});

// Ellenőr 10682 (A9, A10, A20) and the cut "Akcióterv megnyit…" at 360 px x1.3: holes the whole suite let through.
describe('GrantDetailScreen, Ellenőr 10682 holes', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-1' } });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p-1', match_id: 'match-1' }], listState: 'ready' });
  });
  afterEach(() => jest.useRealTimers());
  const colourOf = (n: any) => (StyleSheet.flatten(n.props.style) as { color?: string; backgroundColor?: string });

  it('the hero is night blue, not the card surface (A9); the big day count is saffron (A10)', async () => {
    const { tree } = await renderScreen(makeMatch());
    const hero = tree.root.findAll((n) => n.props.testID === 'grant-hero' && n.props.style !== undefined)[0];
    expect(colourOf(hero).backgroundColor).toBe(tokens.hero);
    expect(tokens.hero).not.toBe(tokens.surface);
    const days = tree.root.findAll((n) => n.props.testID === 'grant-hero-days')[0];
    const big = days.findAll((n) => typeof n.type === 'string' && /^\d+$/.test([].concat(n.props.children).join('')))[0];
    expect(colourOf(big).color).toBe(tokens.accent);
  });

  it('the Copilot icon beside the main action keeps its name (A20)', async () => {
    const { byTestId } = await renderScreen(makeMatch());
    expect(byTestId('grant-detail-copilot').props.accessibilityLabel).toBe('Kérdezz a Copilottól erről a találatról');
  });

  it('the main action is a button whose label may wrap ("Akcióterv megnyitása" was cut at 360 px x1.3)', async () => {
    const { tree } = await renderScreen(makeMatch());
    const main = tree.root.findAll((n) => n.props.testID === 'grant-detail-plan' && n.props.accessibilityRole !== undefined)[0];
    expect(main.props.accessibilityRole).toBe('button');
    const label = main.findAll((n) => typeof n.type === 'string' && [].concat(n.props.children).join('') === 'Akcióterv megnyitása')[0];
    expect(label).toBeTruthy();
    expect(label.props.numberOfLines).toBeUndefined();
  });
});

// Round 12-10 (C3): the quick check on the view, and what an excluded grant must not offer (Marveen 11373).
describe('GrantDetailScreen quick check (round 12-10, C3)', () => {
  const CODE = 'KEHOP_PLUSZ-5.1.0-26';
  const CALLS = JSON.parse(readFileSync(join(__dirname, '../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
  const STORED = 'Kizáró ok: a megvalósítás helye (…)';
  const AI_TEXT = 'A cég létszáma és tevékenysége illik a kiíráshoz.';
  const grant = { source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${CODE}` };
  const setProfile = jest.fn();
  const at = (project_county: string | null) =>
    (useProfile as jest.Mock).mockReturnValue({ setProfile, profile: { id: 'bp-1', company_name: 'Minta', employee_count: 12, yearly_revenue: 1, project_county } });
  const has = (tree: renderer.ReactTestRenderer, id: string) => tree.root.findAll((n) => n.props.testID === id).length > 0;

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(NOW);
    setProfile.mockClear();
    (useBilling as jest.Mock).mockReturnValue({ isPro: false });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
    (supabase as any).from = () => ({ select: async () => ({ data: CALLS, error: null }) });
    resetCallTextsForTest();
    await act(loadCallTexts);
  });
  afterEach(() => {
    delete (supabase as any).from;
    resetCallTextsForTest();
    jest.useRealTimers();
  });

  it('excluded: the reason with its source, no percentage, no AI text, no Pro offer, no new plan; the Copilot stays', async () => {
    at('Zala');
    for (const isPro of [false, true]) {
      (useBilling as jest.Mock).mockReturnValue({ isPro });
      const { tree, text } = await renderScreen(makeMatch(grant));
      expect(text).toContain('Kizáró ok: a megvalósítás helye (a kiírásban: csak Baranya');
      expect(text).toContain('A felhívás 2026. 10. 27-i szövege alapján');
      expect(text).toContain('Pontosítsd a cégprofilt');
      expect(text).not.toContain(AI_TEXT);
      expect(text).not.toContain('Miért ajánljuk');
      for (const id of ['grant-hero-score', 'grant-detail-upgrade', 'grant-detail-offer', 'grant-detail-plan']) expect([id, has(tree, id)]).toEqual([id, false]);
      expect(has(tree, 'grant-detail-copilot')).toBe(true);
    }
  });

  // Round 12-10 (Marveen 11533)
  describe('a call we have not read', () => {
    const URL = 'https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=NINCS-1.1.1-26';
    const SENTENCE = 'Ennél a kiírásnál a feltételeket még nem ellenőriztük. A beadás előtt nézd meg a hivatalos kiírást.';
    beforeEach(() => at('Zala'));

    it('says so in the place of the check, and opens the official call', async () => {
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      const { tree, text, byTestId } = await renderScreen(makeMatch({ source_url: URL }));
      expect(text).toContain(SENTENCE);
      expect(text).toContain(AI_TEXT);
      expect(has(tree, 'eligibility-panel')).toBe(false);
      await act(async () => { byTestId('grant-detail-unread-source').props.onPress(); });
      expect(openURL).toHaveBeenCalledWith(URL);
      openURL.mockRestore();
    });

    // Ellenőr 11575
    it.each([[false, 2], [true, 3]])('embedded %s: its title is level %i like the other panels\', and the button is 44 px tall', async (embedded, level) => {
      let tree!: renderer.ReactTestRenderer;
      await act(async () => {
        tree = renderer.create(
          <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
            <GrantDetailView match={makeMatch({ source_url: URL })} navigation={createNavigation() as any} embedded={embedded} />
          </SafeAreaProvider>,
        );
      });
      const panel = tree.root.findAll((n) => n.props.testID === 'grant-detail-unread' && typeof n.type === 'string')[0];
      expect(panel.findAll((n) => n.props.role === 'heading')[0].props['aria-level']).toBe(level);
      const button = panel.findAll((n) => n.props.testID === 'grant-detail-unread-source' && n.props.contentStyle)[0];
      expect(StyleSheet.flatten(button.props.contentStyle).minHeight).toBeGreaterThanOrEqual(44);
      act(() => tree.unmount());
    });

    it('without a link there is the sentence, and no button', async () => {
      const { tree, text } = await renderScreen(makeMatch({ source_url: null }));
      expect(text).toContain(SENTENCE);
      expect(has(tree, 'grant-detail-unread-source')).toBe(false);
    });

    it('says nothing when: the call is read, the calls could not be read, the grant is closed, the last search did check it, there is no profile', async () => {
      const shows = async (m: ReturnType<typeof makeMatch>) => has((await renderScreen(m)).tree, 'grant-detail-unread');
      expect(await shows(makeMatch(grant))).toBe(false);
      expect(await shows(makeMatch({ source_url: URL, deadline: '2020-01-01T00:00:00Z' }))).toBe(false);
      expect(await shows({ ...makeMatch({ source_url: URL }), match_score: 0, match_reasoning: STORED })).toBe(false);
      (useProfile as jest.Mock).mockReturnValue({ setProfile, profile: null });
      expect(await shows(makeMatch({ source_url: URL }))).toBe(false);
      at('Zala');
      (supabase as any).from = () => ({ select: async () => ({ data: null, error: { message: 'x' } }) });
      resetCallTextsForTest();
      expect(await shows(makeMatch({ source_url: URL }))).toBe(false);
    });
  });

  describe('the rules could not be read (12-31)', () => {
    const fail = () => { (supabase as any).from = () => ({ select: async () => ({ data: null, error: { message: 'x' } }) }); };
    beforeEach(() => { at('Zala'); resetCallTextsForTest(); fail(); });

    it('the check\'s place offers to read them again, and the reason comes with them', async () => {
      const { tree, byTestId } = await renderScreen(makeMatch(grant));
      expect(has(tree, 'grant-detail-check-failed')).toBe(true);
      expect(has(tree, 'eligibility-panel')).toBe(false);
      (supabase as any).from = () => ({ select: async () => ({ data: CALLS, error: null }) });
      await act(async () => { byTestId('grant-detail-check-retry').props.onPress(); });
      expect(has(tree, 'grant-detail-check-failed')).toBe(false);
      expect(has(tree, 'eligibility-panel')).toBe(true);
    });

    it('not on a closed grant, not where the last search stored the reason, not without a company', async () => {
      const shows = async (m: ReturnType<typeof makeMatch>) => has((await renderScreen(m)).tree, 'grant-detail-check-failed');
      expect(await shows(makeMatch({ ...grant, deadline: '2020-01-01T00:00:00Z' }))).toBe(false);
      expect(await shows({ ...makeMatch(grant), match_score: 0, match_reasoning: STORED })).toBe(false);
      (useProfile as jest.Mock).mockReturnValue({ setProfile, profile: null });
      expect(await shows(makeMatch(grant))).toBe(false);
    });
  });

  it('excluded, but a plan was made before: it still opens', async () => {
    at('Zala');
    (useBilling as jest.Mock).mockReturnValue({ isPro: true });
    (useActionPlan as jest.Mock).mockReturnValue({ plans: [{ id: 'p', match_id: 'match-1' }], listState: 'ready' });
    const { text, byTestId } = await renderScreen(makeMatch(grant));
    expect(text).toContain('Akcióterv megnyitása');
    expect(byTestId('grant-detail-plan')).toBeDefined();
  });

  // Ellenőr, 12-29: an excluded grant's plan stays in reach when the list of plans could not be read.
  it('excluded and the list of plans unknown: nothing while it is read, the retry after a failure, for a Pro account too', async () => {
    at('Zala');
    const bar = (tree: renderer.ReactTestRenderer) =>
      ['grant-detail-plan', 'grant-detail-upgrade', 'grant-detail-plan-reading', 'grant-detail-plan-retry'].filter((id) => has(tree, id));
    for (const isPro of [false, true]) {
      (useBilling as jest.Mock).mockReturnValue({ isPro });
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'reading', refetch: jest.fn() });
      const reading = await renderScreen(makeMatch(grant));
      expect([isPro, bar(reading.tree)]).toEqual([isPro, []]);
      const refetch = jest.fn();
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'failed', refetch });
      const failed = await renderScreen(makeMatch(grant));
      expect([isPro, bar(failed.tree)]).toEqual([isPro, ['grant-detail-plan-retry']]);
      expect(has(failed.tree, 'grant-detail-offer')).toBe(false);
      await act(async () => { failed.byTestId('grant-detail-plan-retry').props.onPress(); });
      expect(refetch).toHaveBeenCalledTimes(1);
      (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready', refetch: jest.fn() });
      expect([isPro, bar((await renderScreen(makeMatch(grant))).tree)]).toEqual([isPro, []]);
    }
  });

  it('"nem tudjuk" is not an exclusion: everything stays, and the missing data are asked for', async () => {
    at(null);
    const { tree, text } = await renderScreen(makeMatch(grant));
    expect(text).toContain('Nem tudjuk, hiányzik: ');
    expect(text).toContain(AI_TEXT);
    for (const id of ['grant-hero-score', 'grant-detail-upgrade', 'grant-detail-offer', 'eligibility-edit-location']) expect([id, has(tree, id)]).toEqual([id, true]);
  });

  it('the verdict is worked out here, not taken from the list: the route keeps an old mark', async () => {
    at('Heves');
    const { tree, text } = await renderScreen({ ...makeMatch(grant), exclusion_reason: STORED });
    expect(text).not.toContain('Kizáró ok');
    expect(has(tree, 'grant-hero-score')).toBe(true);
  });

  it('stored as excluded, corrected since: no 0%, not the old reason, and the next search is named', async () => {
    at('Heves');
    const { tree, text } = await renderScreen({ ...makeMatch(grant), match_score: 0, match_reasoning: STORED });
    expect(text).not.toContain(STORED);
    expect(text).toContain('Az egyezést a következő keresés számolja ki.');
    expect(has(tree, 'grant-hero-score')).toBe(false);
    expect(has(tree, 'grant-detail-upgrade')).toBe(true);
  });

  it('the AI\'s recommendation can be reported; our own exclusion reason in its place cannot (Marveen 13740)', async () => {
    at('Heves');
    const shown = await renderScreen(makeMatch(grant));
    expect(shown.text).toContain(AI_TEXT);
    expect(shown.tree.root.findAllByType(AiReport).map((r) => r.props.subject)).toEqual([{ surface: 'recommendation', matchId: makeMatch(grant).id }]);
    const ours = await renderScreen({ ...makeMatch(grant), match_score: 0, match_reasoning: STORED });
    expect(ours.tree.root.findAllByType(AiReport)).toHaveLength(0);
  });

  it('stored as excluded and the rules did not load: the stored reason stands, with no offer', async () => {
    resetCallTextsForTest();
    (supabase as any).from = () => ({ select: async () => ({ data: null, error: { message: 'no such table' } }) });
    at('Zala');
    const { tree, text } = await renderScreen({ ...makeMatch(grant), match_score: 0, match_reasoning: STORED });
    expect(text).toContain(STORED);
    expect(text).not.toContain('Miért ajánljuk');
    for (const id of ['eligibility-panel', 'grant-hero-score', 'grant-detail-upgrade', 'grant-detail-offer']) expect([id, has(tree, id)]).toEqual([id, false]);
  });

  it('an expired grant asks for nothing; an excluded one still says why', async () => {
    at('Zala');
    const { tree, text } = await renderScreen(makeMatch({ ...grant, deadline: new Date(2026, 8, 1).toISOString() }));
    expect(has(tree, 'eligibility-panel')).toBe(false);
    expect(text).toContain('profilodban: Zala). A felhívás 2026. 10. 27-i szövege alapján.');
  });

  it('a call we have not read, and nobody signed in: the view is as it was', async () => {
    at('Zala');
    const other = await renderScreen(makeMatch());
    expect(has(other.tree, 'eligibility-panel')).toBe(false);
    expect(other.text).toContain(AI_TEXT);
    (useProfile as jest.Mock).mockReturnValue({ profile: null, setProfile });
    const nobody = await renderScreen(makeMatch(grant));
    expect(has(nobody.tree, 'eligibility-panel')).toBe(false);
    expect(nobody.text).toContain(AI_TEXT);
  });

  it('a saved answer goes to the shared profile, the list is told first; the revenue opens the company form', async () => {
    at('Zala');
    const order: string[] = [];
    const navigation = createNavigation();
    setProfile.mockImplementation(() => order.push('profile'));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <GrantDetailView match={makeMatch(grant)} navigation={navigation as any} embedded onAnswered={() => order.push('list')} />
        </SafeAreaProvider>,
      );
    });
    const panel = tree.root.findByType(EligibilityPanel).props;
    expect(panel.headingLevel).toBe(3);
    act(() => panel.onProfile({ id: 'bp-1', project_county: 'Heves' }));
    expect(order).toEqual(['list', 'profile']);
    expect(setProfile).toHaveBeenCalledWith({ id: 'bp-1', project_county: 'Heves' });
    act(() => panel.onEditCompany());
    expect(navigation.navigate).toHaveBeenCalledWith('Onboarding', { edit: true });

    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    act(() => panel.onOpenSource('javascript:alert(1)'));
    expect(opened).not.toHaveBeenCalled();
    act(() => panel.onOpenSource('https://example.hu/felhivas.pdf'));
    expect(opened).toHaveBeenCalledWith('https://example.hu/felhivas.pdf');
    opened.mockRestore();
  });
});
