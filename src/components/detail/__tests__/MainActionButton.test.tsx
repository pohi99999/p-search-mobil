// Ellenőr 10717 (E2, E4-E7): the detail view's main action, holes the whole suite let through.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { MainActionButton } from '../MainActionButton';
import { appTheme } from '../../../config/theme';
import { contrastRatio } from '../../../test-utils/contrast';
import { tokens } from '../../../config/tokens';

type Flat = { minHeight?: number; backgroundColor?: string; opacity?: number; flex?: number; color?: string; borderWidth?: number };

const mount = (style?: object, waiting?: boolean) => {
  const onPress = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider theme={appTheme}>
        <MainActionButton onPress={onPress} testID="main" style={style} waiting={waiting}>
          Akcióterv megnyitása
        </MainActionButton>
      </PaperProvider>
    );
  });
  const button = t.root.findAll((n) => n.props.testID === 'main' && n.props.accessibilityRole !== undefined)[0];
  const label = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === 'Akcióterv megnyitása')[0];
  const at = (pressed: boolean) => StyleSheet.flatten(button.props.style({ pressed })) as Flat;
  return { button, label, at, onPress };
};

describe('MainActionButton', () => {
  it('at least 52 px tall (E2), filled with the primary (E4), the label onPrimary and readable on it (E5)', () => {
    const { at, label } = mount();
    expect(at(false).minHeight).toBeGreaterThanOrEqual(52);
    expect(at(false).backgroundColor).toBe(appTheme.colors.primary);
    const ink = (StyleSheet.flatten(label.props.style) as Flat).color!;
    expect(ink).toBe(appTheme.colors.onPrimary);
    expect(contrastRatio(ink, appTheme.colors.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('pressed shows (E6): lower opacity only while pressed', () => {
    const { at } = mount();
    expect(at(false).opacity ?? 1).toBe(1);
    expect(at(true).opacity).toBeLessThan(1);
  });

  it("the caller's style is applied (E7), and a press calls onPress", () => {
    const { at, button, onPress } = mount({ flex: 1 });
    expect(at(false).flex).toBe(1);
    act(() => button.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // Owner, Telegram 23026 (2027-01-01): a smaller line under the label, in the same button.
  it('a note: smaller, readable, uncut, and read out with the label; without one the button is named by its label', () => {
    let t!: renderer.ReactTestRenderer;
    act(() => {
      t = renderer.create(
        <PaperProvider theme={appTheme}>
          <MainActionButton onPress={jest.fn()} testID="main" note="A Pro része: 14 napig ingyen, kártya nélkül">Tervet kérek a beadáshoz</MainActionButton>
        </PaperProvider>
      );
    });
    const button = t.root.findAll((n) => n.props.testID === 'main' && n.props.accessibilityRole !== undefined)[0];
    expect(button.props.accessibilityLabel).toBe('Tervet kérek a beadáshoz. A Pro része: 14 napig ingyen, kártya nélkül');
    const [label, note] = t.root.findAll((n) => typeof n.type === 'string' && typeof n.props.children === 'string');
    const style = (n: renderer.ReactTestInstance) => StyleSheet.flatten(n.props.style) as Flat & { fontSize: number };
    // "14 napig" and "kártya nélkül" hold together on the screen; the words are the same
    expect(note.props.children).toBe('A Pro része: 14\u00a0napig ingyen, kártya\u00a0nélkül');
    expect(style(note).fontSize).toBeLessThan(style(label).fontSize);
    expect(style(note).fontSize).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(style(note).color!, appTheme.colors.primary)).toBeGreaterThanOrEqual(4.5);
    for (const n of [label, note]) expect(n.props.numberOfLines).toBeUndefined();
    expect(mount().button.props.accessibilityLabel).toBeUndefined();
  });

  // Ellenőr, 12-29: the place of an action that is not known yet.
  it('waiting: the same size, not the primary colour, readable, cannot be pressed, and says it is busy', () => {
    const { at, label, button } = mount(undefined, true);
    expect(at(false).minHeight).toBe(mount().at(false).minHeight);
    expect(at(false).backgroundColor).toBe(tokens.surface);
    expect(at(false).backgroundColor).not.toBe(appTheme.colors.primary);
    expect(at(false).borderWidth).toBe(1);
    const ink = (StyleSheet.flatten(label.props.style) as Flat).color!;
    expect(contrastRatio(ink, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    expect(button.props.disabled).toBe(true);
    expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(button.props['aria-busy']).toBe(true);
  });

  it('not waiting: can be pressed and says nothing of being busy', () => {
    const { button } = mount();
    expect(button.props.disabled).toBe(false);
    expect(button.props.accessibilityState).toBeUndefined();
    expect(button.props['aria-busy']).toBeUndefined();
  });
});
