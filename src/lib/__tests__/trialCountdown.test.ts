// Feature 1 (Péter 20014): the trial countdown, by the server's trial_ends_at.
import { trialCountdown, trialSettingsLine, TRIAL_ENDED_SHOW_DAYS, TRIAL_SOON_DAYS } from '../trialCountdown';

const H = 60 * 60 * 1000;
const D = 24 * H;
const END = new Date(2026, 11, 19, 15, 30); // 2026. 12. 19. 15:30, local
const at = (msBeforeEnd: number) => END.getTime() - msBeforeEnd;
const trial = { endsAt: END };

describe('trialCountdown', () => {
  it('says nothing without a trial, or after a purchase', () => {
    expect(trialCountdown({ endsAt: null }, false, at(5 * D))).toBeNull();
    expect(trialCountdown(trial, true, at(5 * D))).toBeNull();
    expect(trialCountdown(trial, true, at(-1 * D))).toBeNull();
  });

  it('right after the start: 14 days, calm, the end with its time', () => {
    const c = trialCountdown(trial, false, at(14 * D - 60 * 1000));
    expect(c).toEqual({ state: 'running', daysLeft: 14, soon: false, title: 'Még 14 nap a Pro-próbádból', detail: '2026. 12. 19. 15:30-ig tart.' });
  });

  it('counts started days: 3 days 1 hour left is 4, 2 days 1 hour is 3 and soon', () => {
    expect(trialCountdown(trial, false, at(3 * D + H))).toMatchObject({ daysLeft: 4, soon: false });
    expect(trialCountdown(trial, false, at(2 * D + H))).toMatchObject({ daysLeft: 3, soon: true, title: 'Még 3 nap a Pro-próbádból' });
    expect(TRIAL_SOON_DAYS).toBe(3);
  });

  it('the last 24 hours: "ma véget ér" with the time', () => {
    expect(trialCountdown(trial, false, at(5 * H))).toMatchObject({ state: 'running', daysLeft: 1, soon: true, title: 'Ma véget ér a Pro-próbád', detail: '2026. 12. 19. 15:30-kor ér véget.' });
  });

  it('the last 24 hours ending tomorrow say "holnap", not "ma" (Ellenőr 10542: 10 hours before 02:15 next day)', () => {
    const early = { endsAt: new Date(2026, 11, 6, 2, 15) }; // 2026. 12. 06. 02:15
    const evening = new Date(2026, 11, 5, 16, 15).getTime(); // the day before, 16:15
    expect(trialCountdown(early, false, evening)).toMatchObject({ soon: true, title: 'Holnap véget ér a Pro-próbád', detail: '2026. 12. 06. 02:15-kor ér véget.' });
    // The same end, measured after midnight: today.
    expect(trialCountdown(early, false, new Date(2026, 11, 6, 0, 30).getTime())).toMatchObject({ title: 'Ma véget ér a Pro-próbád' });
    // 23 hours before 15:30 is 16:30 the day before: tomorrow.
    expect(trialCountdown(trial, false, at(23 * H))).toMatchObject({ title: 'Holnap véget ér a Pro-próbád' });
    expect(trialSettingsLine(early, false, evening)).toBe('Holnap véget ér a Pro-próbád (2026. 12. 06. 02:15-kor ér véget). Csomagok és visszaállítás.');
  });

  it('after the end: the "ended" card for 7 days, then nothing', () => {
    expect(trialCountdown(trial, false, at(0))).toMatchObject({ state: 'ended', title: 'Véget ért a Pro-próbád' });
    expect(trialCountdown(trial, false, at(-TRIAL_ENDED_SHOW_DAYS * D))).toMatchObject({ state: 'ended' });
    expect(trialCountdown(trial, false, at(-TRIAL_ENDED_SHOW_DAYS * D - 1))).toBeNull();
  });

  it('a broken date says nothing', () => {
    expect(trialCountdown({ endsAt: new Date('nem dátum') }, false, Date.now())).toBeNull();
  });
});

describe('trialSettingsLine', () => {
  it('while the trial runs the Pro row says how long; otherwise the usual text stays (null)', () => {
    expect(trialSettingsLine(trial, false, at(5 * D))).toBe('Még 5 nap a Pro-próbádból (2026. 12. 19. 15:30-ig tart). Csomagok és visszaállítás.');
    expect(trialSettingsLine(trial, true, at(5 * D))).toBeNull();
    expect(trialSettingsLine(trial, false, at(-D))).toBeNull();
    expect(trialSettingsLine({ endsAt: null }, false, at(5 * D))).toBeNull();
  });
});

describe('a billing state without a trial', () => {
  it('says nothing (loading, or a mock without the field)', () => {
    expect(trialCountdown(undefined, undefined)).toBeNull();
    expect(trialSettingsLine(null, false)).toBeNull();
  });
});
