import { groupHeaderFor, shortAmount, timelineGroup, TIMELINE_LABELS } from '../timeline';

const now = new Date(2026, 11, 5, 18, 0);
const m = (d: number | null) => ({ grants: { deadline: d === null ? null : new Date(2026, 11, 5 + d).toISOString() } }) as any;

describe('timeline groups', () => {
  it('30 days and under is urgent, up to 90 is "1-3 months", beyond is later', () => {
    expect([0, 9, 30, 31, 90, 91, 207].map((d) => timelineGroup(m(d), now))).toEqual(['urgent', 'urgent', 'urgent', 'months', 'months', 'later', 'later']);
    expect(timelineGroup(m(null), now)).toBe('none');
    expect(timelineGroup(m(-1), now)).toBe('expired');
  });

  it('a header only where a group starts', () => {
    const list = [m(9), m(30), m(45), m(70), m(207), m(null)];
    expect(list.map((x, i) => groupHeaderFor(x, list[i - 1], now))).toEqual(['urgent', null, 'months', null, 'later', 'none']);
  });

  it('the surely excluded ones are one group at the end, whatever their deadline is', () => {
    const out = (d: number | null) => ({ ...m(d), exclusion_reason: 'Kizáró ok: cégméret' });
    const list = [m(9), m(null), out(0), out(45), out(null)];
    expect(list.map((x, i) => groupHeaderFor(x, list[i - 1], now))).toEqual(['urgent', 'none', 'excluded', null, null]);
  });

  it('the labels (no em dash in the copy)', () => {
    expect(TIMELINE_LABELS.urgent).toBe('Sürgős · 30 napon belül');
    for (const l of Object.values(TIMELINE_LABELS)) expect(l).not.toMatch(/—/);
  });
});

describe('shortAmount', () => {
  const t = (a: number | null, b: number | null) => shortAmount(a, b)?.text ?? null;
  it('a range in one unit', () => {
    expect(t(5_000_000, 25_000_000)).toBe('5–25 M Ft');
    expect(t(2_500_000, 10_000_000)).toBe('2,5–10 M Ft');
    expect(shortAmount(5_000_000, 25_000_000)?.spoken).toBe('5–25 millió forint');
  });
  it('a range across units', () => {
    expect(t(500_000, 5_000_000)).toBe('500 ezer Ft – 5 M Ft');
  });
  it('one side only, or equal', () => {
    expect(t(null, 150_000_000)).toBe('max. 150 M Ft');
    expect(t(1, 150_000_000)).toBe('max. 150 M Ft'); // the 1 Ft placeholder is not a minimum
    expect(t(5_000_000, null)).toBe('min. 5 M Ft');
    expect(t(3_000_000, 3_000_000)).toBe('3 M Ft');
  });
  it('a programme budget is said to be one, never a per-company maximum', () => {
    expect(t(null, 138_937_500_000)).toBe('keret 138,9 Mrd Ft');
    expect(t(1, 138_937_500_000)).toBe('keret 138,9 Mrd Ft');
  });
  it('nothing usable: null', () => {
    expect(t(null, null)).toBeNull();
    expect(t(1, null)).toBeNull();
    expect(t(0, 0)).toBeNull();
  });
});
