// Web: rejecting a match removes the pressed button with its card, and the keyboard focus with it (Ellenőr 11463).
import React from 'react';
import { Platform, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HiddenMatchRow } from './HiddenMatchRow';
import { HIDE_HINT, offerHideHint, resetHideHintForTest, withdrawHideHint } from '../../lib/hideHint';

jest.mock('../../lib/supabase', () => ({ supabase: {} }));

describe('HiddenMatchRow, the keyboard focus', () => {
  const os = Platform.OS;
  const realDocument = (global as any).document;
  // jest's View is a class, and the row's ref is its instance: it gets the one DOM method the row uses.
  const viewProto = (View as any).prototype;
  afterEach(() => { (Platform as { OS: string }).OS = os; (global as any).document = realDocument; delete viewProto.querySelector; });

  const item = { id: 'a', grant_id: 'g', match_score: 80, feedback: 'not_relevant', grants: { title: 'Kiírás' } } as any;
  /** What was looked up in the row and focused, with the focus standing on the page body or on another element. */
  const focused = (platform: string, where: 'inPlace' | 'section', focusLost: boolean) => {
    (Platform as { OS: string }).OS = platform;
    const body = {};
    (global as any).document = { body, activeElement: focusLost ? body : {} };
    const calls: unknown[] = [];
    viewProto.querySelector = (q: string) => ({ focus: (o: unknown) => calls.push([q, o]) });
    let t!: renderer.ReactTestRenderer;
    act(() => {
      t = renderer.create(<PaperProvider><HiddenMatchRow item={item} rank={1} onPress={jest.fn()} where={where} /></PaperProvider>);
    });
    act(() => t.unmount());
    return calls;
  };

  it('the undo button takes it when it was lost with the card, without scrolling the page', () => {
    expect(focused('web', 'inPlace', true)).toEqual([['[data-testid="hidden-match-undo-a"]', { preventScroll: true }]]);
  });

  it('it is not taken from where the user is, nor by a row that was hidden earlier, nor on a phone', () => {
    expect(focused('web', 'inPlace', false)).toEqual([]);
    expect(focused('web', 'section', true)).toEqual([]);
    expect(focused('android', 'inPlace', true)).toEqual([]);
  });
});

// Round 2026-12-29 (P8): the first hide on a device says what the press did, in the row that took the card's place.
describe('HiddenMatchRow, the line after the first hide', () => {
  beforeEach(async () => { resetHideHintForTest(); await AsyncStorage.clear(); });
  const row = (id: string, where: 'inPlace' | 'section') => {
    const item = { id, grant_id: 'g', match_score: 80, feedback: 'not_relevant', grants: { title: 'Kiírás' } } as any;
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<PaperProvider><HiddenMatchRow item={item} rank={1} onPress={jest.fn()} where={where} /></PaperProvider>); });
    return t;
  };
  const hint = (t: renderer.ReactTestRenderer, id: string) => t.root.findAll((n) => n.props.testID === `hidden-match-hint-${id}` && typeof n.type === 'string');

  it('the row of the first hide carries it, read out politely; no other row does', async () => {
    const a = row('a', 'inPlace');
    const b = row('b', 'inPlace');
    expect(hint(a, 'a')).toHaveLength(0);
    await act(async () => { await offerHideHint('a'); });
    expect(hint(a, 'a')).toHaveLength(1);
    expect(hint(a, 'a')[0].props.accessibilityLiveRegion).toBe('polite');
    expect(JSON.stringify(a.toJSON())).toContain(HIDE_HINT);
    expect(JSON.stringify(b.toJSON())).not.toContain(HIDE_HINT);
    act(() => { a.unmount(); b.unmount(); });
  });

  it('under "Elrejtettek" the same match has no line, and a hide that failed takes it away', async () => {
    await act(async () => { await offerHideHint('a'); });
    const section = row('a', 'section');
    expect(hint(section, 'a')).toHaveLength(0);
    const inPlace = row('a', 'inPlace');
    expect(hint(inPlace, 'a')).toHaveLength(1);
    await act(async () => { await withdrawHideHint('a'); });
    expect(hint(inPlace, 'a')).toHaveLength(0);
    act(() => { section.unmount(); inPlace.unmount(); });
  });
});
