// Round 12-31 (Ellenőr 15471): the text that leaves the user's hands, measured through the whole detail screen with a match and a company
// that carry made-up marker values. None of them may appear in what the share sheet gets.
import React from 'react';
import { Share } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GrantDetailScreen } from '../GrantDetailScreen';
import { useBilling } from '../../context/BillingContext';
import { useProfile } from '../../context/ProfileContext';
import { useActionPlan } from '../../hooks/useActionPlan';

jest.mock('../../context/BillingContext', () => ({ useBilling: jest.fn() }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: jest.fn() }));
jest.mock('../../hooks/useActionPlan', () => ({ useActionPlan: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn() } }));
jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const match = {
  id: 'match-zzz',
  business_id: 'bp-zzz',
  grant_id: 'g-1',
  match_score: 87,
  match_reasoning: 'ZZREASON: a Zzcég Kft. 12 fővel 87% eséllyel illik.',
  status: 'new',
  created_at: '',
  grants: {
    id: 'g-1',
    title: 'Kitalált kiírás',
    description: 'ZZDESC',
    provider: 'ZZPROVIDER',
    grant_type: 'támogatás',
    amount_min: 5_000_000,
    amount_max: 25_000_000,
    deadline: new Date(2027, 1, 15, 12).toISOString(),
    eligibility_criteria: 'ZZELIG',
    source_url: 'https://pelda.hu/kiiras',
    created_at: '',
  },
};

it('share text: public data of the call only', async () => {
  (useBilling as jest.Mock).mockReturnValue({ isPro: true });
  (useProfile as jest.Mock).mockReturnValue({ profile: { id: 'bp-zzz', user_id: 'u-zzz', company_name: 'Zzcég Kft.', tax_number: '12345678-2-42', yearly_revenue: 90000000, employee_count: 12, industry_code: '6201', goals: 'ZZGOAL' } });
  (useActionPlan as jest.Mock).mockReturnValue({ plans: [], listState: 'ready' });
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <GrantDetailScreen navigation={{ canGoBack: () => true, goBack: jest.fn(), navigate: jest.fn() } as never} route={{ key: 'k', name: 'GrantDetail', params: { match } } as never} />
      </SafeAreaProvider>,
    );
  });
  const button = tree.root.findAll((n) => n.props.testID === 'grant-detail-share' && typeof n.props.onPress === 'function')[0];
  await act(async () => { button.props.onPress(); });
  expect(share).toHaveBeenCalledTimes(1);
  const text = (share.mock.calls[0][0] as { message: string }).message;
  expect(text).toContain('Kitalált kiírás');
  expect(text).not.toMatch(/ZZ|Zzc|%|87|12345678|6201|90 000 000|u-zzz|bp-zzz/i);
  act(() => tree.unmount());
});
