// Round 12-31: the company form has the menu beside it, so one click leaves it. What was typed must not go without a word.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native-paper';
import { forgetUnsavedForTest, LEFT_UNSAVED, OnboardingScreen, UNSAVED_NOTE } from '../OnboardingScreen';
import { notify } from '../../lib/notify';

const PROFILE = { id: 'b1', company_name: 'Példa Kft.', tax_number: '', industry_code: '2562', employee_count: 12, yearly_revenue: 5000000, net_revenue: null, goals: 'gép' };
let mockProfile: Record<string, unknown> | null = PROFILE;
const mockRefresh = jest.fn();
let mockSaveError: { message: string } | null = null;
const mockUpdates: Record<string, unknown>[] = [];
jest.mock('../../lib/notify', () => ({ notify: jest.fn() }));
jest.mock('../../components/AdBanner', () => ({ AdBanner: () => null }));
jest.mock('../../services/events', () => ({ profileFlags: () => ({}), track: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => ({ profile: mockProfile, refreshProfile: mockRefresh }) }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }) },
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    from: () => ({ update: (v: Record<string, unknown>) => { mockUpdates.push(v); return { eq: () => Promise.resolve({ error: mockSaveError }) }; } }),
  },
}));

const open = async (edit = true) => {
  let t!: renderer.ReactTestRenderer;
  const leave = () => act(() => { t.unmount(); });
  const navigation = { goBack: jest.fn(leave), canGoBack: () => true, navigate: jest.fn(), replace: jest.fn() };
  await act(async () => { t = renderer.create(<OnboardingScreen navigation={navigation as never} route={{ key: 'o', name: 'Onboarding', params: edit ? { edit: true } : undefined } as never} />); });
  const field = (label: string) => t.root.findAllByType(TextInput).find((f) => f.props.accessibilityLabel === label)!;
  const has = (id: string) => t.root.findAll((n) => n.props.testID === id).length > 0;
  const press = (id: string) => act(async () => { t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });
  const type = (label: string, text: string) => act(() => { field(label).props.onChangeText(text); });
  return { t, field, has, press, type, leave };
};

beforeEach(() => { jest.clearAllMocks(); forgetUnsavedForTest(); mockProfile = PROFILE; mockSaveError = null; mockUpdates.length = 0; });

it('left with a change: it is said, and the form opened again has what was typed, marked as unsaved', async () => {
  const first = await open();
  first.type('Cégnév', 'Példa Gépgyártó Kft.');
  first.leave();
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(...LEFT_UNSAVED);
  const again = await open();
  expect(again.field('Cégnév').props.value).toBe('Példa Gépgyártó Kft.');
  expect(JSON.stringify(again.t.toJSON())).toContain(UNSAVED_NOTE);
  await again.press('onboarding-back-to-stored');
  expect(again.field('Cégnév').props.value).toBe('Példa Kft.');
  expect(again.has('onboarding-brought-back')).toBe(false);
  again.leave();
  expect(notify).toHaveBeenCalledTimes(1);
});

it('nothing changed, or changed back: not a word, nothing is kept', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  first.type('Cégnév', 'Példa Kft.');
  first.leave();
  expect(notify).not.toHaveBeenCalled();
  expect((await open()).has('onboarding-brought-back')).toBe(false);
});

it('"Mégse" drops it, as it says', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  await first.press('onboarding-cancel');
  expect(notify).not.toHaveBeenCalled();
  expect((await open()).field('Cégnév').props.value).toBe('Példa Kft.');
});

it('the back arrow keeps it', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  await first.press('onboarding-back');
  expect(notify).toHaveBeenCalledWith(...LEFT_UNSAVED);
  expect((await open()).field('Cégnév').props.value).toBe('Más');
});

it('a save leaves nothing behind and says only that it is saved, even when the profile could not be read again', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  await first.press('onboarding-save');
  expect((notify as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['A cégprofil mentve']);
  expect((await open()).has('onboarding-brought-back')).toBe(false);
});

it('a failed save stays on the form, and leaving after it keeps what was typed', async () => {
  mockSaveError = { message: 'hiba' };
  const first = await open();
  first.type('Cégnév', 'Más');
  await first.press('onboarding-save');
  first.leave();
  expect(notify).toHaveBeenCalledWith(...LEFT_UNSAVED);
  expect((await open()).field('Cégnév').props.value).toBe('Más');
});

it('another account never sees it, and the first form of a new one keeps nothing', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  first.leave();
  mockProfile = { ...PROFILE, id: 'b2', company_name: 'Másik Bt.' };
  expect((await open()).field('Cégnév').props.value).toBe('Másik Bt.');
  mockProfile = null;
  const blank = await open(false);
  blank.type('Cégnév', 'Új');
  blank.leave();
  expect((await open(false)).field('Cégnév').props.value).toBe('');
});

// Ellenőr, 12-31 (#468): the kept form brought the old revenue back over the one read from a statement in the meantime.
it('a revenue the company got after the form was left stays; only what was typed comes back and is saved', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  first.leave();
  mockProfile = { ...PROFILE, yearly_revenue: 90000000 };
  const again = await open();
  expect(again.field('Cégnév').props.value).toBe('Más');
  expect(again.field('Éves árbevétel (Ft)').props.value).toBe('90000000');
  await again.press('onboarding-save');
  expect(mockUpdates).toEqual([expect.objectContaining({ company_name: 'Más', yearly_revenue: 90000000 })]);
});

it('the same field changed in the company since: the newer stored value stays, and nothing is called unsaved', async () => {
  const first = await open();
  first.type('Éves árbevétel (Ft)', '6000000');
  first.leave();
  mockProfile = { ...PROFILE, yearly_revenue: 90000000 };
  const again = await open();
  expect(again.field('Éves árbevétel (Ft)').props.value).toBe('90000000');
  expect(again.has('onboarding-brought-back')).toBe(false);
});

it('the company refreshed while the form is open: a field nobody touched is not kept as typed', async () => {
  const first = await open();
  first.type('Cégnév', 'Más');
  mockProfile = { ...PROFILE, yearly_revenue: 90000000 };
  first.type('Cégnév', 'Más Kft.');
  first.leave();
  const again = await open();
  expect(again.field('Cégnév').props.value).toBe('Más Kft.');
  expect(again.field('Éves árbevétel (Ft)').props.value).toBe('90000000');
});
