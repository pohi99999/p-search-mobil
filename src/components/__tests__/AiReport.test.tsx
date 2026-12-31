// Marveen 13740: AI-written content can be reported without leaving the app (Google Play's rule for AI apps). The user
// picks a reason, may add a note, sees what is sent before sending it, and gets an answer either way.
import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { PaperProvider, Text } from 'react-native-paper';
import { AiReport, REPORT_LABEL } from '../AiReport';
import type { AiReportSubject } from '../../services/aiReports';
import { supabase } from '../../lib/supabase';

const mockInsert = jest.fn();
jest.mock('../../lib/supabase', () => ({
  supabase: { auth: { getSession: jest.fn() }, from: jest.fn(() => ({ insert: mockInsert })) },
}));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

const COPILOT: AiReportSubject = { surface: 'copilot', text: 'A határidő tegnap volt.', matchId: 'm-1' };
const mounted: renderer.ReactTestRenderer[] = [];

async function open(subject: AiReportSubject) {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<PaperProvider><AiReport subject={subject} /></PaperProvider>); });
  mounted.push(tree);
  const all = (id: string) => tree.root.findAll((n) => n.props.testID === id);
  const pressable = (id: string) => all(id).find((n) => typeof n.props.onPress === 'function')!;
  const press = (id: string) => act(async () => { await pressable(id).props.onPress(); });
  const type = (text: string) => act(async () => { all('ai-report-note').find((n) => n.props.onChangeText)!.props.onChangeText(text); });
  const texts = () => tree.root.findAllByType(Text).map((t) => [t.props.children].flat(3).filter((c: unknown) => typeof c === 'string').join('')).join('\n');
  await press(`ai-report-${subject.surface}`);
  return { all, pressable, press, type, texts };
}

beforeEach(() => {
  jest.clearAllMocks();
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } } });
  mockInsert.mockResolvedValue({ error: null });
});
afterEach(() => { act(() => { mounted.splice(0).forEach((t) => t.unmount()); }); });

it('shows the reported answer before sending, sends it with the reason and the note, and says thank you in the app', async () => {
  const openURL = jest.spyOn(Linking, 'openURL');
  const ui = await open(COPILOT);
  expect(ui.texts()).toContain('Hibás vagy kifogásolható válasz');
  expect(ui.texts()).toContain('A határidő tegnap volt.');
  expect(ui.texts()).toContain('A beszélgetés többi részét nem küldjük el.');

  await ui.press('ai-report-reason-wrong');
  await ui.type('  Holnap van.  ');
  await ui.press('ai-report-send');

  expect(supabase.from).toHaveBeenCalledWith('ai_reports');
  expect(mockInsert).toHaveBeenCalledTimes(1);
  expect(mockInsert).toHaveBeenCalledWith({
    user_id: 'user-1', surface: 'copilot', reason: 'wrong', note: 'Holnap van.', reported_text: 'A határidő tegnap volt.',
    match_id: 'm-1', plan_id: null, app_version: null, platform: 'ios',
  });
  expect(ui.texts()).toContain('Köszönjük, megkaptuk a jelentésedet.');
  expect(openURL).not.toHaveBeenCalled();

  await ui.press('ai-report-done');
  expect(ui.all('ai-report-dialog')).toHaveLength(0);
});

it.each<[AiReportSubject, string, string | null]>([
  [{ surface: 'action_plan', planId: 'p-1', matchId: 'm-1' }, 'az akcióterv azonosítóját küldjük el, az akcióterv szövegét nem.', 'p-1'],
  [{ surface: 'document', planId: 'p-1', matchId: 'm-1' }, 'az akcióterv azonosítóját küldjük el, a dokumentum szövegét nem.', 'p-1'],
  [{ surface: 'recommendation', matchId: 'm-1' }, 'a találat azonosítóját küldjük el, az indoklás szövegét nem.', null],
])('%j: only the ids are sent, and the dialog says so', async (subject, sentence, planId) => {
  const ui = await open(subject);
  expect(ui.texts()).toContain(sentence);
  expect(ui.texts()).toContain('Személyes adatot ne írj ide.');
  expect(ui.all('ai-report-text')).toHaveLength(0);
  await ui.press('ai-report-reason-other');
  await ui.press('ai-report-send');
  expect(mockInsert.mock.calls[0][0]).toMatchObject({ surface: subject.surface, reason: 'other', note: null, reported_text: null, plan_id: planId, match_id: 'm-1' });
});

it('cannot be sent without a reason', async () => {
  const ui = await open(COPILOT);
  expect(ui.pressable('ai-report-send').props.disabled).toBe(true);
  await ui.press('ai-report-send');
  expect(mockInsert).not.toHaveBeenCalled();
});

it('the table is not there yet, or the network throws: a failure is said, what was typed stays, and it can be sent again', async () => {
  mockInsert.mockRejectedValueOnce(new TypeError('Network request failed'));
  mockInsert.mockResolvedValueOnce({ error: { message: 'relation "ai_reports" does not exist' } });
  const ui = await open(COPILOT);
  await ui.press('ai-report-reason-harmful');
  await ui.type('Megjegyzés');
  await ui.press('ai-report-send');
  expect(ui.texts()).toContain('Nem sikerült elküldeni. Kérlek, próbáld újra.');
  expect(ui.texts()).not.toContain('ai_reports');
  expect(ui.texts()).not.toContain('Köszönjük');
  await ui.press('ai-report-send');
  expect(ui.texts()).toContain('Nem sikerült elküldeni. Kérlek, próbáld újra.');

  await ui.press('ai-report-send');
  expect(mockInsert).toHaveBeenCalledTimes(3);
  expect(mockInsert.mock.calls[2][0]).toMatchObject({ reason: 'harmful', note: 'Megjegyzés' });
  expect(ui.texts()).toContain('Köszönjük, megkaptuk a jelentésedet.');
});

it('without a session it fails out loud instead of thanking for nothing', async () => {
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null } });
  const ui = await open(COPILOT);
  await ui.press('ai-report-reason-wrong');
  await ui.press('ai-report-send');
  expect(mockInsert).not.toHaveBeenCalled();
  expect(ui.texts()).toContain('Nem sikerült elküldeni.');
});

it('a second press while it is being sent does not send it twice', async () => {
  let finish!: (v: { error: null }) => void;
  mockInsert.mockReturnValue(new Promise((r) => { finish = r; }));
  const ui = await open(COPILOT);
  await ui.press('ai-report-reason-wrong');
  const send = ui.pressable('ai-report-send').props.onPress;
  await act(async () => { void send(); });
  expect(ui.pressable('ai-report-send').props.disabled).toBe(true);
  await act(async () => { void ui.pressable('ai-report-send').props.onPress(); });
  await act(async () => { finish({ error: null }); });
  expect(mockInsert).toHaveBeenCalledTimes(1);
});

it('a very long answer is cut to what the database takes, never in the middle of a character', async () => {
  const ui = await open({ ...COPILOT, text: 'a'.repeat(3999) + '😀😀' } as AiReportSubject);
  await ui.press('ai-report-reason-wrong');
  await ui.press('ai-report-send');
  expect(mockInsert.mock.calls[0][0].reported_text).toBe('a'.repeat(3999) + '😀');
  expect(ui.all('ai-report-dialog').length).toBeGreaterThan(0);
});

it('cancelling sends nothing, and the next report starts empty', async () => {
  const ui = await open(COPILOT);
  await ui.press('ai-report-reason-wrong');
  await ui.type('x');
  await ui.press('ai-report-cancel');
  expect(ui.all('ai-report-dialog')).toHaveLength(0);
  await ui.press('ai-report-copilot');
  expect(ui.pressable('ai-report-send').props.disabled).toBe(true);
  expect(ui.all('ai-report-note').find((n) => n.props.onChangeText)!.props.value).toBe('');
  expect(mockInsert).not.toHaveBeenCalled();
});

// Round 12-29 (F): "Indoklás jelentése" also reads as "what the reasoning means".
it.each([
  [COPILOT, 'Hibát jelzek a válaszban', REPORT_LABEL],
  [{ surface: 'action_plan', planId: 'p-1', matchId: null } as AiReportSubject, 'Hiba a tervben: jelzés küldése', 'Hiba a tervben'],
  [{ surface: 'document', planId: 'p-1', matchId: null } as AiReportSubject, 'Hiba a dokumentumban: jelzés küldése', 'Hiba a dokumentumban'],
  [{ surface: 'recommendation', matchId: 'm-1' } as AiReportSubject, 'Hibát jelzek az indoklásban', REPORT_LABEL],
])('the button names what stands beside another one, and a screen reader hears where (%#)', async (subject, name, shown) => {
  const ui = await open(subject);
  expect(ui.texts()).toContain(shown);
  expect(ui.pressable(`ai-report-${subject.surface}`).props.accessibilityLabel).toBe(name);
});
