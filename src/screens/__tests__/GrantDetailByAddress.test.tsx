// Round 12-18 (web review, item 4): the details opened from their web address, where only the match's id is known.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GrantDetailScreen } from '../GrantDetailScreen';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { useActionPlan } from '../../hooks/useActionPlan';
import { fetchGrantWindows } from '../../lib/grantWindows';
import { trackCalls } from '../../test-utils/events';

jest.mock('../../context/BillingContext', () => ({ useBilling: jest.fn() }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: jest.fn() }));
jest.mock('../../hooks/useActionPlan', () => ({ useActionPlan: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));
jest.mock('../../lib/grantWindows', () => ({ ...jest.requireActual('../../lib/grantWindows'), fetchGrantWindows: jest.fn() }));
const mockEq = jest.fn();
const mockAnswer = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const other = Promise.resolve({ data: [], error: null });
        if (table !== 'grant_matches') return other;
        return { eq: (column: string, value: string) => { mockEq(column, value); return { maybeSingle: () => mockAnswer() }; } };
      },
    }),
  },
}));

const ID = '00000000-0000-4000-8000-000000000100';
const ROW = {
  id: ID, business_id: 'b1', grant_id: 'g1', match_score: 87, match_reasoning: 'Illik hozzád.', status: 'new', created_at: '',
  grants: { id: 'g1', title: 'KKV eszközbeszerzés', description: 'Leírás.', provider: 'GINOP', grant_type: 'támogatás', amount_min: null, amount_max: null, deadline: '2099-01-01T00:00:00Z', eligibility_criteria: null, source_url: 'https://www.palyazat.gov.hu/palyazatok/redirect?code=GINOP_PLUSZ-2.1.3-24', created_at: '' },
};

let tree: renderer.ReactTestRenderer | undefined;
async function open() {
  const navigation = { canGoBack: jest.fn(() => true), goBack: jest.fn(), navigate: jest.fn(), popTo: jest.fn() };
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <GrantDetailScreen navigation={navigation as never} route={{ key: 'k', name: 'GrantDetail', params: { match: ID } }} />
      </SafeAreaProvider>,
    );
  });
  const button = (id: string) => tree!.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
  return { navigation, button, text: () => JSON.stringify(tree!.toJSON()) };
}

beforeEach(() => {
  jest.clearAllMocks();
  (useBilling as jest.Mock).mockReturnValue({ isPro: true });
  (useProfile as jest.Mock).mockReturnValue({ profile: null });
  (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  (fetchGrantWindows as jest.Mock).mockResolvedValue([]);
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});

describe('the details opened from their address', () => {
  it('loads that one match and shows it; not counted as an opening from the list', async () => {
    mockAnswer.mockResolvedValue({ data: ROW, error: null });
    const r = await open();
    expect(mockEq.mock.calls).toEqual([['id', ID]]);
    expect(r.text()).toContain('KKV eszközbeszerzés');
    expect(r.button('grant-detail-plan')).toBeDefined();
    expect(trackCalls('match_open')).toHaveLength(0);
  });

  it('the submission windows count here too: the closing that is valid now, not the row\'s own deadline', async () => {
    mockAnswer.mockResolvedValue({ data: ROW, error: null });
    (fetchGrantWindows as jest.Mock).mockResolvedValue([
      { call_code: 'GINOP_PLUSZ-2.1.3-24', label: '1. szakasz', opens_at: '2020-01-01T00:00:00Z', closes_at: '2098-05-04T10:00:00Z', amount_min: null, amount_max: null },
    ]);
    const r = await open();
    expect(r.text()).toContain('2098. 05. 04.');
    expect(r.text()).not.toContain('2099. 01. 01.');
  });

  it('a match that is not there (deleted, someone else\'s, not an id) says so and leads home', async () => {
    for (const answer of [{ data: null, error: null }, { data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } }]) {
      mockAnswer.mockResolvedValue(answer);
      const r = await open();
      expect(r.text()).toContain('Ez a találat már nincs a listádon.');
      expect(r.button('grant-detail-retry')).toBeUndefined();
      act(() => r.button('grant-detail-home').props.onPress());
      expect(r.navigation.popTo).toHaveBeenCalledWith('Home');
      act(() => tree!.unmount());
    }
  });

  it('a failed read is not "not there": it can be tried again', async () => {
    mockAnswer.mockResolvedValueOnce({ data: null, error: { code: '', message: 'Failed to fetch' } }).mockResolvedValue({ data: ROW, error: null });
    const r = await open();
    expect(r.text()).toContain('A pályázat most nem töltődött be.');
    expect(r.text()).not.toContain('már nincs a listádon');
    await act(async () => { r.button('grant-detail-retry').props.onPress(); });
    expect(r.text()).toContain('KKV eszközbeszerzés');
  });
});
