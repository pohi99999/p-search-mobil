import { deadlineChangeLine, grantDeadline, reopensLine } from '../grantSchedule';
import { withWindows } from '../withWindows';
import type { GrantWindow } from '../grantWindows';
import { heroDays } from '../deadline';
import { dayBoxColors, dayBoxText } from '../../components/MatchCard';
import { tokens } from '../../config/tokens';
import type { Grant } from '../../types/database';

jest.mock('../supabase', () => ({ supabase: {} }));

// Round 12-10 (C1): GINOP Plusz 2.1.3 closes on 02-02 and opens again on 04-02; the JTF loan opens on 02-01.
const NOW = new Date(2026, 11, 10, 12);
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();
const w = (call_code: string, opens_at: string | null, closes_at: string, amount_min: number | null = null, amount_max: number | null = null): GrantWindow =>
  ({ call_code, label: '', opens_at, closes_at, amount_min, amount_max, checked_on: '2026-12-10' });
const WINDOWS = [
  w('GINOP', at(2026, 12, 1), at(2027, 2, 2), 30_000_000, 100_000_000),
  w('GINOP', at(2027, 4, 2), at(2027, 5, 4)),
  w('JTF', at(2027, 2, 1), at(2027, 10, 31), null, 500_000_000),
  w('BARE', at(2026, 12, 1), at(2027, 1, 15)),
  w('MINONLY', at(2026, 12, 1), at(2027, 1, 15), 5_000_000, null),
];
const grant = (code: string, over: Partial<Grant> = {}) =>
  ({ id: 'g', title: 'T', deadline: at(2027, 5, 4), amount_min: 1, amount_max: 2, source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${code}`, ...over }) as Grant;
const load = (code: string, now = NOW, over?: Partial<Grant>) => withWindows(grant(code, over), WINDOWS, now);

describe('withWindows', () => {
  it('the open window\'s closing is the deadline, with the next opening and the window\'s amounts', () => {
    expect(load('GINOP')).toMatchObject({ deadline: at(2027, 2, 2), opens_at: null, reopens_at: at(2027, 4, 2), amount_min: 30_000_000, amount_max: 100_000_000 });
  });

  it('both amounts come from the window or neither: no old minimum beside its maximum, nor the other way round', () => {
    expect(load('JTF')).toMatchObject({ amount_min: null, amount_max: 500_000_000 });
    expect(load('MINONLY')).toMatchObject({ amount_min: 5_000_000, amount_max: null });
    expect(load('BARE')).toMatchObject({ deadline: at(2027, 1, 15), amount_min: 1, amount_max: 2 });
  });

  it('a call without windows keeps everything; a grant loaded twice forgets the old window', () => {
    expect(load('OTHER')).toMatchObject({ deadline: at(2027, 5, 4), opens_at: null, reopens_at: null, amount_min: 1, by_window: false });
    expect(withWindows({ ...load('JTF'), deadline: at(2027, 5, 4) }, [], NOW)).toMatchObject({ opens_at: null, deadline: at(2027, 5, 4), by_window: false });
  });
});

describe('grantDeadline', () => {
  it('a call that opens later says when, in every place the days would stand', () => {
    const info = grantDeadline(load('JTF'), NOW);
    expect(info.label).toBe('Nyílik: 2027. 02. 01.');
    expect(heroDays(info)).toEqual({ big: 'febr. 1.', small: 'nyílik a beadás' });
    expect(dayBoxText(info)).toEqual({ big: 'febr. 1.', small: 'nyílik', spoken: 'Nyílik: 2027. 02. 01., beadási határidő: 2027. 10. 31.' });
  });

  it('is quiet even when it closes soon after it opens: there is nothing to submit yet', () => {
    const info = grantDeadline({ ...grant('X'), opens_at: at(2026, 12, 15), deadline: at(2026, 12, 20) }, NOW);
    expect([info.tone, dayBoxColors(info).fg]).toEqual(['normal', tokens.ink]);
  });

  it('counts the days from the opening moment on, also on a copy stored before it', () => {
    const stored = load('JTF');
    expect(grantDeadline(stored, new Date(2027, 1, 1, 11, 59)).label).toContain('Nyílik');
    expect(grantDeadline(stored, new Date(2027, 1, 1, 12)).label).toBe('Beadás: 2027. 10. 31. (még 272 nap)');
  });

  it('without windows it is the deadline line as before', () => {
    expect(grantDeadline(load('OTHER'), NOW).label).toBe('Beadás: 2027. 05. 04. (még 145 nap)');
    expect(grantDeadline(null, NOW).label).toBe('Beadási határidő: nincs megadva');
  });
});

it('reopensLine: the next opening while it is ahead', () => {
  expect(reopensLine(load('GINOP'), NOW)).toBe('Újra nyílik: 2027. 04. 02.');
  expect(reopensLine(load('GINOP'), new Date(2027, 3, 3))).toBeNull();
  expect(reopensLine(load('OTHER'), NOW)).toBeNull();
});

describe('deadlineChangeLine', () => {
  const moved = { previous_deadline: at(2026, 12, 15), deadline: at(2027, 1, 31), deadline_changed_at: at(2026, 12, 8) };

  it('says the old and the new day when it moved after the user followed the grant', () => {
    expect(deadlineChangeLine(grant('X', moved), at(2026, 12, 1))).toBe('Módosult határidő: 2026.\u00a012.\u00a015. helyett 2027.\u00a001.\u00a031.');
  });

  it('says nothing to who followed it later, without a change, or when a window gives the deadline', () => {
    expect(deadlineChangeLine(grant('X', moved), at(2026, 12, 9))).toBeNull();
    expect(deadlineChangeLine(grant('X'), at(2026, 12, 1))).toBeNull();
    expect(deadlineChangeLine(load('GINOP', NOW, moved), at(2026, 12, 1))).toBeNull();
  });
});
