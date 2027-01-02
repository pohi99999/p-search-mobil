// Round 12-10 (C3, Marveen 11394): a plan saved before the quick check says that its call rules the company out.
import { readFileSync } from 'fs';
import { join } from 'path';
import React, { useState as mockUseState } from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ActionPlanScreen } from '../ActionPlanScreen';
import { MAX_ACTION_FONT_SCALE } from '../../components/detail/EligibilityPanel';
import { SCREEN_TITLES } from '../../config/screenTitles';
import { saveEligibilityAnswers } from '../../lib/eligibilityData';
import type { ActionPlanScreenProps } from '../../types/navigation';
import type { BusinessProfile } from '../../types/database';

const link = (code: string) => ({ source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${code}` });
let mockCalls: unknown[];
const mockReadMatches = jest.fn();
const mockGrants = { m1: link('KEHOP_PLUSZ-5.1.0-26'), m2: link('GINOP_PLUSZ-2.1.3-24'), m3: link('NEM_OLVASTUK-1') };
jest.mock('../../lib/supabase', () => ({ supabase: {} }));
jest.mock('../../utils/documentGenerator', () => ({ generateAndSharePDF: jest.fn() }));
jest.mock('../../lib/eligibilityData', () => ({
  ...jest.requireActual('../../lib/eligibilityData'),
  fetchCallTexts: async () => mockCalls,
  fetchMatchGrants: async (ids: string[]) => {
    mockReadMatches(ids);
    return mockGrants;
  },
  saveEligibilityAnswers: jest.fn(),
}));
const mockPlans = ['m1', 'm2', 'm3'].map((m, i) => ({ id: `p${i + 1}`, match_id: m, title: `Terv ${m}`, ai_context: {}, created_at: '2026-12-01T00:00:00Z' }));
jest.mock('../../hooks/useActionPlan', () => ({
  useActionPlan: () => ({ plans: mockPlans, tasks: {}, loading: false, error: null, refetch: jest.fn(), updateTaskStatus: jest.fn(), generatePlanForMatch: jest.fn(), isPlanRunning: () => false }),
}));
let mockStart: BusinessProfile;
jest.mock('../../context/ProfileContext', () => ({
  useProfile: () => {
    const [profile, setProfile] = mockUseState(mockStart);
    return { profile, setProfile, loading: false };
  },
}));
jest.mock('../../hooks/useProfileGate', () => ({ useProfileGate: () => ({ gate: (a: () => void) => a(), dialog: null }) }));
jest.mock('../../hooks/useInterstitialAd', () => ({ useInterstitialAd: () => ({ showAdIfAvailable: (cb: () => void) => cb() }) }));

const CALLS = JSON.parse(readFileSync(join(__dirname, '../../lib/__tests__/fixtures/callTexts.json'), 'utf8'));
const company = (p: Partial<BusinessProfile>) => ({ id: 'b1', company_name: 'Minta Kft.', employee_count: 12, yearly_revenue: 180_000_000, ...p }) as BusinessProfile;
const ZALA = company({ project_county: 'Zala' });

let tree: renderer.ReactTestRenderer;
async function open(profile: BusinessProfile, matchId?: string, bottom = 0) {
  mockStart = profile;
  const navigation = { navigate: jest.fn(), setParams: jest.fn() };
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom } }}>
        <ActionPlanScreen navigation={navigation as unknown as ActionPlanScreenProps['navigation']} route={{ key: 'plan', name: 'ActionPlan', params: { matchId } }} />
      </SafeAreaProvider>,
    );
  });
  return navigation;
}
const strings = (n: renderer.ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(strings).join(''));
const host = (id: string, within = tree.root) => within.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const text = (id: string) => host(id).map(strings).join('|').replace(/\u00a0/g, ' ');
const press = (id: string) => act(async () => { tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });

describe('a saved plan of a call that rules the company out', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 11, 10, 10) });
    mockCalls = CALLS;
    mockReadMatches.mockReset();
    (saveEligibilityAnswers as jest.Mock).mockReset();
  });
  afterEach(() => { act(() => tree.unmount()); jest.useRealTimers(); });

  it('says the reason and its source above the steps, on that plan only', async () => {
    await open(ZALA);
    expect(text('plan-exclusion-text')).toMatch(/^Kizáró ok: a megvalósítás helye \(.+Zala\)$/);
    expect(text('plan-exclusion-source')).toMatch(/^A felhívás 2026\. 10\. 27-i szövege alapján$/);
    expect(host('plan-exclusion', host('action-plan-p1')[0])).toHaveLength(1);
    const ids = tree.root.findAll((n) => typeof n.type === 'string' && ['action-plan-hero', 'plan-exclusion', 'action-plan-steps'].includes(n.props.testID)).map((n) => n.props.testID);
    expect(ids.slice(0, 3)).toEqual(['action-plan-hero', 'plan-exclusion', 'action-plan-steps']);
  });

  it('the last step stays above the phone\'s navigation buttons', async () => {
    await open(ZALA, 'm1', 48);
    const scroll = tree.root.findAll((n) => n.props.testID === 'action-plan-scroll' && n.props.contentContainerStyle)[0];
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(24 + 48);
  });

  it('a corrected value takes it away at once, and the save is confirmed', async () => {
    (saveEligibilityAnswers as jest.Mock).mockResolvedValue(company({ project_county: 'Heves' }));
    await open(ZALA, 'm1');
    await press('plan-exclusion-fix');
    expect(host('eligibility-question-project_county')).toHaveLength(1);
    await press('plan-exclusion-fix');
    expect(host('eligibility-question-project_county')).toHaveLength(0);
    await press('plan-exclusion-fix');
    const form = host('eligibility-question-project_county')[0];
    await act(async () => { form.findAll((n) => n.props.testID === 'eligibility-option-Heves' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(saveEligibilityAnswers).toHaveBeenCalledWith('b1', { project_county: 'Heves' });
    expect(host('plan-exclusion')).toHaveLength(0);
    expect(strings(tree.root)).toContain('Mentettük a cégprofilodba.');
  });

  // Ellenőr 11500: four ways the band could go wrong that no test saw.
  it('an answer that still rules the company out closes the question, and the new reason stands there', async () => {
    (saveEligibilityAnswers as jest.Mock).mockResolvedValue(company({ project_county: 'Vas' }));
    await open(ZALA, 'm1');
    await press('plan-exclusion-fix');
    const form = host('eligibility-question-project_county')[0];
    await act(async () => { form.findAll((n) => n.props.testID === 'eligibility-option-Vas' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(text('plan-exclusion-text')).toMatch(/Vas\)$/);
    expect(host('eligibility-question-project_county')).toHaveLength(0);
    expect(strings(host('plan-exclusion')[0])).toContain('Pontosítsd a cégprofilt');
  });

  it('the button says what it does next: correct, then cancel', async () => {
    await open(ZALA, 'm1');
    expect(strings(host('plan-exclusion')[0])).not.toContain('Mégse');
    await press('plan-exclusion-fix');
    expect(strings(host('plan-exclusion')[0])).toContain('Mégse');
    expect(strings(host('plan-exclusion')[0])).not.toContain('Pontosítsd a cégprofilt');
  });

  it('an amount in the reason does not break between its digits, and the long button stops growing in time', async () => {
    await open(company({ yearly_revenue: 5_000_000 }), 'm2');
    const reason = host('plan-exclusion-text').map(strings).join('');
    expect(reason).toMatch(/5\u00a0000\u00a0000\u00a0Ft/);
    expect(reason).not.toMatch(/\d \d|\d Ft/);
    const fix = tree.root.findAll((n) => n.props.testID === 'plan-exclusion-fix' && typeof n.props.onPress === 'function')[0];
    expect(fix.props.maxFontSizeMultiplier).toBe(MAX_ACTION_FONT_SCALE);
  });

  it("the page title stops growing before it pushes the Copilot button off a 320 px screen", async () => {
    await open(ZALA, 'm1');
    const title = tree.root.findAll((n) => n.props.role === 'heading' && n.props['aria-level'] === 1 && n.props.maxFontSizeMultiplier)[0];
    // the screen is named as the button that opens it ("Akcióterv megnyitása") and as its browser title
    expect(strings(title)).toBe('Akcióterv');
    expect(SCREEN_TITLES.ActionPlan.startsWith('Akcióterv')).toBe(true);
    expect(title.props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.5);
  });

  it("only the shown plans' calls are read: one plan asks for one", async () => {
    await open(ZALA, 'm1');
    expect(mockReadMatches.mock.calls).toEqual([[['m1']]]);
    act(() => tree.unmount());
    mockReadMatches.mockReset();
    await open(ZALA);
    expect(mockReadMatches.mock.calls).toEqual([[['m1', 'm2', 'm3']]]);
  });

  it('a value of the company form opens that form', async () => {
    const navigation = await open(company({ yearly_revenue: 5_000_000 }), 'm2');
    expect(text('plan-exclusion-text')).toMatch(/^Kizáró ok: éves árbevétel/);
    await press('plan-exclusion-fix');
    expect(navigation.navigate).toHaveBeenCalledWith('Onboarding', { edit: true });
  });

  it('"nem tudjuk" is not an exclusion, and without the rules nothing shows', async () => {
    await open(company({}));
    expect(host('action-plan-steps')).toHaveLength(3);
    expect(host('plan-exclusion')).toHaveLength(0);
    act(() => tree.unmount());
    mockCalls = [];
    await open(ZALA);
    expect(host('action-plan-steps')).toHaveLength(3);
    expect(host('plan-exclusion')).toHaveLength(0);
  });
});
