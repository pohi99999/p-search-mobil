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
  /** Fill of a filled button and a selected chip: night blue in light, saffron in dark (12-05, B) Idővonal). */
  fill: string;
  /** Text and icons on `fill`. */
  onFill: string;
  /** The night-blue summary block on the home screen ("55 -> 5"); `accent` (saffron) numbers sit on it too. */
  hero: string;
  /** The funnel's lighter band on `hero` (round 12-10, A4); the same texts sit on it. */
  heroShape: string;
  /** Main text on `hero`. */
  onHero: string;
  /** Secondary text on `hero`. */
  onHero2: string;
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
  fill: '#1565C0',
  onFill: '#FFFFFF',
  hero: '#1A237E',
  heroShape: '#283593',
  onHero: '#FFFFFF',
  onHero2: '#C5CAE9',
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
  fill: '#1F3A5F',
  onFill: '#FFFFFF',
  hero: '#1F3A5F',
  heroShape: '#28476F',
  onHero: '#FFFCF6',
  onHero2: '#C9D3E0',
};

// B) Iránytű, dark: night-blue ink as the base, paper-coloured text, saffron is the fill under ink text.
// The prototype's translucent lines and soft backgrounds are composited over `surface` (12-05), as in the light set:
// solid colours, the same on every surface, and measurable by the contrast tests.
const iranytuDark: ColorTokens = {
  bg: '#121822',
  surface: '#1A2230',
  surface2: '#222C3C',
  line: '#2E3440',
  lineStrong: '#414750',
  ink: '#F3EEE4',
  ink2: '#C2BBAE',
  ink3: '#9F998D',
  heading: '#F3EEE4',
  accent: '#E8A33D',
  onAccent: '#1B2433',
  accentInk: '#F0C27A',
  accentSoft: '#333132',
  good: '#8FD1AE',
  goodSoft: '#293940',
  warn: '#F2A57E',
  // 8 % instead of the prototype's 13 %: the loan label (warn on warnSoft) keeps 4.5:1 under the stale card's
  // opacity 0.75 too (GrantKindBadge test; 13 % gave 4.26).
  warnSoft: '#2B2C36',
  bad: '#FF9C92',
  // 8 %, as warnSoft: the caption ink3 stays 4.5:1 on an error block (Copilot's error answer; 13 % gave 4.38).
  badSoft: '#2C2C38',
  pro: '#F0C27A',
  fill: '#E8A33D',
  onFill: '#1B2433',
  hero: '#1F3A5F',
  heroShape: '#28476F',
  onHero: '#F3EEE4',
  onHero2: '#C9D3E0',
};

export const TOKEN_SETS: Record<TokenSetName, ColorTokens> = { current, iranytuLight, iranytuDark };

/**
 * The set the app uses. Iránytű dark from the "B) Idővonal" round (Péter 20098 "B, mehet", Marveen 10667, 12-05);
 * before it Iránytű light (Péter 20040). The light set and `current` stay as the rollback: one line here.
 */
export const ACTIVE_TOKEN_SET: TokenSetName = 'iranytuDark';

export const tokens: ColorTokens = TOKEN_SETS[ACTIVE_TOKEN_SET];

// Shape tokens of the Iránytű prototype (16 px cards, 10 px small corners and chips). Not used by any screen yet.
export const IRANYTU_RADIUS = { card: 16, small: 10, chip: 10 } as const;
