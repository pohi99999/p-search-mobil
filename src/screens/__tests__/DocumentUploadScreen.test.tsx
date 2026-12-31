import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Banner, Button } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { bareBase64, DocumentUploadScreen, DOCUMENT_TOO_LARGE_MESSAGE, MAX_DOCUMENT_BYTES } from '../DocumentUploadScreen';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../context/ProfileContext';
import { LOAD_RETRY_LABEL } from '../../lib/loadRetry';
import { logger } from '../../utils/logger';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../types/navigation';
import { metasOutsideWhitelist, trackCalls } from '../../test-utils/events';

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({
    base64: jest.fn().mockResolvedValue('native-base64'),
  })),
}));

jest.mock('../../context/ProfileContext', () => ({
  useProfile: jest.fn(),
}));

jest.mock('../../lib/supabase', () => ({
  supabase: {
    functions: {
      invoke: jest.fn(),
    },
    from: jest.fn(),
  },
}));

jest.mock('../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('react-native-paper', () => {
  const React = require('react');
  const Actual = jest.requireActual('react-native-paper');
  return {
    ...Actual,
    Banner: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? React.createElement(Actual.Text, null, children) : null,
    Snackbar: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
      visible ? React.createElement(Actual.Text, null, children) : null,
  };
});

const createNavigationMock = () =>
  ({
    canGoBack: jest.fn().mockReturnValue(true),
    goBack: jest.fn(),
    navigate: jest.fn(),
    popTo: jest.fn(),
  }) as unknown as NativeStackNavigationProp<RootStackParamList, 'DocumentUpload'>;

const renderDocumentUploadScreen = () =>
  renderer.create(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 0, height: 0 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <DocumentUploadScreen
        navigation={createNavigationMock()}
        route={{ key: 'document-upload', name: 'DocumentUpload' }}
      />
    </SafeAreaProvider>
  );

describe('DocumentUploadScreen', () => {
  const refreshProfile = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    jest.clearAllMocks();
    (useProfile as jest.Mock).mockReturnValue({
      profile: { id: 'business-profile-1', company_name: 'Teszt Kft.' },
      loading: false,
      refreshProfile,
    });
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file://merleg.pdf',
          name: 'merleg.pdf',
          mimeType: 'application/pdf',
          base64: 'pdf-base64',
        },
      ],
    });
  });

  // Stratéga 12-28, item 9: the "Iratok" tab opened a page called "Dokumentum feltöltése".
  it('the screen is one level-1 heading that opens with its tab\'s word: "Iratok a cégedről"', async () => {
    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderDocumentUploadScreen();
    });
    const h = component!.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading' && n.props['aria-level'] === 1);
    expect(h.map((n) => n.props.children)).toEqual(['Iratok a cégedről']);
  });

  it('shows snackbar and prevents upload when profile is missing', async () => {
    (useProfile as jest.Mock).mockReturnValue({
      profile: null,
      loading: false,
      refreshProfile,
    });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderDocumentUploadScreen();
    });

    const uploadButton = component!.root.findAllByType(Button).find(
      (button) => button.props.children === 'Dokumentum kiválasztása'
    );

    await act(async () => {
      await uploadButton!.props.onPress();
    });

    expect(DocumentPicker.getDocumentAsync).not.toHaveBeenCalled();
    const tree = JSON.stringify(component!.toJSON());
    expect(tree).toContain('A dokumentum feltöltéséhez először töltsd ki a cégprofilt.');
  });

  // The read-error list of 2026-12-30, item 4: a user with a company was told "A feltöltéshez először cégprofil szükséges.".
  describe('without a company in hand', () => {
    const NEEDS_COMPANY = 'A feltöltéshez először cégprofil szükséges.';
    const PICK = 'Dokumentum kiválasztása';
    const open = async (state: object) => {
      (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false, failed: false, refreshProfile, ...state });
      let component: renderer.ReactTestRenderer;
      await act(async () => { component = renderDocumentUploadScreen(); });
      const buttons = component!.root.findAllByType(Button);
      return { text: JSON.stringify(component!.toJSON()), labels: buttons.map((b) => b.props.children), buttons };
    };

    it('its read failed: the read is offered again, and nothing says that there is none', async () => {
      const { text, labels, buttons } = await open({ failed: true });
      expect(labels).toEqual([LOAD_RETRY_LABEL]);
      expect(text).not.toContain(NEEDS_COMPANY);
      expect(buttons[0].props.disabled).toBeFalsy();
      expect(StyleSheet.flatten(buttons[0].props.contentStyle).minHeight).toBe(44);
      await act(async () => { buttons[0].props.onPress(); });
      expect(refreshProfile).toHaveBeenCalledTimes(1);
      expect(DocumentPicker.getDocumentAsync).not.toHaveBeenCalled();
    });

    it('the account has none: the sentence and the button that cannot be pressed, as before', async () => {
      const { text, labels, buttons } = await open({});
      expect(labels).toEqual([PICK]);
      expect(text).toContain(NEEDS_COMPANY);
      expect(buttons[0].props.disabled).toBe(true);
    });

    it('a refresh that failed with the company in hand changes nothing', async () => {
      const { labels, buttons } = await open({ profile: { id: 'business-profile-1', company_name: 'Teszt Kft.' }, failed: true });
      expect(labels).toEqual([PICK]);
      expect(buttons[0].props.disabled).toBe(false);
    });
  });

  it('shows generic feedback and logs details when upload fails', async () => {
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({
      data: null,
      error: new Error('Edge function failed'),
    });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderDocumentUploadScreen();
    });

    const uploadButton = component!.root.findAllByType(Button).find(
      (button) => button.props.children === 'Dokumentum kiválasztása'
    );

    await act(async () => {
      await uploadButton!.props.onPress();
    });

    const tree = JSON.stringify(component!.toJSON());
    expect(tree).toContain('Nem sikerült feldolgozni a dokumentumot');
    expect(logger.error).toHaveBeenCalledWith(
      'DocumentUploadScreen feltöltési hiba:',
      'Edge function failed'
    );
    // Card [G2]
    expect(trackCalls('document_uploaded')).toEqual([['document_uploaded', { ok: false }]]);
  });

  // P-Search kör 2, P1-5: the 4th upload of the day shows the server's daily-cap text, not the generic failure.
  it('shows the daily-cap message of a 429 answer', async () => {
    const limitError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: { status: 429, json: () => Promise.resolve({ success: false, error: 'Mára elérted a dokumentumfeltöltések keretét (napi 3). Holnap újra feltölthetsz.', code: 'ocr_daily_limit' }) },
    });
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: limitError });
    let component: renderer.ReactTestRenderer;
    await act(async () => { component = renderDocumentUploadScreen(); });
    const uploadButton = component!.root.findAllByType(Button).find((button) => button.props.children === 'Dokumentum kiválasztása');
    await act(async () => { await uploadButton!.props.onPress(); });
    const tree = JSON.stringify(component!.toJSON());
    expect(tree).toContain('Mára elérted a dokumentumfeltöltések keretét (napi 3)');
    expect(tree).not.toContain('Nem sikerült feldolgozni a dokumentumot');
    expect(trackCalls('document_uploaded')).toEqual([['document_uploaded', { ok: false }]]);
  });

  it('a non-429 failure still shows the generic text', async () => {
    const other = Object.assign(new Error('boom'), { context: { status: 500, json: () => Promise.resolve({ error: 'belső' }) } });
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: other });
    let component: renderer.ReactTestRenderer;
    await act(async () => { component = renderDocumentUploadScreen(); });
    const uploadButton = component!.root.findAllByType(Button).find((button) => button.props.children === 'Dokumentum kiválasztása');
    await act(async () => { await uploadButton!.props.onPress(); });
    expect(JSON.stringify(component!.toJSON())).toContain('Nem sikerült feldolgozni a dokumentumot');
  });

  it('shows snackbar for unsupported mime types', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file://document.txt',
          name: 'document.txt',
          mimeType: 'text/plain',
          base64: 'base-64',
        },
      ],
    });

    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderDocumentUploadScreen();
    });

    const uploadButton = component!.root
      .findAllByType(Button)
      .find((button) => button.props.children === 'Dokumentum kiválasztása');

    await act(async () => {
      await uploadButton!.props.onPress();
    });

    const tree = JSON.stringify(component!.toJSON());
    expect(tree).toContain(
      'Nem támogatott fájltípus. PDF, JPEG, PNG vagy WebP dokumentumot tölts fel.'
    );
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  const pickAndUpload = async (size: number | undefined) => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file://nagy.pdf', name: 'nagy.pdf', mimeType: 'application/pdf', base64: 'pdf-base64', size }],
    });
    (supabase.functions.invoke as jest.Mock).mockResolvedValueOnce({ data: null, error: new Error('nem várt hívás') });
    let component: renderer.ReactTestRenderer;
    await act(async () => {
      component = renderDocumentUploadScreen();
    });
    const uploadButton = component!.root
      .findAllByType(Button)
      .find((button) => button.props.children === 'Dokumentum kiválasztása');
    await act(async () => {
      await uploadButton!.props.onPress();
    });
    return JSON.stringify(component!.toJSON());
  };

  it('refuses a document over the 10 MB cap with a specific message, without calling the function', async () => {
    const tree = await pickAndUpload(MAX_DOCUMENT_BYTES + 1);
    expect(tree).toContain(DOCUMENT_TOO_LARGE_MESSAGE);
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('still uploads a document at the cap or with an unknown size', async () => {
    for (const size of [MAX_DOCUMENT_BYTES, undefined]) {
      jest.clearAllMocks();
      const tree = await pickAndUpload(size);
      expect(tree).not.toContain(DOCUMENT_TOO_LARGE_MESSAGE);
      expect(supabase.functions.invoke).toHaveBeenCalledTimes(1);
    }
  });

  // Round 12-10, B0: on 2026-12-10 the first real upload failed on the web, and its message was gone in 3 seconds.
  const upload = async (over: { base64?: string; answer?: unknown } = {}) => {
    if ('base64' in over) {
      (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file://merleg.pdf', name: 'merleg.pdf', mimeType: 'application/pdf', base64: over.base64 }],
      });
    }
    (supabase.functions.invoke as jest.Mock).mockResolvedValue(over.answer ?? { data: null, error: new Error('boom') });
    let component!: renderer.ReactTestRenderer;
    await act(async () => { component = renderDocumentUploadScreen(); });
    const press = async () => {
      const button = component.root.findAllByType(Button).find((b) => ['Dokumentum kiválasztása', 'Frissítem új beszámolóval'].includes(b.props.children as string));
      await act(async () => { await button!.props.onPress(); });
    };
    await press();
    return { component, press, text: () => JSON.stringify(component.toJSON()) };
  };
  const refused = (status: number, body: unknown) => ({
    data: null,
    error: Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: { status, json: () => Promise.resolve(body) } }),
  });
  const sentBase64 = () => (supabase.functions.invoke as jest.Mock).mock.calls[0][1].body.file_base64;

  it('sends bare base64: from the browser data URL, from a plain value and from the phone file', async () => {
    await upload({ base64: 'data:application/pdf;base64,JVBERi0xLjc=' });
    expect(sentBase64()).toBe('JVBERi0xLjc=');
    (supabase.functions.invoke as jest.Mock).mockClear();
    await upload({ base64: 'JVBERi0xLjc=' });
    expect(sentBase64()).toBe('JVBERi0xLjc=');
    (supabase.functions.invoke as jest.Mock).mockClear();
    await upload({ base64: undefined });
    expect(sentBase64()).toBe('native-base64');
    expect(bareBase64('data:image/png;name=a.png;base64,iVBO')).toBe('iVBO');
  });

  it('keeps the error on the screen until it is closed', async () => {
    jest.useFakeTimers();
    try {
      const { component, text } = await upload();
      await act(async () => { jest.advanceTimersByTime(60_000); });
      expect(text()).toContain('Nem sikerült feldolgozni a dokumentumot');
      const actions = component.root.findByType(Banner).props.actions as { label: string; onPress: () => void }[];
      expect(actions.map((a) => a.label)).toEqual(['Bezárom', 'Újra próbálom']);
      await act(async () => { actions[0].onPress(); });
      expect(text()).not.toContain('Nem sikerült feldolgozni a dokumentumot');
    } finally {
      jest.useRealTimers();
    }
  });

  it('a retry that succeeds clears the error', async () => {
    const { component, text } = await upload();
    (supabase.functions.invoke as jest.Mock).mockResolvedValue({
      data: { success: true, document_id: 'd', message: '', extracted_data: { net_revenue: 1000, ebitda: null, equity: null, employee_count: null, document_year: 2025, extraction_confidence: 'high', notes: null } },
      error: null,
    });
    const retry = (component.root.findByType(Banner).props.actions as { label: string; onPress: () => Promise<void> }[])[1];
    await act(async () => { await retry.onPress(); });
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('Nem sikerült feldolgozni a dokumentumot');
    expect(text()).toContain('Ezeket olvastuk ki. Jó így?');
  });

  it('backing out of the file picker keeps the error', async () => {
    const { press, text } = await upload();
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: null });
    await press();
    expect(text()).toContain('Nem sikerült feldolgozni a dokumentumot');
  });

  it("shows the function's own reason when it has a code, and never a text without one", async () => {
    const known = await upload({ answer: refused(422, { success: false, code: 'pdf_password', error: 'Ez a PDF jelszóval védett.' }) });
    expect(known.text()).toContain('Ez a PDF jelszóval védett.');
    const raw = await upload({ answer: refused(500, { error: '[GoogleGenerativeAI Error]: Base64 decoding failed for data' }) });
    expect(raw.text()).toContain('Nem sikerült feldolgozni a dokumentumot');
    expect(raw.text()).not.toContain('GoogleGenerativeAI');
    const bare = await upload({ answer: refused(429, null) });
    expect(bare.text()).toContain('Mára elérted a dokumentumfeltöltések keretét.');
  });

  // Ellenőr 11294 (S11-S20): right on the screen, but no test held them.
  describe('every refusal stays in the banner, where a screen reader hears it', () => {
    const banner = (c: renderer.ReactTestRenderer) => c.root.findAll((n) => n.props.testID === 'document-upload-error')[0];
    const inBanner = (c: renderer.ReactTestRenderer) => JSON.stringify(banner(c)?.findByType(Banner).props.children ?? null);
    const pick = (asset: object) =>
      (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file://a', base64: 'x', ...asset }] });

    it('announced as an alert, with buttons of 44 px', async () => {
      const { component } = await upload();
      // Only the two values: a failed assertion on the whole props would print the native tree and crash jest.
      const { accessibilityRole, accessibilityLiveRegion } = banner(component).props;
      expect([accessibilityRole, accessibilityLiveRegion]).toEqual(['alert', 'assertive']);
      const actions = component.root.findByType(Banner).props.actions as { contentStyle: object }[];
      expect(actions.map((a) => StyleSheet.flatten(a.contentStyle))).toEqual([{ minHeight: 44 }, { minHeight: 44 }]);
    });

    it('a 200 answer that says it failed', async () => {
      const { component } = await upload({ answer: { data: { success: false, error: 'belső szöveg' }, error: null } });
      expect(inBanner(component)).toContain('Nem sikerült feldolgozni a dokumentumot');
      expect(inBanner(component)).not.toContain('belső szöveg');
    });

    it.each([
      ['an unsupported type', { name: 'a.txt', mimeType: 'text/plain' }, 'Nem támogatott fájltípus.'],
      ['a file over the cap', { name: 'a.pdf', mimeType: 'application/pdf', size: MAX_DOCUMENT_BYTES + 1 }, DOCUMENT_TOO_LARGE_MESSAGE],
    ])('%s', async (_name, asset, expected) => {
      pick(asset);
      const { component } = await upload();
      expect(inBanner(component)).toContain(expected);
    });

    it('a missing company profile', async () => {
      (useProfile as jest.Mock).mockReturnValue({ profile: null, loading: false });
      const { component } = await upload();
      expect(inBanner(component)).toContain('először töltsd ki a cégprofilt');
    });

    it('a 429 whose body is not JSON still names the daily cap', async () => {
      const error = Object.assign(new Error('x'), { context: { status: 429, json: () => Promise.reject(new SyntaxError('Unexpected token')) } });
      const { component } = await upload({ answer: { data: null, error } });
      expect(inBanner(component)).toContain('Mára elérted a dokumentumfeltöltések keretét.');
    });
  });

  // Round 12-10, B1: the figures are shown first, and only the user's Save writes the profile.
  describe('review before saving', () => {
    const extracted = {
      net_revenue: 7341000, ebitda: 905000, equity: null, employee_count: 5, document_year: 2025, extraction_confidence: 'high',
      notes: null, document_type: 'balance_sheet', unit_factor: 1000, employee_count_printed: 4.5,
    };
    const answer = (over: object = {}) => ({
      data: { success: true, saved: false, document_id: 'd1', message: '', extracted_data: extracted, document_company: 'MINTA KFT.', warnings: ['unit_converted'], ...over },
      error: null,
    });
    const profile = { id: 'business-profile-1', company_name: 'Teszt Kft.', yearly_revenue: 180000000, employee_count: 4, goals: 'gép' };
    let update: jest.Mock;
    let eq: jest.Mock;
    let written: { data: unknown; error: unknown };
    let setProfile: jest.Mock;

    beforeEach(() => {
      const stored = { ...profile, yearly_revenue: 7500001, ebitda: 905000, raw_ocr_json: { document_year: 2025 } };
      written = { data: [stored], error: null };
      // Like PostgREST: without a list the whole row comes back, with one only its columns.
      const asked = (columns?: string) => Array.isArray(written.data) && columns && columns !== '*'
        ? { ...written, data: written.data.map((row: object) => Object.fromEntries(Object.entries(row).filter(([k]) => columns.split(',').includes(k)))) }
        : written;
      eq = jest.fn(() => ({ select: (columns?: string) => Promise.resolve(asked(columns)) }));
      update = jest.fn(() => ({ eq }));
      (supabase.from as jest.Mock).mockReturnValue({ update });
      // Like the real context: what the save puts in is what the screen reads next.
      setProfile = jest.fn((p) => (useProfile as jest.Mock).mockReturnValue({ profile: p, loading: false, setProfile }));
      (useProfile as jest.Mock).mockReturnValue({ profile, loading: false, setProfile });
    });

    const byId = (c: renderer.ReactTestRenderer, testID: string) => c.root.findAll((n) => n.props.testID === testID)[0];
    const type = (c: renderer.ReactTestRenderer, field: string, text: string) =>
      act(async () => { byId(c, `statement-field-${field}`).props.onChangeText(text); });
    const tap = (c: renderer.ReactTestRenderer, testID: string) => act(async () => { await byId(c, testID).props.onPress(); });

    it('asks the function only to read, and writes nothing until Save', async () => {
      const { component, text } = await upload({ answer: answer() });
      expect(supabase.functions.invoke).toHaveBeenCalledWith('process-master-document', {
        body: { business_profile_id: 'business-profile-1', file_base64: 'pdf-base64', mime_type: 'application/pdf', file_name: 'merleg.pdf', review: true },
      });
      expect(byId(component, 'statement-field-revenue').props.value).toBe((7341000).toLocaleString('hu-HU'));
      expect(text()).toContain('MINTA KFT.');
      expect(text()).toContain('ezer forintban');
      expect(text()).toContain(`Most a profilodban: ${(180000000).toLocaleString('hu-HU')} Ft`);
      expect(text()).toContain('Ebben az iratban nem találtuk.');
      expect(text()).not.toContain('Frissítem új beszámolóval');
      expect(text()).not.toContain('Amit a cégedről tudunk');
      expect(supabase.from).not.toHaveBeenCalled();
      expect(setProfile).not.toHaveBeenCalled();
      expect(trackCalls('document_uploaded')).toEqual([['document_uploaded', { ok: true }]]);
    });

    it('the revenue of a profile that only a statement filled is shown as the current one', async () => {
      (useProfile as jest.Mock).mockReturnValue({ profile: { ...profile, yearly_revenue: null, net_revenue: 7777000 }, loading: false, setProfile });
      const { text } = await upload({ answer: answer() });
      expect(text()).toContain(`Most a profilodban: ${(7777000).toLocaleString('hu-HU')} Ft`);
    });

    it('Save writes the corrected figures to the own profile, and the screen shows the stored row', async () => {
      const { component, text } = await upload({ answer: answer() });
      await type(component, 'revenue', '7 500 000');
      await tap(component, 'statement-save');
      expect(supabase.from).toHaveBeenCalledWith('business_profiles');
      expect(eq).toHaveBeenCalledWith('id', 'business-profile-1');
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][0]).toEqual({
        yearly_revenue: 7500000, net_revenue: null, ebitda: 905000, employee_count: 5,
        raw_ocr_json: { ...extracted, net_revenue: 7500000 },
      });
      expect(setProfile).toHaveBeenCalledTimes(1);
      expect(text()).not.toContain('Ezeket olvastuk ki');
      expect(text()).toContain('Amit a cégedről tudunk');
      // Round 2026-12-29 (P5): the page's one abbreviation in plain words, by the figure.
      expect(text()).toContain('EBITDA: üzemi eredmény + értékcsökkenés.');
      expect(text()).toContain((7500001).toLocaleString('hu-HU'));
      expect(text()).toContain('Keresés az új adatokkal');
      expect(text()).not.toContain('merleg.pdf');
      expect(trackCalls('profile_updated')).toEqual([['profile_updated', expect.objectContaining({ has_revenue: true, has_goals: true })]]);
      expect(metasOutsideWhitelist()).toEqual([]);
    });

    it('the operating result read from the statement can be corrected, once the profile has the column', async () => {
      const withResult = answer({ extracted_data: { ...extracted, operating_result: 400000 } });
      const before = await upload({ answer: withResult });
      expect(byId(before.component, 'statement-field-operating')).toBeUndefined();
      await tap(before.component, 'statement-save');
      expect(update.mock.calls[0][0]).not.toHaveProperty('operating_result');

      (useProfile as jest.Mock).mockReturnValue({ profile: { ...profile, operating_result: null }, loading: false, setProfile });
      const after = await upload({ answer: withResult });
      expect(byId(after.component, 'statement-field-operating').props.value).toBe((400000).toLocaleString('hu-HU'));
      await type(after.component, 'operating', '-50 000');
      await tap(after.component, 'statement-save');
      expect(update.mock.calls[1][0]).toMatchObject({ operating_result: -50000, ebitda: 905000 });

      (useProfile as jest.Mock).mockReturnValue({ profile: { ...profile, operating_result: 310000 }, loading: false, setProfile });
      expect((await upload({ answer: withResult })).text()).toContain(`Most a profilodban: ${(310000).toLocaleString('hu-HU')} Ft`);
    });

    it('a computed EBITDA says what it was made of, until the user writes their own', async () => {
      const COMPUTED = 'Üzemi eredmény + értékcsökkenés, számolt érték.';
      const { component, text } = await upload({ answer: answer({ extracted_data: { ...extracted, ebitda_computed: true } }) });
      expect(text()).toContain(COMPUTED);
      await type(component, 'ebitda', '900 000');
      expect(text()).not.toContain(COMPUTED);
      const printed = await upload({ answer: answer({ extracted_data: { ...extracted, ebitda_computed: false } }) });
      expect(printed.text()).not.toContain(COMPUTED);
      // Round 2026-12-29 (P5): what the EBITDA is stands under its field either way; only "számolt érték" is the computed one's.
      const hint = (c: renderer.ReactTestRenderer) => byId(c, 'statement-hint-ebitda').props.children as string;
      expect(hint(printed.component)).toMatch(/^Üzemi eredmény \+ értékcsökkenés\./);
      expect(hint(component)).toMatch(/^Üzemi eredmény \+ értékcsökkenés\./);
      expect(hint((await upload({ answer: answer({ extracted_data: { ...extracted, ebitda_computed: true } }) })).component)).toMatch(/^Üzemi eredmény \+ értékcsökkenés, számolt érték\./);
    });

    it("a ledger after the annual report: the warning, and the report's own figure next to the new one", async () => {
      (useProfile as jest.Mock).mockReturnValue({
        profile: { ...profile, equity: 6100000, raw_ocr_json: { document_year: 2025, document_type: 'balance_sheet' } }, loading: false, setProfile,
      });
      const { component, text } = await upload({
        answer: answer({ extracted_data: { ...extracted, equity: 5700000, document_type: 'general_ledger' }, warnings: ['ledger_over_statement'] }),
      });
      expect(text()).toContain('A beszámoló a pontosabb.');
      expect(byId(component, 'statement-field-equity').props.value).toBe((5700000).toLocaleString('hu-HU'));
      expect(text()).toContain(`Most a profilodban: ${(6100000).toLocaleString('hu-HU')} Ft`);
      expect(update).not.toHaveBeenCalled();
    });

    it('a wrong number stops the save and is named at its field', async () => {
      const { component, text } = await upload({ answer: answer() });
      await type(component, 'employees', '4,5');
      await tap(component, 'statement-save');
      expect(update).not.toHaveBeenCalled();
      expect(text()).toContain('Csak egész számot írj, például 8.');
      await type(component, 'employees', '5');
      expect(text()).not.toContain('Csak egész számot írj, például 8.');
    });

    it.each([
      ['an error', { data: null, error: new Error('permission denied') }],
      ['no updated row', { data: [], error: null }],
    ])('a save that ends with %s keeps the corrections and says so', async (_name, result) => {
      written = result;
      const { component, text } = await upload({ answer: answer() });
      await type(component, 'revenue', '7 500 000');
      await tap(component, 'statement-save');
      expect(text()).toContain('A mentés nem sikerült, a cégprofilod nem változott.');
      expect(text()).not.toContain('permission denied');
      expect(byId(component, 'statement-field-revenue').props.value).toBe('7 500 000');
      expect(trackCalls('profile_updated')).toEqual([]);
      expect(setProfile).not.toHaveBeenCalled();
      written = { data: [profile], error: null };
      await tap(component, 'statement-save');
      expect(text()).toContain('Amit a cégedről tudunk');
    });

    // Ellenőr 11349 (R19-R21): "Nem mentem" during a slow save would close the review while the write still lands.
    it('while saving, neither a second Save nor "Nem mentem" can be pressed', async () => {
      let finish!: (v: unknown) => void;
      eq.mockReturnValue({ select: () => new Promise((resolve) => { finish = resolve; }) });
      const { component, text } = await upload({ answer: answer() });
      const disabled = () => ['statement-save', 'statement-cancel', 'statement-field-revenue'].map((id) => byId(component, id).props.disabled);
      expect(disabled()).toEqual([false, false, false]);
      await act(async () => { byId(component, 'statement-save').props.onPress(); });
      expect(disabled()).toEqual([true, true, true]);
      await act(async () => { finish(written); });
      expect(update).toHaveBeenCalledTimes(1);
      expect(text()).toContain('Amit a cégedről tudunk');
    });

    it('a failed save is announced as an alert', async () => {
      written = { data: [], error: null };
      const { component } = await upload({ answer: answer() });
      await tap(component, 'statement-save');
      const alerts = component.root.findAll((n) => n.props.accessibilityRole === 'alert' && n.props.accessibilityLiveRegion === 'assertive');
      expect(alerts.some((n) => n.findAll((c) => c.props.testID === 'statement-save-error').length > 0)).toBe(true);
    });

    it('"Nem mentem" writes nothing and brings the upload back', async () => {
      const { component, text } = await upload({ answer: answer() });
      await tap(component, 'statement-cancel');
      expect(update).not.toHaveBeenCalled();
      expect(text()).toContain('Frissítem új beszámolóval');
      expect(text()).not.toContain('Keresés az új adatokkal');
    });

    it("another company's statement is named, and the button says it", async () => {
      const other = await upload({ answer: answer({ document_company: 'Másik Zrt.', warnings: ['other_company'] }) });
      expect(other.text()).toContain('Másik Zrt.');
      expect(other.text()).toContain('A te céged: „Teszt Kft.”');
      expect(other.text()).toContain('Mégis mentem');
      const own = await upload({ answer: answer() });
      expect(own.text()).not.toContain('Mégis mentem');
    });

    it('a background refresh of the profile keeps a half-corrected review', async () => {
      const { component } = await upload({ answer: answer() });
      await type(component, 'revenue', '7 500 000');
      const rerender = () => act(async () => {
        component.update(
          <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
            <DocumentUploadScreen navigation={createNavigationMock()} route={{ key: 'document-upload', name: 'DocumentUpload' }} />
          </SafeAreaProvider>
        );
      });
      (useProfile as jest.Mock).mockReturnValue({ profile, loading: true, setProfile });
      await rerender();
      (useProfile as jest.Mock).mockReturnValue({ profile, loading: false, setProfile });
      await rerender();
      expect(byId(component, 'statement-field-revenue').props.value).toBe('7 500 000');
    });

    it('a server without warnings or a company name still gives a review', async () => {
      const { text } = await upload({ answer: answer({ warnings: undefined, document_company: undefined }) });
      expect(text()).toContain('Éves beszámoló, 2025');
    });

    // Round 12-10, B2: the figures are on the screen after a reload too, and they can be corrected without a document.
    const open = async (p: object | null) => {
      (useProfile as jest.Mock).mockReturnValue({ profile: p, loading: false, setProfile });
      const navigation = createNavigationMock();
      let component!: renderer.ReactTestRenderer;
      await act(async () => {
        component = renderer.create(
          <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
            <DocumentUploadScreen navigation={navigation} route={{ key: 'document-upload', name: 'DocumentUpload' }} />
          </SafeAreaProvider>
        );
      });
      return { component, navigation, text: () => JSON.stringify(component.toJSON()) };
    };

    it('shows what the profile holds when opened, with the missing ones named', async () => {
      const { text } = await open({ ...profile, yearly_revenue: null, net_revenue: 9000000, equity: -300000, employee_count: 0, raw_ocr_json: { document_year: 2024 } });
      expect(text()).toContain('Amit a cégedről tudunk');
      expect(text()).toContain(`${(9000000).toLocaleString('hu-HU')} Ft`);
      expect(text()).toContain(`${(-300000).toLocaleString('hu-HU')} Ft`);
      expect(text()).toContain('0 fő');
      expect(text()).toContain('nincs megadva');
      expect(text()).toContain('2024');
      expect(text()).toContain('Frissítem új beszámolóval');
      expect(text()).not.toContain('Keresés az új adatokkal');
    });

    it('the operating result is among the figures only when the profile holds one, and it can be removed', async () => {
      const without = await open({ ...profile, operating_result: null });
      expect(without.text()).not.toContain('Üzemi eredmény');
      const { component, text } = await open({ ...profile, operating_result: -70000 });
      expect(text()).toContain('Üzemi eredmény');
      expect(text()).toContain(`${(-70000).toLocaleString('hu-HU')} Ft`);
      await tap(component, 'edit-figures');
      await type(component, 'operating', '');
      await tap(component, 'statement-save');
      expect(update.mock.calls[0][0]).toHaveProperty('operating_result', null);
    });

    it('a profile without figures gets only the upload', async () => {
      const { text } = await open({ ...profile, yearly_revenue: null });
      expect(text()).not.toContain('Amit a cégedről tudunk');
      expect(text()).toContain('Dokumentum kiválasztása');
    });

    it('the figures can be corrected by hand, and an emptied one is removed', async () => {
      const { component, text, navigation } = await open({ ...profile, ebitda: 905000, equity: 100, raw_ocr_json: { document_year: 2024, document_type: 'balance_sheet' } });
      await tap(component, 'edit-figures');
      expect(text()).toContain('Pénzügyi adatok javítása');
      expect(text()).not.toContain('Ezeket olvastuk ki');
      expect(text()).not.toContain('Most a profilodban');
      await type(component, 'equity', '');
      await type(component, 'revenue', '8 000 000');
      await tap(component, 'statement-save');
      expect(update.mock.calls[0][0]).toMatchObject({
        yearly_revenue: 8000000, net_revenue: null, ebitda: 905000, equity: null, employee_count: 4,
        raw_ocr_json: { document_year: 2024, document_type: 'balance_sheet' },
      });
      expect(navigation.popTo).not.toHaveBeenCalled();
      await tap(component, 'search-with-new-figures');
      // popTo: the home in the stack is reused, and it starts the one search itself (#358).
      expect((navigation.popTo as jest.Mock).mock.calls).toEqual([['Home', { search: true }]]);
      expect(navigation.navigate).not.toHaveBeenCalled();
    });

    // Marveen 11382.
    const typed = { ...profile, yearly_revenue: 8000000, net_revenue: 7650000, raw_ocr_json: { document_year: 2025, net_revenue: 7650000 } };
    it("another revenue in the statement is named, and one tap takes it", async () => {
      const { component, text } = await open(typed);
      expect(text()).toContain(`A beszámolóból ${(7650000).toLocaleString('hu-HU')} Ft-ot olvastunk ki.`);
      // Read on its own, the button must still say which figure it takes.
      expect(byId(component, 'take-statement-revenue').props.accessibilityLabel).toBe(`Átveszem az árbevételt: ${(7650000).toLocaleString('hu-HU')} Ft`);
      written = { data: [{ ...typed, yearly_revenue: 7650000, net_revenue: null }], error: null };
      await tap(component, 'take-statement-revenue');
      expect(update.mock.calls).toEqual([[{ yearly_revenue: 7650000, net_revenue: null }]]);
      expect(eq).toHaveBeenCalledWith('id', 'business-profile-1');
      expect(text()).not.toContain('olvastunk ki');
      expect(text()).not.toContain((8000000).toLocaleString('hu-HU'));
      const ledger = await open({ ...typed, raw_ocr_json: { ...typed.raw_ocr_json, document_type: 'general_ledger' } });
      expect(ledger.text()).toContain(`A főkönyvi kivonatból ${(7650000).toLocaleString('hu-HU')} Ft-ot olvastunk ki.`);
      expect((await open({ ...typed, yearly_revenue: 7650000 })).text()).not.toContain('olvastunk ki');
    });

    it('a failed take says so and changes nothing; neither button can be pressed meanwhile', async () => {
      let finish!: (v: unknown) => void;
      eq.mockReturnValue({ select: () => new Promise((resolve) => { finish = resolve; }) });
      const { component, text } = await open(typed);
      const disabled = () => ['take-statement-revenue', 'edit-figures'].map((id) => byId(component, id).props.disabled);
      expect(disabled()).toEqual([false, false]);
      await act(async () => { byId(component, 'take-statement-revenue').props.onPress(); });
      expect(disabled()).toEqual([true, true]);
      await act(async () => { finish({ data: [], error: null }); });
      expect(disabled()).toEqual([false, false]);
      expect(byId(component, 'take-statement-revenue-error').props.accessibilityRole).toBe('alert');
      expect(text()).toContain('A mentés nem sikerült');
      expect(text()).toContain((8000000).toLocaleString('hu-HU'));
      expect(setProfile).not.toHaveBeenCalled();
    });

    // Marveen 11604: the edit form wrote the profile's revenue over the statement's, and the row could never come back.
    it.each([['nothing'], ['the headcount'], ['the revenue']])('an edit that changes %s keeps what the statement says', async (what) => {
      const { component } = await open(typed);
      await tap(component, 'edit-figures');
      if (what === 'the headcount') await type(component, 'employees', '6');
      if (what === 'the revenue') await type(component, 'revenue', '9 000 000');
      eq.mockImplementation(() => ({ select: () => Promise.resolve({ data: [{ ...typed, ...update.mock.calls[0][0] }], error: null }) }));
      await tap(component, 'statement-save');
      expect(update.mock.calls[0][0].raw_ocr_json).toEqual({ document_year: 2025, net_revenue: 7650000 });
      expect((await open(setProfile.mock.calls[0][0])).text()).toContain(`A beszámolóból ${(7650000).toLocaleString('hu-HU')} Ft-ot olvastunk ki.`);
    });

    it('the error of a left review does not show up on the card', async () => {
      written = { data: [], error: null };
      const { component, text } = await open(typed);
      await tap(component, 'edit-figures');
      await tap(component, 'statement-save');
      expect(text()).toContain('A mentés nem sikerült');
      await tap(component, 'statement-cancel');
      expect(text()).toContain('olvastunk ki');
      expect(text()).not.toContain('A mentés nem sikerült');
    });

    it('"Mégsem" while editing writes nothing', async () => {
      const { component, text } = await open(profile);
      await tap(component, 'edit-figures');
      expect(text()).toContain('Mégsem');
      await tap(component, 'statement-cancel');
      expect(update).not.toHaveBeenCalled();
      expect(text()).toContain('Amit a cégedről tudunk');
    });
  });
});
