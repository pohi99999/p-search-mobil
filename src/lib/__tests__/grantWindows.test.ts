import { readFileSync } from 'fs';
import { join } from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { callCodeOf, fetchGrantWindows, submissionState, WINDOWS_KEY, type GrantWindow } from '../grantWindows';

const mockSelect = jest.fn();
jest.mock('../supabase', () => ({ supabase: { from: jest.fn(() => ({ select: (...a: unknown[]) => mockSelect(...a) })) } }));

const link = (code: string) => `https://www.palyazat.gov.hu/palyazatok/redirect?program=Sz%C3%A9chenyi%20Terv%20Plusz&op=X&code=${encodeURIComponent(code)}`;
const w = (call_code: string, label: string, opens_at: string | null, closes_at: string): GrantWindow => ({
  call_code, label, opens_at, closes_at, amount_min: 30_000_000, amount_max: 100_000_000, checked_on: '2026-12-10',
});
const GINOP = 'GINOP_PLUSZ-2.1.3-24';
const JTF = 'KEHOP_PLUSZ-5.1.0-26';
const BAY = '2025-1.1.1-BAY_VOUCHER';
const WINDOWS = [
  w(GINOP, '5. szakasz', '2027-04-02T07:00:00Z', '2027-05-04T10:00:00Z'),
  w(GINOP, '3. szakasz', '2025-09-09T07:00:00Z', '2025-09-23T10:00:00Z'),
  w(GINOP, '4. szakasz', '2026-12-01T08:00:00Z', '2027-02-02T11:00:00Z'),
  w(JTF, 'folyamatos', '2027-01-31T23:00:00Z', '2027-10-31T22:59:59Z'),
  w(BAY, '2. értékelési határnap', null, '2027-03-11T15:00:00Z'),
  w(BAY, '1. értékelési határnap', null, '2026-12-02T22:59:59Z'),
];
const NOW = new Date('2026-12-10T12:00:00Z');
const grant = (code: string, over: object = {}) => ({ source_url: link(code), deadline: '2027-05-03T22:00:00Z', ...over });
const at = (code: string, now: Date | string, over?: object) => {
  const { state, opensAt, closesAt, nextOpensAt, window } = submissionState(grant(code, over), WINDOWS, new Date(now));
  return { state, opensAt, closesAt, nextOpensAt, label: window?.label ?? null };
};
const ONE_DEADLINE = { state: 'open', opensAt: null, closesAt: '2027-05-03T22:00:00Z', nextOpensAt: null, label: null };

describe('callCodeOf', () => {
  it('reads the decoded code from the loader\'s links only', () => {
    expect(callCodeOf(link('DIMOP_PLUSZ-1.2.3/A-24'))).toBe('DIMOP_PLUSZ-1.2.3/A-24');
    expect(callCodeOf(link(BAY))).toBe(BAY);
    for (const other of [null, undefined, '', 'https://kavosz.hu/hitel?code=GINOP_PLUSZ-2.1.3-24', 'https://www.palyazat.gov.hu/palyazatok/redirect?program=x', 'https://www.palyazat.gov.hu/palyazatok/redirect?code=%E0%A4%A']) {
      expect(callCodeOf(other)).toBeNull();
    }
  });
});

describe('submissionState', () => {
  it('the open window closes first, and the next one is named', () => {
    expect(at(GINOP, NOW)).toEqual({ state: 'open', opensAt: null, closesAt: '2027-02-02T11:00:00Z', nextOpensAt: '2027-04-02T07:00:00Z', label: '4. szakasz' });
  });

  it('between two windows the call opens later; in the last one nothing comes after it', () => {
    expect(at(GINOP, '2027-02-02T11:00:01Z')).toEqual({ state: 'opens_later', opensAt: '2027-04-02T07:00:00Z', closesAt: '2027-05-04T10:00:00Z', nextOpensAt: null, label: '5. szakasz' });
    expect(at(GINOP, '2027-04-02T07:00:00Z')).toEqual({ state: 'open', opensAt: null, closesAt: '2027-05-04T10:00:00Z', nextOpensAt: null, label: '5. szakasz' });
  });

  it('a window is still open in the moment it closes', () => {
    expect(at(GINOP, '2027-02-02T11:00:00Z')).toMatchObject({ state: 'open', closesAt: '2027-02-02T11:00:00Z', label: '4. szakasz' });
  });

  it('of several later windows the one that opens first is named', () => {
    expect(at(GINOP, '2026-11-30T12:00:00Z')).toEqual({ state: 'opens_later', opensAt: '2026-12-01T08:00:00Z', closesAt: '2027-02-02T11:00:00Z', nextOpensAt: null, label: '4. szakasz' });
    expect(at(GINOP, '2025-09-10T00:00:00Z')).toMatchObject({ label: '3. szakasz', nextOpensAt: '2026-12-01T08:00:00Z' });
    // The one that opens first may close last.
    const long = [w(GINOP, 'rövid', '2027-04-02T07:00:00Z', '2027-05-04T10:00:00Z'), w(GINOP, 'hosszú', '2027-03-01T08:00:00Z', '2027-12-31T10:00:00Z')];
    expect(submissionState(grant(GINOP), long, NOW).window?.label).toBe('hosszú');
  });

  it('a call before its first window opens later, and is open from that moment', () => {
    expect(at(JTF, NOW).state).toBe('opens_later');
    expect(at(JTF, NOW).opensAt).toBe('2027-01-31T23:00:00Z');
    expect(at(JTF, '2027-01-31T23:00:00Z').state).toBe('open');
  });

  it('an unknown opening day counts as open, with the first closing still ahead', () => {
    expect(at(BAY, NOW)).toEqual({ state: 'open', opensAt: null, closesAt: '2027-03-11T15:00:00Z', nextOpensAt: null, label: '2. értékelési határnap' });
    expect(at(BAY, '2026-12-01T00:00:00Z').label).toBe('1. értékelési határnap');
  });

  it('the one deadline stays: no window, every window passed, or no code in the link', () => {
    expect(at('GINOP_PLUSZ-9.9.9-24', NOW)).toEqual(ONE_DEADLINE);
    expect(at(GINOP, '2027-05-04T10:00:01Z')).toEqual(ONE_DEADLINE);
    expect(at(GINOP, NOW, { source_url: null })).toEqual(ONE_DEADLINE);
  });

  it('a deadline the source moved after the text was read puts the hand-kept windows aside', () => {
    expect(at(GINOP, NOW, { deadline_changed_at: '2026-12-12T05:24:00Z' })).toEqual(ONE_DEADLINE);
    expect(at(GINOP, NOW, { deadline_changed_at: '2026-12-09T05:24:00Z' }).label).toBe('4. szakasz');
  });
});

describe('fetchGrantWindows', () => {
  const answers = (data: unknown) => mockSelect.mockResolvedValueOnce({ data, error: null });
  const FAILURES: [string, () => void][] = [
    ['the server answers with an error', () => mockSelect.mockResolvedValueOnce({ data: null, error: { code: 'PGRST205' } })],
    ['the network is down', () => mockSelect.mockRejectedValueOnce(new Error('network'))],
  ];
  beforeEach(() => AsyncStorage.clear());

  it.each(FAILURES)('nothing was ever read, and %s: none', async (_name, fail) => {
    fail();
    await expect(fetchGrantWindows()).resolves.toEqual([]);
  });

  it.each(FAILURES)('%s after a good read: the windows of that read, so the deadline does not jump to the last one', async (_name, fail) => {
    answers(WINDOWS);
    await expect(fetchGrantWindows()).resolves.toEqual(WINDOWS);
    fail();
    const kept = await fetchGrantWindows();
    expect(submissionState(grant(GINOP), kept, NOW).closesAt).toBe('2027-02-02T11:00:00Z');
    expect(submissionState(grant(GINOP), [], NOW).closesAt).toBe('2027-05-03T22:00:00Z');
  });

  it('a newer good read takes the place of the kept one, an empty one too', async () => {
    answers(WINDOWS);
    await fetchGrantWindows();
    answers([]);
    await fetchGrantWindows();
    FAILURES[0][1]();
    await expect(fetchGrantWindows()).resolves.toEqual([]);
  });

  it.each(['not json', '{"a":1}', '[null,{"call_code":"X"}]'])('what is kept is broken (%s): none', async (raw) => {
    await AsyncStorage.setItem(WINDOWS_KEY, raw);
    FAILURES[1][1]();
    await expect(fetchGrantWindows()).resolves.toEqual([]);
  });

  it('a device that cannot store gives the rows all the same', async () => {
    const set = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
    answers(WINDOWS);
    await expect(fetchGrantWindows()).resolves.toEqual(WINDOWS);
    set.mockRestore();
  });
});

it('the server has the same rule file', () => {
  const root = join(__dirname, '..', '..', '..');
  expect(readFileSync(join(root, 'supabase/functions/_shared/submission-window.ts'), 'utf8')).toBe(readFileSync(join(root, 'src/lib/submissionWindow.ts'), 'utf8'));
});
