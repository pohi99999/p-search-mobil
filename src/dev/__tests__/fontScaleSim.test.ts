import { factorFor, fontScaleFromSearch, installFontScaleSim, scaledTextStyle } from '../fontScaleSim';

describe('dev font-size simulation', () => {
  it('scales the style’s own fontSize and lineHeight, nothing else', () => {
    expect(scaledTextStyle([{ fontSize: 14, lineHeight: 20, padding: 8 }], 1.3)).toEqual({ fontSize: 14 * 1.3, lineHeight: 20 * 1.3 });
    expect(scaledTextStyle({ fontSize: 16 }, 1.3)).toEqual({ fontSize: 16 * 1.3 });
    // a nested text without its own size inherits the (already scaled) parent: no second scaling
    expect(scaledTextStyle({ color: 'red' }, 1.3)).toBeNull();
    expect(scaledTextStyle(undefined, 1.3)).toBeNull();
  });

  it('follows Android: no scaling with allowFontScaling false, capped by maxFontSizeMultiplier', () => {
    expect(factorFor({}, 1.3)).toBe(1.3);
    expect(factorFor({ allowFontScaling: false }, 1.3)).toBe(1);
    expect(factorFor({ maxFontSizeMultiplier: 1.15 }, 1.3)).toBe(1.15);
    expect(factorFor({ maxFontSizeMultiplier: 2 }, 1.3)).toBe(1.3);
    expect(factorFor({ maxFontSizeMultiplier: 0 }, 1.3)).toBe(1.3);
  });

  it('reads only a sane factor from the URL', () => {
    expect(fontScaleFromSearch('?fs=1.3')).toBe(1.3);
    expect(fontScaleFromSearch('?a=1&fs=2')).toBe(2);
    for (const s of ['', '?fs=1', '?fs=0.8', '?fs=3', '?fs=x']) expect(fontScaleFromSearch(s)).toBeNull();
  });

  it('never installs outside a web dev build (Jest runs as native)', () => {
    expect(installFontScaleSim()).toBeNull();
  });
});
