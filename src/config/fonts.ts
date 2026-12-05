// The Iránytű typefaces ("B) Idővonal", Péter 20098, 12-05): Fraunces for titles, Inter for everything else.
//
// A custom font in React Native is one family per weight file, so each Paper variant names the file of its weight and
// keeps fontWeight 'normal' (a numeric weight on a single-weight family makes Android and the browser fake a bolder
// cut). Until the files load, and if they never do, the text falls back to the system font: nothing waits for them.
import { MD3LightTheme } from 'react-native-paper';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';

/** The family names as they are registered (the keys of APP_FONT_FILES). */
export const FONT = {
  title: 'Fraunces_600SemiBold',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

/** What App.tsx loads with expo-font's useFonts. */
export const APP_FONT_FILES = {
  [FONT.title]: Fraunces_600SemiBold,
  [FONT.regular]: Inter_400Regular,
  [FONT.medium]: Inter_500Medium,
  [FONT.semibold]: Inter_600SemiBold,
  [FONT.bold]: Inter_700Bold,
};

type Variant = keyof typeof MD3LightTheme.fonts;
const FAMILY: Record<Variant, string> = {
  default: FONT.regular,
  displayLarge: FONT.title,
  displayMedium: FONT.title,
  displaySmall: FONT.title,
  headlineLarge: FONT.title,
  headlineMedium: FONT.title,
  headlineSmall: FONT.title,
  titleLarge: FONT.title,
  titleMedium: FONT.semibold,
  titleSmall: FONT.semibold,
  labelLarge: FONT.medium,
  labelMedium: FONT.medium,
  labelSmall: FONT.medium,
  bodyLarge: FONT.regular,
  bodyMedium: FONT.regular,
  bodySmall: FONT.regular,
};

/**
 * Paper's MD3 type scale on the Iránytű faces: display, headline and titleLarge (screen and card titles) in Fraunces;
 * titleMedium/Small in Inter SemiBold, the labels in Inter Medium, body text in Inter Regular. Sizes, line heights
 * and letter spacing stay Paper's own.
 */
export const appFonts = Object.fromEntries(
  (Object.keys(MD3LightTheme.fonts) as Variant[]).map((k) => [k, { ...MD3LightTheme.fonts[k], fontFamily: FAMILY[k], fontWeight: 'normal' as const }]),
) as typeof MD3LightTheme.fonts;
