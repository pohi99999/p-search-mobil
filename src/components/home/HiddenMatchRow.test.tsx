// Web: rejecting a match removes the pressed button with its card, and the keyboard focus with it (Ellenőr 11463).
import React from 'react';
import { Platform, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Provider as PaperProvider } from 'react-native-paper';
import { HiddenMatchRow } from './HiddenMatchRow';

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
