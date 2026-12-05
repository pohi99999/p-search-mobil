import { MD3LightTheme } from 'react-native-paper';
import { BRAND_BLUE } from './brand';
import { ACTIVE_TOKEN_SET, TOKEN_SETS, type TokenSetName } from './tokens';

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
 * The Paper roles from an Iránytű token set (12-05). Night blue (accentInk) is the primary: filled buttons and the
 * selected chips are night blue with white text, as in the prototype; saffron (accent) stays a highlight, never a
 * fill under white text. The input outline is a solid colour, at least 3:1 on the surface (WCAG 1.4.11; the token
 * lineStrong is a translucent hairline, too faint for a field's edge). Elevation levels are warm paper tones.
 */
function iranytuTheme(name: 'iranytuLight'): typeof currentTheme {
  const t = TOKEN_SETS[name];
  return {
    ...currentTheme,
    colors: {
      ...currentTheme.colors,
      primary: t.accentInk,
      onPrimary: '#FFFFFF',
      primaryContainer: '#DDE5EF',
      onPrimaryContainer: '#13243B',
      secondary: t.ink2,
      onSecondary: '#FFFFFF',
      secondaryContainer: t.surface2,
      onSecondaryContainer: t.ink,
      tertiary: t.good,
      onTertiary: '#FFFFFF',
      tertiaryContainer: t.goodSoft,
      onTertiaryContainer: '#173A2A',
      error: t.bad,
      onError: '#FFFFFF',
      errorContainer: t.badSoft,
      onErrorContainer: '#4A100B',
      background: t.bg,
      onBackground: t.ink,
      surface: t.surface,
      onSurface: t.ink,
      surfaceVariant: t.surface2,
      onSurfaceVariant: t.ink2,
      outline: '#8A8376',
      outlineVariant: '#E3DCCF',
      inverseSurface: t.ink,
      inverseOnSurface: t.bg,
      inversePrimary: '#F0C27A',
      elevation: {
        level0: 'transparent',
        level1: t.surface,
        level2: '#FCF8F0',
        level3: '#FAF5EC',
        level4: '#F9F3E9',
        level5: '#F8F2E7',
      },
    },
  };
}

export function themeFor(name: TokenSetName): typeof currentTheme {
  // The dark set waits for its own round (Marveen 10533): the app stays light (app.json userInterfaceStyle).
  return name === 'iranytuLight' || name === 'iranytuDark' ? iranytuTheme('iranytuLight') : currentTheme;
}

export const appTheme = themeFor(ACTIVE_TOKEN_SET);
