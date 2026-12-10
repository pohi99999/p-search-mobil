// The colour tokens (src/config/tokens.ts): every set fills every role, the text pairs meet WCAG AA in every set,
// the `current` set is the earlier look kept as the rollback, and the app runs on Iránytű dark ("B) Idővonal",
// Péter 20098, 12-05).
import { appTheme, BRAND_BLUE, themeFor } from '../theme';
import { ACTIVE_TOKEN_SET, TOKEN_SETS, tokens, type ColorTokens } from '../tokens';

type RGBA = [number, number, number, number];
const parse = (color: string): RGBA => {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as RGBA;
  const fn = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(color);
  if (fn) return [+fn[1], +fn[2], +fn[3], fn[4] === undefined ? 1 : +fn[4]];
  throw new Error(`not a colour: ${color}`);
};
/** A see-through colour as it shows over an opaque one. */
const over = (top: string, under: string): RGBA => {
  const [r, g, b, a] = parse(top);
  const [R, G, B] = parse(under);
  return [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1];
};
const lum = ([r, g, b]: RGBA) => {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const contrast = (a: string, b: string) => ratio(parse(a), parse(b));
const ratio = (a: RGBA, b: RGBA) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const ROLES: (keyof ColorTokens)[] = [
  'bg', 'surface', 'surface2', 'line', 'lineStrong', 'ink', 'ink2', 'ink3', 'heading', 'accent', 'onAccent',
  'accentInk', 'accentSoft', 'good', 'goodSoft', 'warn', 'warnSoft', 'bad', 'badSoft', 'pro', 'fill', 'onFill', 'hero', 'heroShape', 'onHero',
  'onHero2',
];

describe('colour tokens', () => {
  it('every set fills exactly the same roles, each with a parseable colour', () => {
    for (const [name, set] of Object.entries(TOKEN_SETS)) {
      expect([name, Object.keys(set).sort()]).toEqual([name, [...ROLES].sort()]);
      for (const r of ROLES) expect(() => parse(set[r])).not.toThrow();
    }
  });

  // Each text role on each surface it can sit on, 4.5:1 (WCAG AA for normal text). The soft backgrounds are
  // see-through in the dark set, so they are measured as they show over the card surface.
  it.each(Object.keys(TOKEN_SETS))('%s: every text pair meets WCAG AA (4.5:1)', (name) => {
    const t = TOKEN_SETS[name as keyof typeof TOKEN_SETS];
    const surfaces = { bg: parse(t.bg), surface: parse(t.surface), surface2: parse(t.surface2) };
    const fails: string[] = [];
    const check = (label: string, fg: RGBA, bg: RGBA) => {
      const r = ratio(fg, bg);
      if (r < 4.5) fails.push(`${label} ${r.toFixed(2)}`);
    };
    for (const role of ['ink', 'ink2', 'ink3', 'heading', 'accentInk', 'pro'] as const)
      for (const [s, bg] of Object.entries(surfaces)) check(`${role} on ${s}`, parse(t[role]), bg);
    check('onAccent on accent', parse(t.onAccent), parse(t.accent));
    check('onFill on fill', parse(t.onFill), parse(t.fill));
    for (const ground of ['hero', 'heroShape'] as const) {
      check(`onHero on ${ground}`, parse(t.onHero), parse(t[ground]));
      check(`onHero2 on ${ground}`, parse(t.onHero2), parse(t[ground]));
    }
    if (name !== 'current') check('accent (the numbers) on hero', parse(t.accent), parse(t.hero));
    // The funnel's numbers are 38 px, large text: 3:1.
    if (name !== 'current') expect(ratio(parse(t.accent), parse(t.heroShape))).toBeGreaterThanOrEqual(3);
    for (const [fg, soft] of [['good', 'goodSoft'], ['warn', 'warnSoft'], ['bad', 'badSoft'], ['accentInk', 'accentSoft']] as const)
      check(`${fg} on ${soft}`, parse(t[fg]), over(t[soft], t.surface));
    for (const role of ['good', 'warn', 'bad'] as const) check(`${role} on surface`, parse(t[role]), surfaces.surface);
    expect(fails).toEqual([]);
  });

  it('the `current` set is the earlier look, kept as the rollback (its theme roles)', () => {
    const c = TOKEN_SETS.current;
    const th = themeFor('current');
    expect(c.accent).toBe('#1565C0');
    expect(c.accentInk).toBe(th.colors.primary);
    expect(c.surface).toBe(th.colors.surface);
    expect(c.ink).toBe(th.colors.onSurface);
    expect(c.line).toBe(th.colors.outlineVariant);
    expect(c.lineStrong).toBe(th.colors.outline);
  });

  it('the app runs on Iránytű dark (Péter 20098, "B) Idővonal"), and the theme follows the tokens', () => {
    expect(ACTIVE_TOKEN_SET).toBe('iranytuDark');
    expect(tokens).toBe(TOKEN_SETS.iranytuDark);
    expect(appTheme.dark).toBe(true);
    expect(BRAND_BLUE).toBe(tokens.accentInk);
    expect(appTheme.colors.primary).toBe(tokens.fill);
    expect(appTheme.colors.onPrimary).toBe(tokens.onFill);
    expect(appTheme.colors.background).toBe(tokens.bg);
    expect(appTheme.colors.surface).toBe(tokens.surface);
    expect(appTheme.colors.onSurface).toBe(tokens.ink);
  });

  it('Iránytű light: white on the primary, the field outline at least 3:1, the light set has no translucent colour', () => {
    const t = TOKEN_SETS.iranytuLight;
    const th = themeFor('iranytuLight');
    expect(contrast(th.colors.onPrimary, th.colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(th.colors.outline, th.colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(th.colors.outline, th.colors.background)).toBeGreaterThanOrEqual(3);
    for (const [k, v] of Object.entries(t)) expect([k, v]).toEqual([k, expect.stringMatching(/^#[0-9A-F]{6}$/i)]);
  });

  it('Iránytű dark: ink on the saffron primary, the field outline at least 3:1, no translucent colour, light theme kept', () => {
    const t = TOKEN_SETS.iranytuDark;
    const th = themeFor('iranytuDark');
    expect(th.dark).toBe(true);
    expect(th.colors.primary).toBe(t.fill);
    expect(contrast(th.colors.onPrimary, th.colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(th.colors.outline, th.colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(th.colors.outline, th.colors.background)).toBeGreaterThanOrEqual(3);
    for (const [k, v] of Object.entries(t)) expect([k, v]).toEqual([k, expect.stringMatching(/^#[0-9A-F]{6}$/i)]);
    // the light set is still a whole theme (the rollback and the later light option)
    expect(themeFor('iranytuLight').dark).toBe(false);
    expect(themeFor('iranytuLight').colors.primary).toBe(TOKEN_SETS.iranytuLight.fill);
  });
});
