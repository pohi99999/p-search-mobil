// Colour tokens with semantic names (Lumen, 2026-12-05; the first step of the "B) Iránytű" look, Péter 19627).
//
// Components ask for a role ("ink", "surface", "good"), not a hex value. Each token set fills the same roles, so a
// screen moved onto tokens changes look by switching the set, not by editing the screen.
//
// This file changes nothing on screen yet: the ACTIVE set is `current`, the colours the app uses today, gathered
// from the code under the same names. The two Iránytű sets are the approved prototype's
// (/Users/pohi/marveen/agents/lumen/psearch-vizualis-irany/proto/index.html). The switch to them, with the
// screens moved onto tokens one by one, is the Wednesday round (12-09).

export interface ColorTokens {
  /** Page background behind cards. */
  bg: string;
  /** Card and sheet surface. */
  surface: string;
  /** Secondary surface: chips, inset blocks, a selected row. */
  surface2: string;
  /** Hairline borders and dividers. */
  line: string;
  /** Borders that must be seen: outlined buttons, inputs. */
  lineStrong: string;
  /** Body text. */
  ink: string;
  /** Secondary text: descriptions, labels. */
  ink2: string;
  /** Tertiary text: notes, captions. Still WCAG AA on every surface. */
  ink3: string;
  /** Screen and card titles. */
  heading: string;
  /** Fill of the main call to action. */
  accent: string;
  /** Text and icons on `accent`. */
  onAccent: string;
  /** Accent as text or icon on a surface: links, text buttons. */
  accentInk: string;
  /** A faint accent background: a selected chip, a highlighted block. */
  accentSoft: string;
  /** Good news: a high match. Text on `goodSoft` or on a surface. */
  good: string;
  goodSoft: string;
  /** A deadline soon. */
  warn: string;
  warnSoft: string;
  /** Errors and destructive actions. */
  bad: string;
  badSoft: string;
  /** The Pro mark as text. */
  pro: string;
}

export type TokenSetName = 'current' | 'iranytuLight' | 'iranytuDark';

// Today's colours, from the code: the theme roles (./theme.ts), the page grey of the screens, the match and deadline
// labels (MatchCard, deadline), the danger red of Settings. Nothing new is introduced here.
const current: ColorTokens = {
  bg: '#F5F5F5',
  surface: '#FFFFFF',
  surface2: '#ECEFF1',
  line: '#C3C7CE',
  lineStrong: '#73777F',
  ink: '#1B1C1F',
  ink2: '#424242',
  ink3: '#616161',
  heading: '#1A237E',
  accent: '#1565C0',
  onAccent: '#FFFFFF',
  accentInk: '#1565C0',
  accentSoft: '#E3F2FD',
  good: '#1B5E20',
  goodSoft: '#E8F5E9',
  warn: '#A15C00',
  warnSoft: '#FFF8E1',
  bad: '#B71C1C',
  badSoft: '#FFEBEE',
  pro: '#1A237E',
};

// B) Iránytű, light: warm paper, ink, saffron as a fill with ink text, sage-green match, terracotta urgency.
const iranytuLight: ColorTokens = {
  bg: '#F6F1E8',
  surface: '#FFFCF6',
  surface2: '#F1EADC',
  // The prototype's translucent hairlines composited over `surface` (12-05): solid, so a line can also be a fill
  // (a context block, a progress track) and the contrast tests can measure it.
  line: '#E8E6E2',
  lineStrong: '#D1D1CF',
  ink: '#1B2433',
  ink2: '#4E5869',
  ink3: '#5E6676',
  heading: '#1B2433',
  accent: '#E8A33D',
  onAccent: '#1B2433',
  accentInk: '#1F3A5F',
  // The prototype's rgba(31,58,95,0.08) composited over `surface` (12-05): a solid colour, the same on every surface,
  // and measurable by the contrast tests.
  accentSoft: '#EDECEA',
  good: '#2F6B4F',
  goodSoft: '#E3EEE6',
  warn: '#9C4A1E',
  warnSoft: '#F8E6DA',
  bad: '#A3261C',
  badSoft: '#F7E1DE',
  pro: '#1F3A5F',
};

// B) Iránytű, dark: night-blue ink as the base, paper-coloured text, saffron stays a fill.
const iranytuDark: ColorTokens = {
  bg: '#121822',
  surface: '#1A2230',
  surface2: '#222C3C',
  line: 'rgba(243,238,228,0.09)',
  lineStrong: 'rgba(243,238,228,0.18)',
  ink: '#F3EEE4',
  ink2: '#C2BBAE',
  ink3: '#9F998D',
  heading: '#F3EEE4',
  accent: '#E8A33D',
  onAccent: '#1B2433',
  accentInk: '#F0C27A',
  accentSoft: 'rgba(232,163,61,0.12)',
  good: '#8FD1AE',
  goodSoft: 'rgba(143,209,174,0.13)',
  warn: '#F2A57E',
  warnSoft: 'rgba(242,165,126,0.13)',
  bad: '#FF9C92',
  badSoft: 'rgba(255,156,146,0.13)',
  pro: '#F0C27A',
};

export const TOKEN_SETS: Record<TokenSetName, ColorTokens> = { current, iranytuLight, iranytuDark };

/**
 * The set the app uses. Iránytű light from 12-05 (Péter 20040: "ma a vizuális szebb megjelenéseket élesíthetjük").
 * The dark set waits for its own round: the app is light-only (app.json userInterfaceStyle). `current` stays as the
 * record of the earlier look and the rollback: one line here.
 */
export const ACTIVE_TOKEN_SET: TokenSetName = 'iranytuLight';

export const tokens: ColorTokens = TOKEN_SETS[ACTIVE_TOKEN_SET];

// Shape tokens of the Iránytű prototype (16 px cards, 10 px small corners and chips). Not used by any screen yet.
export const IRANYTU_RADIUS = { card: 16, small: 10, chip: 10 } as const;
