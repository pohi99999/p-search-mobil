// Dev-only: simulate the phone's font size on the web build (Lumen, "B) Idővonal", 12-05).
//
// Android scales every text by the system font size (Péter's phone runs a large one), but the web build ignores it,
// so a web measurement never saw a label that wraps or a tab title that is cut at x1.3. With `?fs=1.3` in the URL of a
// __DEV__ web build, every Text and TextInput gets its fontSize and lineHeight multiplied, as Android does; spacing
// (dp) stays. Production builds and native builds never install it.
import { Platform, StyleSheet, Text, TextInput } from 'react-native';

type Style = Parameters<typeof StyleSheet.flatten>[0];

/** The extra style that scales a text style's own fontSize and lineHeight; null when it sets neither. */
export function scaledTextStyle(style: Style, factor: number): { fontSize?: number; lineHeight?: number } | null {
  const flat = (StyleSheet.flatten(style) ?? {}) as { fontSize?: unknown; lineHeight?: unknown };
  const out: { fontSize?: number; lineHeight?: number } = {};
  if (typeof flat.fontSize === 'number') out.fontSize = flat.fontSize * factor;
  if (typeof flat.lineHeight === 'number') out.lineHeight = flat.lineHeight * factor;
  return out.fontSize === undefined && out.lineHeight === undefined ? null : out;
}

/** The factor from the URL (`fs`, 1 < fs <= 2), or null. */
export function fontScaleFromSearch(search: string): number | null {
  const v = Number(new URLSearchParams(search).get('fs'));
  return Number.isFinite(v) && v > 1 && v <= 2 ? v : null;
}

type TextProps = { style?: Style; allowFontScaling?: boolean; maxFontSizeMultiplier?: number | null };
type Renderable = { render?: (props: TextProps, ref: unknown) => unknown; __fontScaleSim?: number };

/** The factor Android applies to one text: none with allowFontScaling false, capped by maxFontSizeMultiplier (>= 1). */
export function factorFor(props: TextProps, factor: number): number {
  if (props.allowFontScaling === false) return 1;
  const cap = props.maxFontSizeMultiplier;
  return typeof cap === 'number' && cap >= 1 ? Math.min(factor, cap) : factor;
}

export function installFontScaleSim(): number | null {
  if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const factor = fontScaleFromSearch(window.location.search);
  if (factor === null) return null;
  for (const C of [Text, TextInput] as unknown as Renderable[]) {
    const render = C.render;
    if (typeof render !== 'function' || C.__fontScaleSim) continue;
    C.render = (props, ref) => {
      const f = factorFor(props, factor);
      const extra = f > 1 ? scaledTextStyle(props.style, f) : null;
      return render(extra ? { ...props, style: [props.style, extra] } : props, ref);
    };
    C.__fontScaleSim = factor;
  }
  return factor;
}
