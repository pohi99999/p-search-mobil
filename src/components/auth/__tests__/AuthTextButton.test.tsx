// Marveen 10693 (12-05): the sign-in screen's text links wrap instead of being cut at a large font.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { Provider as PaperProvider } from 'react-native-paper';
import { AuthTextButton } from '../AuthTextButton';
import { appTheme } from '../../../config/theme';
import { tokens } from '../../../config/tokens';
import { contrastRatio } from '../../../test-utils/contrast';

const mount = (props: Partial<React.ComponentProps<typeof AuthTextButton>> = {}) => {
  const onPress = jest.fn();
  let t!: renderer.ReactTestRenderer;
  act(() => {
    t = renderer.create(
      <PaperProvider theme={appTheme}>
        <AuthTextButton onPress={onPress} testID="link" {...props}>
          Nincs még fiókod? Regisztrálj!
        </AuthTextButton>
      </PaperProvider>
    );
  });
  const button = t.root.findAll((n) => n.props.testID === 'link' && n.props.accessibilityRole !== undefined)[0];
  const label = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === 'Nincs még fiókod? Regisztrálj!')[0];
  return { t, onPress, button, label };
};

describe('AuthTextButton', () => {
  it('the label may take more lines (no one-line cut) and keeps its text', () => {
    const { label } = mount();
    expect(label.props.numberOfLines).toBeUndefined();
    expect((StyleSheet.flatten(label.props.style) as { textAlign?: string }).textAlign).toBe('center');
  });

  it('a named button, at least 44 px tall, that calls onPress', () => {
    const { button, onPress } = mount({ accessibilityLabel: 'Regisztráció indítása' });
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Regisztráció indítása');
    const style = StyleSheet.flatten(button.props.style({ pressed: false })) as { minHeight?: number; maxWidth?: string };
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(style.maxWidth).toBe('100%');
    act(() => button.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("Paper's text-button colour, readable on the sign-in card; disabled says so on the web too", () => {
    const { label } = mount();
    const colour = (StyleSheet.flatten(label.props.style) as { color: string }).color;
    expect(colour).toBe(appTheme.colors.primary);
    expect(contrastRatio(colour, tokens.surface)).toBeGreaterThanOrEqual(4.5);
    const off = mount({ disabled: true });
    expect(off.button.props.disabled).toBe(true);
    expect(off.button.props['aria-disabled']).toBe(true);
  });

  // Ellenőr 10695 (C5, C8): holes the whole suite let through.
  it('disabled: the label turns the disabled colour, and native gets the disabled state too', () => {
    const off = mount({ disabled: true });
    const colour = (StyleSheet.flatten(off.label.props.style) as { color: string }).color;
    expect(colour).toBe(appTheme.colors.onSurfaceDisabled);
    expect(colour).not.toBe(appTheme.colors.primary);
    expect(off.button.props.accessibilityState).toEqual({ disabled: true });
    expect(mount().button.props.accessibilityState).toEqual({ disabled: false });
  });
});
