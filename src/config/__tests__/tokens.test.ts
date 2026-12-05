// The colour tokens (src/config/tokens.ts): every set fills every role, the text pairs meet WCAG AA in every set,
// the `current` set is what the theme and the screens use today, and the active set is still `current`
// (this step changes nothing on screen; the switch is the Wednesday round).
import { appTheme, BRAND_BLUE } from '../theme';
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
const ratio = (a: RGBA, b: RGBA) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const ROLES: (keyof ColorTokens)[] = [
  'bg', 'surface', 'surface2', 'line', 'lineStrong', 'ink', 'ink2', 'ink3', 'heading', 'accent', 'onAccent',
  'accentInk', 'accentSoft', 'good', 'goodSoft', 'warn', 'warnSoft', 'bad', 'badSoft', 'pro',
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
    for (const [fg, soft] of [['good', 'goodSoft'], ['warn', 'warnSoft'], ['bad', 'badSoft'], ['accentInk', 'accentSoft']] as const)
      check(`${fg} on ${soft}`, parse(t[fg]), over(t[soft], t.surface));
    for (const role of ['good', 'warn', 'bad'] as const) check(`${role} on surface`, parse(t[role]), surfaces.surface);
    expect(fails).toEqual([]);
  });

  it('the `current` set is the colours the app uses today (theme roles, brand blue)', () => {
    const c = TOKEN_SETS.current;
    expect(c.accent).toBe(BRAND_BLUE);
    expect(c.accentInk).toBe(BRAND_BLUE);
    expect(c.surface).toBe(appTheme.colors.surface);
    expect(c.ink).toBe(appTheme.colors.onSurface);
    expect(c.line).toBe(appTheme.colors.outlineVariant);
    expect(c.lineStrong).toBe(appTheme.colors.outline);
  });

  it('this step changes nothing on screen: the active set is still `current`', () => {
    expect(ACTIVE_TOKEN_SET).toBe('current');
    expect(tokens).toBe(TOKEN_SETS.current);
  });
});
