import { heroDays, unbreakableAmount } from '../GrantHero';
import { formatDeadline } from '../../../lib/deadline';

describe('heroDays', () => {
  const now = new Date(2026, 9, 25, 10);
  const at = (y: number, m: number, d: number) => formatDeadline(new Date(y, m, d, 12).toISOString(), now);

  it('says the days left, "ma" on the last day, and "Lejárt" with the date after it', () => {
    expect(heroDays(at(2026, 11, 15))).toEqual({ big: '51', small: 'nap a beadásig' });
    expect(heroDays(at(2026, 9, 25))).toEqual({ big: 'ma', small: 'jár le' });
    expect(heroDays(at(2026, 9, 1))).toEqual({ big: 'Lejárt', small: '2026. 10. 01.' });
  });

  it('has no big number without a deadline (the label says so instead)', () => {
    expect(heroDays(formatDeadline(null, now))).toBeNull();
  });
});

describe('unbreakableAmount', () => {
  it('keeps the digit groups and "Ft" together, so a line breaks only at the dash', () => {
    const shown = unbreakableAmount('10 000 000 Ft - 100 000 000 Ft');
    expect(shown).toBe('10\u00A0000\u00A0000\u00A0Ft - 100\u00A0000\u00A0000\u00A0Ft');
    expect(shown.split(' ')).toEqual(['10\u00A0000\u00A0000\u00A0Ft', '-', '100\u00A0000\u00A0000\u00A0Ft']);
  });
});
