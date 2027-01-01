// Who gets the way to Pro under the daily limit's message: only an account known to be free (2027-01-01).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { CopilotChatScreen } from '../CopilotChatScreen';

let mockBilling: object = {};
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../context/BillingContext', () => ({ useBilling: () => mockBilling }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: { id: 'bp' } }) }));
jest.mock('../../components/copilot/CopilotPanel', () => ({ CopilotPanel: 'CopilotPanel' }));
jest.mock('../../lib/supabase', () => ({ supabase: {} }));

const render = async (billing: object) => {
  mockBilling = billing;
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true };
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<CopilotChatScreen navigation={navigation as any} route={{ key: 'c', name: 'CopilotChat', params: { matchId: 'm-1' } } as any} />);
  });
  const aboutPro = tree.root.find((n) => (n.type as unknown) === 'CopilotPanel').props.onAboutPro as (() => void) | undefined;
  await act(async () => { aboutPro?.(); });
  const went = navigation.navigate.mock.calls;
  await act(async () => { tree.unmount(); });
  return went;
};

it('a free account gets the way to Pro; a Pro one, one being read and one that could not be read do not', async () => {
  const free = { isPro: false, isLoading: false, unknown: false };
  expect(await render(free)).toEqual([['Paywall']]);
  for (const over of [{ isPro: true }, { isLoading: true }, { unknown: true }]) expect(await render({ ...free, ...over })).toEqual([]);
});
