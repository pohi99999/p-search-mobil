import { MD3DarkTheme, MD3LightTheme } from 'react-native-paper';
import { BRAND_BLUE } from './brand';
import { ACTIVE_TOKEN_SET, TOKEN_SETS, tokens, type TokenSetName } from './tokens';
import { appFonts } from './fonts';

// The app's colour scheme (Lumen, round 6, 2026-11-25). Before this the theme set only `primary` and `secondary`,
// and every other MD3 role kept the default purple palette: lavender cards and dialogs (elevation levels), pinkish
// fields (background #FFFBFE), a purple spinner. And the blue #1976D2 as 14 px text was 3.83 to 4.26:1 on those
// tinted surfaces, under WCAG AA's 4.5:1 (round 6 list, P1-1 and P1-2).
//
// Now every role a screen can show is set from the brand blue (./brand) and neutral greys.

export { BRAND_BLUE };

/** The earlier scheme, unchanged: the `current` token set's theme (the rollback, one line in tokens.ts). */
const currentTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: TOKEN_SETS.current.accentInk,
    onPrimary: '#FFFFFF',
    primaryContainer: '#D6E4FA',
    onPrimaryContainer: '#0B2C5A',
    secondary: '#424242',
    onSecondary: '#FFFFFF',
    secondaryContainer: '#E3E8EF',
    onSecondaryContainer: '#1B1F24',
    tertiary: '#2E7D32',
    onTertiary: '#FFFFFF',
    tertiaryContainer: '#DCEFDD',
    onTertiaryContainer: '#0E3B12',
    background: '#FFFFFF',
    onBackground: '#1B1C1F',
    surface: '#FFFFFF',
    onSurface: '#1B1C1F',
    surfaceVariant: '#E8ECF1',
    onSurfaceVariant: '#44484F',
    outline: '#73777F',
    outlineVariant: '#C3C7CE',
    inverseSurface: '#2F3134',
    inverseOnSurface: '#F1F2F5',
    inversePrimary: '#A8C8F5',
    elevation: {
      level0: 'transparent',
      level1: '#F8FAFC',
      level2: '#F3F6FA',
      level3: '#EFF3F8',
      level4: '#EDF1F7',
      level5: '#EAEFF5',
    },
  },
};

/**
 * The Paper roles from an Iránytű token set (12-05). The primary is the token `fill`: night blue under white text in
 * light, saffron under ink text in dark (the "B) Idővonal" look, Péter 20098). The input outline is a solid colour,
 * at least 3:1 on the surface and the page (WCAG 1.4.11). Elevation levels are the set's own surface tones, so a Paper
 * card or dialog never falls back to the MD3 default tint.
 */
function iranytuTheme(name: 'iranytuLight' | 'iranytuDark'): typeof currentTheme {
  const t = TOKEN_SETS[name];
  const dark = name === 'iranytuDark';
  const base = dark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    dark,
    fonts: appFonts,
    colors: {
      ...base.colors,
      primary: t.fill,
      onPrimary: t.onFill,
      primaryContainer: dark ? '#2A3A52' : '#DDE5EF',
      onPrimaryContainer: dark ? t.ink : '#13243B',
      secondary: t.ink2,
      onSecondary: dark ? t.bg : '#FFFFFF',
      secondaryContainer: t.surface2,
      onSecondaryContainer: t.ink,
      tertiary: t.good,
      onTertiary: dark ? t.bg : '#FFFFFF',
      tertiaryContainer: t.goodSoft,
      onTertiaryContainer: dark ? t.good : '#173A2A',
      error: t.bad,
      onError: dark ? t.bg : '#FFFFFF',
      errorContainer: t.badSoft,
      onErrorContainer: dark ? t.bad : '#4A100B',
      background: t.bg,
      onBackground: t.ink,
      surface: t.surface,
      onSurface: t.ink,
      surfaceVariant: t.surface2,
      onSurfaceVariant: t.ink2,
      surfaceDisabled: dark ? 'rgba(243,238,228,0.12)' : base.colors.surfaceDisabled,
      onSurfaceDisabled: dark ? 'rgba(243,238,228,0.38)' : base.colors.onSurfaceDisabled,
      outline: dark ? '#848C9B' : '#8A8376',
      outlineVariant: dark ? t.lineStrong : '#E3DCCF',
      inverseSurface: t.ink,
      inverseOnSurface: t.bg,
      inversePrimary: dark ? '#1F3A5F' : '#F0C27A',
      backdrop: 'rgba(8,12,18,0.6)',
      elevation: dark
        ? { level0: 'transparent', level1: t.surface, level2: '#1D2534', level3: t.surface2, level4: '#242E3F', level5: '#263142' }
        : { level0: 'transparent', level1: t.surface, level2: '#FCF8F0', level3: '#FAF5EC', level4: '#F9F3E9', level5: '#F8F2E7' },
    },
  };
}

export function themeFor(name: TokenSetName): typeof currentTheme {
  return name === 'current' ? currentTheme : iranytuTheme(name);
}

export const appTheme = themeFor(ACTIVE_TOKEN_SET);

/** The navigation container's colours from the same tokens (the screen behind a transition, the stack's card). */
export const navigationColors = {
  primary: tokens.fill,
  background: tokens.bg,
  card: tokens.surface,
  text: tokens.ink,
  border: tokens.line,
  notification: tokens.bad,
};
