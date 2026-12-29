import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Button, TextInput } from 'react-native-paper';
import { OnboardingScreen, validateProfileForm } from '../OnboardingScreen';
import { PROFILE_EXAMPLES, PROFILE_FIELDS } from '../../lib/profileCompleteness';
import { supabase } from '../../lib/supabase';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { getSession: jest.fn() },
    from: jest.fn(),
    functions: { invoke: jest.fn().mockResolvedValue({ data: null, error: null }) },
  },
}));
jest.mock('../../components/AdBanner', () => ({ AdBanner: () => null }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

// Field-level form errors (review P1-4, Péter 10518): "5 fő" used to give the generic
// "Hiba történt a mentés során." at the top of the form, naming no field.
const navigation = { replace: jest.fn(), navigate: jest.fn() } as any;
const input = (root: renderer.ReactTestInstance, label: string) => root.findAllByType(TextInput).find((n) => n.props.label === label)!;
const texts = (root: renderer.ReactTestInstance) =>
  root.findAll((n) => typeof n.props.children === 'string').map((n) => n.props.children as string);

async function fillAndSave(values: Record<string, string>) {
  let c: renderer.ReactTestRenderer;
  act(() => { c = renderer.create(<OnboardingScreen navigation={navigation} />); });
  for (const [label, value] of Object.entries(values)) {
    await act(async () => { input(c!.root, label).props.onChangeText(value); });
  }
  await act(async () => { await c!.root.findByType(Button).props.onPress(); });
  return c!;
}

describe('OnboardingScreen field errors', () => {
  // Round 2026-12-29 (P5; Stratéga 15025, 2): "például 120 000 000" under the field and "például 50000000" in its error.
  it('the four key fields carry the labels of the one list, and an error names the example its hint named', async () => {
    const empty = await fillAndSave({});
    const labels = empty.root.findAllByType(TextInput).map((n) => n.props.label);
    for (const f of PROFILE_FIELDS) expect(labels.filter((l) => l === f.label)).toEqual([f.label]);
    expect(labels).not.toContain('TEÁOR kód (iparág)');
    expect(labels).not.toContain('A cég céljai');
    const hints = texts(empty.root);
    expect(hints).toContain(`Számmal, például ${PROFILE_EXAMPLES.employee_count}`);
    expect(hints).toContain(`Számmal, például ${PROFILE_EXAMPLES.yearly_revenue}`);
    const wrong = texts((await fillAndSave({ 'Alkalmazottak száma': 'öt', 'Éves árbevétel (Ft)': 'sok' })).root);
    expect(wrong).toContain(`Csak számot írj, például ${PROFILE_EXAMPLES.employee_count}.`);
    expect(wrong).toContain(`Csak számot írj forintban, például ${PROFILE_EXAMPLES.yearly_revenue}.`);
    expect(wrong.join(' ')).not.toMatch(/például 5\.|50000000/);
  });

  const insert = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
    insert.mockReturnValue({ select: () => ({ single: jest.fn().mockResolvedValue({ data: { id: 'bp1' }, error: null }) }) });
    (supabase.from as jest.Mock).mockReturnValue({ insert });
  });

  it('a non-number employee count is reported at its field, marked red, and nothing is saved', async () => {
    const c = await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': 'öt fő' });
    const all = texts(c.root);
    expect(all).toContain('Csak számot írj, például 8.');
    expect(all).toContain('Javítsd a pirossal jelölt mezőt, és mentsd újra.');
    expect(all).not.toContain('Hiba történt a mentés során.');
    expect(input(c.root, 'Alkalmazottak száma').props.error).toBe(true);
    expect(input(c.root, 'Éves árbevétel (Ft)').props.error).toBe(false);
    expect(insert).not.toHaveBeenCalled();
  });

  it('typing into the field clears its error', async () => {
    const c = await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Éves árbevétel (Ft)': '50 millió' });
    expect(texts(c.root)).toContain('Csak számot írj forintban, például 120\u00a0000\u00a0000.');
    await act(async () => { input(c.root, 'Éves árbevétel (Ft)').props.onChangeText('50000000'); });
    expect(texts(c.root)).not.toContain('Csak számot írj forintban, például 120\u00a0000\u00a0000.');
    expect(input(c.root, 'Éves árbevétel (Ft)').props.error).toBe(false);
  });

  it('spaces in the numbers are accepted and saved as a number', async () => {
    await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': '12', 'Éves árbevétel (Ft)': '50 000 000' });
    expect(insert).toHaveBeenCalledWith([expect.objectContaining({ employee_count: 12, yearly_revenue: 50000000 })]);
  });

  // Card be9a29ea: the way a company's leader writes a number was refused, and the form said how to write it only after that.
  it('a number with its unit, or with dots between its thousands, is saved as that number', async () => {
    await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': '8 fő', 'Éves árbevétel (Ft)': '120.000.000' });
    expect(insert).toHaveBeenLastCalledWith([expect.objectContaining({ employee_count: 8, yearly_revenue: 120000000 })]);
    await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': ' ', 'Éves árbevétel (Ft)': '120000000 Ft' });
    expect(insert).toHaveBeenLastCalledWith([expect.objectContaining({ employee_count: null, yearly_revenue: 120000000 })]);
  });

  it.each([['120 M'], ['120 millió'], ['1.5'], ['8 fő']])('a revenue of %p is not guessed: the field is red, nothing is saved', async (typed) => {
    const c = await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Éves árbevétel (Ft)': typed });
    expect(texts(c.root)).toContain('Csak számot írj forintban, például 120\u00a0000\u00a0000.');
    expect(insert).not.toHaveBeenCalled();
  });

  it('each number field says beforehand how to write it; its error takes the place of that line', async () => {
    const c = await fillAndSave({ 'Alkalmazottak száma': '1.5' });
    expect(texts(c.root)).toContain('Számmal, például 120\u00a0000\u00a0000');
    expect(texts(c.root)).toContain('Csak számot írj, például 8.');
    expect(texts(c.root)).not.toContain('Számmal, például 8');
    await act(async () => { input(c.root, 'Alkalmazottak száma').props.onChangeText('1'); });
    expect(texts(c.root)).toContain('Számmal, például 8');
  });

  // Card 7a7cfa69: 99999999999999999999 passed the form, and the database refused the save with the general error.
  it('a number too large is reported at its field with its limit, and nothing is saved', async () => {
    const c = await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': '99999999999999999999', 'Éves árbevétel (Ft)': '99 999 999 999 999 999 999' });
    const all = texts(c.root);
    expect(all).toContain('Legfeljebb 1 000 000 főt írhatsz.');
    expect(all).toContain('Legfeljebb 15 számjegyű összeget írhatsz.');
    expect(all).not.toContain('Hiba történt a mentés során.');
    expect(input(c.root, 'Alkalmazottak száma').props.error).toBe(true);
    expect(input(c.root, 'Éves árbevétel (Ft)').props.error).toBe(true);
    expect(insert).not.toHaveBeenCalled();
  });

  it('the largest numbers are saved as they are', async () => {
    await fillAndSave({ 'Cégnév *': 'Teszt Kft.', 'Alkalmazottak száma': '1 000 000', 'Éves árbevétel (Ft)': '999 999 999 999 999' });
    expect(insert).toHaveBeenCalledWith([expect.objectContaining({ employee_count: 1000000, yearly_revenue: 999999999999999 })]);
  });
});

describe('validateProfileForm', () => {
  it('returns one message per wrong field', () => {
    expect(validateProfileForm('', '', '')).toEqual({ company_name: 'A cégnév megadása kötelező!' });
    expect(validateProfileForm('  ', '5', '')).toEqual({ company_name: 'A cégnév megadása kötelező!' });
    expect(validateProfileForm('X', '5,5', 'sok')).toEqual({
      employee_count: 'Csak számot írj, például 8.',
      yearly_revenue: 'Csak számot írj forintban, például 120\u00a0000\u00a0000.',
    });
    expect(validateProfileForm('X', '5', '50000000')).toEqual({});
    expect(validateProfileForm('X', '1000001', '1000000000000000')).toEqual({
      employee_count: 'Legfeljebb 1 000 000 főt írhatsz.',
      yearly_revenue: 'Legfeljebb 15 számjegyű összeget írhatsz.',
    });
    expect(validateProfileForm('X', '1000000', '999999999999999')).toEqual({});
  });
});
