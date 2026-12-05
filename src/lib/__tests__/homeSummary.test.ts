import { nearestDeadlineDays, shortDay, summaryLine } from '../homeSummary';

const now = new Date(2026, 11, 5, 18, 0);
const at = (d: number) => new Date(2026, 11, 5 + d, 0, 0).toISOString();
const m = (deadline: string | null) => ({ grants: { deadline } }) as any;

describe('homeSummary', () => {
  it('the short Hungarian day, whatever the engine’s locale data', () => {
    expect(shortDay('2026-12-03T09:00:00')).toBe('dec. 3.');
    expect(shortDay('2026-05-21T09:00:00')).toBe('máj. 21.');
    expect(shortDay('nope')).toBeNull();
  });

  it('the nearest open deadline in days; expired and missing ones do not count', () => {
    expect(nearestDeadlineDays([m(at(40)), m(at(9)), m(null), m(at(-3))], now)).toBe(9);
    expect(nearestDeadlineDays([m(at(0))], now)).toBe(0);
    expect(nearestDeadlineDays([m(null), m(at(-1))], now)).toBeNull();
  });

  it('the count sentence uses the open count only when it can be true', () => {
    expect(summaryLine(55, 5)).toBe('55 nyitott kiírásból 5 illik a cégedhez.');
    expect(summaryLine(null, 5)).toBe('5 kiírás illik a cégedhez.');
    expect(summaryLine(3, 5)).toBe('5 kiírás illik a cégedhez.');
  });
});
