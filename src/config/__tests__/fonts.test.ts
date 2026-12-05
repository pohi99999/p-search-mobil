// The Iránytű typefaces (src/config/fonts.ts): every Paper variant names a loaded family, titles are Fraunces and
// running text is Inter, no variant asks a single-weight family for a numeric weight, and the theme uses them.
import { MD3LightTheme } from 'react-native-paper';
import { APP_FONT_FILES, appFonts, FONT } from '../fonts';
import { appTheme, themeFor } from '../theme';

describe('app fonts', () => {
  it('every family a variant names is loaded (Inter Bold is loaded too, for explicit bold text)', () => {
    const named = new Set(Object.values(appFonts).map((f) => f.fontFamily));
    for (const n of named) expect(Object.keys(APP_FONT_FILES)).toContain(n);
    expect(Object.keys(APP_FONT_FILES).sort()).toEqual(Object.values(FONT).sort());
  });

  it('covers every MD3 variant, keeps its size, and uses weight normal', () => {
    expect(Object.keys(appFonts).sort()).toEqual(Object.keys(MD3LightTheme.fonts).sort());
    for (const [k, f] of Object.entries(appFonts)) {
      expect([k, f.fontWeight]).toEqual([k, 'normal']);
      expect([k, f.fontSize]).toEqual([k, (MD3LightTheme.fonts as any)[k].fontSize]);
    }
  });

  it('titles in Fraunces, body and labels in Inter', () => {
    for (const k of ['displayLarge', 'headlineMedium', 'headlineSmall', 'titleLarge'] as const) expect(appFonts[k].fontFamily).toBe(FONT.title);
    for (const k of ['bodyLarge', 'bodyMedium', 'bodySmall', 'default'] as const) expect(appFonts[k].fontFamily).toBe(FONT.regular);
    expect(appFonts.labelLarge.fontFamily).toBe(FONT.medium);
    expect(appFonts.titleMedium.fontFamily).toBe(FONT.semibold);
  });

  it('both Iránytű themes use them; the `current` rollback keeps the system font', () => {
    expect(appTheme.fonts).toBe(appFonts);
    expect(themeFor('iranytuLight').fonts).toBe(appFonts);
    expect(themeFor('current').fonts).not.toBe(appFonts);
  });
});
