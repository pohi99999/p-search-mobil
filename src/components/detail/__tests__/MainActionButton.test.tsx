// Ellenőr 10717 (E2, E4-E7): the detail view's main action, holes the whole suite let through.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { MainActionButton } from '../MainActionButton';
import { appTheme } from '../../../config/theme';
import { contrastRatio } from '../../../test-utils/contrast';

type Flat = { minHeight?: number; backgroundColor?: string; opacity?: number; flex?: number; color?: string };

const mount = (style?: object) => {
  const onPress = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider theme={appTheme}>
        <MainActionButton onPress={onPress} testID="main" style={style}>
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
});
