// Round 12-10 (Péter 20778, Marveen 11449): beside the side menu the main screens have no back arrow, and their title
// starts in line with the cards; on a phone the header is one height on all three (12-31).
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DocumentUploadScreen } from '../DocumentUploadScreen';
import { FollowedGrantsScreen } from '../FollowedGrantsScreen';
import { SettingsScreen } from '../SettingsScreen';
import { TABS } from '../../components/AppTabBar';

let mockMode: 'wide' | 'compact' = 'wide';
jest.mock('../../lib/layoutMode', () => ({ ...jest.requireActual('../../lib/layoutMode'), useLayoutMode: () => mockMode }));
jest.mock('../../context/BillingContext', () => ({ useBilling: () => ({ isPro: true }) }));
const mockProfile = { profile: { id: 'b1', user_id: 'u1', company_name: 'Minta Kft.' }, loading: false, setProfile: jest.fn(), refreshProfile: jest.fn() };
jest.mock('../../context/ProfileContext', () => ({ useProfile: () => mockProfile }));
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '8' }));
jest.mock('../../lib/supabase', () => {
  const answer = { data: [], error: null };
  const row = { data: null, error: null };
  const table: Record<string, unknown> = { then: (resolve: (v: unknown) => void) => resolve(answer), single: () => Promise.resolve(row), maybeSingle: () => Promise.resolve(row) };
  for (const m of ['select', 'eq', 'in', 'order', 'limit', 'update', 'insert', 'upsert', 'delete']) table[m] = () => table;
  return { supabase: { from: () => table, functions: { invoke: jest.fn() }, auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1', email: 'a' } } } }) } } };
});

const SCREENS = [
  ['FollowedGrants', FollowedGrantsScreen, 'followed-back-button'],
  ['DocumentUpload', DocumentUploadScreen, 'document-upload-back-button'],
  ['Settings', SettingsScreen, 'settings-back-button'],
] as const;
const mounted: renderer.ReactTestRenderer[] = [];
afterEach(() => { act(() => { mounted.splice(0).forEach((t) => t.unmount()); }); });

async function open(Screen: React.ComponentType<never>, name: string) {
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), canGoBack: jest.fn(() => true) };
  const Any = Screen as unknown as React.ComponentType<{ navigation: unknown; route: unknown }>;
  let t!: renderer.ReactTestRenderer;
  await act(async () => {
    t = renderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <Any navigation={navigation} route={{ key: 'k', name }} />
      </SafeAreaProvider>,
    );
  });
  mounted.push(t);
  const title = t.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'heading' && n.props['aria-level'] === 1)[0];
  let box = title.parent;
  while (box && StyleSheet.flatten(box.props.style)?.flexDirection !== 'row') box = box.parent;
  return { t, navigation, title: [title.props.children].flat().join(''), header: StyleSheet.flatten(box!.props.style), back: (id: string) => t.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function') };
}

describe.each(SCREENS)('%s', (name, Screen, id) => {
  it('wide: no back arrow, and the title 16 px from the edge, as the cards', async () => {
    mockMode = 'wide';
    const { header, back } = await open(Screen as never, name);
    expect(back(id)).toHaveLength(0);
    expect(header).toMatchObject({ paddingHorizontal: 16, elevation: 0 });
  });

  it("the spoken name of its menu item and tab has the screen's title", async () => {
    mockMode = 'wide';
    const { title } = await open(Screen as never, name);
    const tab = TABS.find((x) => x.route === name)!;
    expect(tab.fullName ?? tab.label).toContain(title);
  });

  it('a phone: the back arrow is there and goes back', async () => {
    mockMode = 'compact';
    const { header, back, navigation } = await open(Screen as never, name);
    act(() => { back(id)[0].props.onPress(); });
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    // 64 px with the 44 px arrow and its margins, on every screen the same (round 12-31)
    expect(header).toMatchObject({ paddingHorizontal: 8, paddingVertical: 4 });
    expect(header.backgroundColor).toBeUndefined();
  });
});
