// Round 12-09, proposal 7: the office code's client side. The server's rules are tested in office-codes.pglite.mjs.
import { supabase } from '../supabase';
import { OFFICE_CODE_COPY, isPlausibleOfficeCode, loadMyOffice, normaliseOfficeCode, redeemOfficeCode, signUpOfficeCode } from '../officeCode';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn() } }));
const rpc = supabase.rpc as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe('normalising', () => {
  it('keeps letters and digits, upper case, like the server', () => {
    expect(normaliseOfficeCode(' konyv-2026 ')).toBe('KONYV2026');
    expect(normaliseOfficeCode('k o n y v')).toBe('KONYV');
    expect(normaliseOfficeCode('---')).toBe('');
  });

  it('a plausible code is 4 to 32 letters or digits', () => {
    expect(isPlausibleOfficeCode('KON')).toBe(false);
    expect(isPlausibleOfficeCode('KONY')).toBe(true);
    expect(isPlausibleOfficeCode('A'.repeat(33))).toBe(false);
    expect(isPlausibleOfficeCode('ÁRVÍZ')).toBe(false); // accents are dropped: 'RVZ' is too short
  });
});

describe('redeemOfficeCode', () => {
  it('sends the normalised code and passes the office name and trial end through', async () => {
    rpc.mockResolvedValue({ data: { status: 'ok', office_name: 'Teszt Iroda', trial_ends_at: '2027-02-03T10:00:00Z' }, error: null });
    await expect(redeemOfficeCode(' konyv-2026 ')).resolves.toEqual({ status: 'ok', officeName: 'Teszt Iroda', trialEndsAt: '2027-02-03T10:00:00Z' });
    expect(rpc).toHaveBeenCalledWith('redeem_office_code', { p_code: 'KONYV2026' });
  });

  it.each(['invalid_code', 'office_already_set', 'too_many_attempts'])('the server answer %s is the status, with a text to show', async (status) => {
    rpc.mockResolvedValue({ data: { status }, error: null });
    await expect(redeemOfficeCode('KONYV2026')).resolves.toEqual({ status });
    expect(OFFICE_CODE_COPY[status as keyof typeof OFFICE_CODE_COPY]).toBeTruthy();
  });

  it('signed out, a server error, an unknown answer and a thrown call are statuses, never an exception', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not_signed_in' } });
    expect((await redeemOfficeCode('KONYV2026')).status).toBe('signed_out');
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect((await redeemOfficeCode('KONYV2026')).status).toBe('failed');
    rpc.mockResolvedValue({ data: { status: 'something_new' }, error: null });
    expect((await redeemOfficeCode('KONYV2026')).status).toBe('failed');
    rpc.mockRejectedValue(new Error('offline'));
    expect((await redeemOfficeCode('KONYV2026')).status).toBe('failed');
  });

  it('the copy has no em dash (outgoing-copy rule)', () => {
    for (const text of Object.values(OFFICE_CODE_COPY)) expect(text).not.toMatch(/—/);
  });
});

describe('loadMyOffice', () => {
  it('the office, or null when not linked; a read error throws', async () => {
    rpc.mockResolvedValue({ data: [{ name: 'Teszt Iroda', joined_at: '2026-12-09T08:00:00Z' }], error: null });
    await expect(loadMyOffice()).resolves.toEqual({ name: 'Teszt Iroda', joinedAt: '2026-12-09T08:00:00Z' });
    expect(rpc).toHaveBeenCalledWith('get_my_office');
    rpc.mockResolvedValue({ data: [], error: null });
    await expect(loadMyOffice()).resolves.toBeNull();
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(loadMyOffice()).rejects.toThrow('boom');
  });
});

describe('signUpOfficeCode', () => {
  it('the code from the sign-up metadata, normalised; nothing when absent or not plausible', () => {
    expect(signUpOfficeCode({ office_code: 'konyv-2026' })).toBe('KONYV2026');
    expect(signUpOfficeCode({ office_code: 'ab' })).toBeNull();
    expect(signUpOfficeCode({ office_code: 42 })).toBeNull();
    expect(signUpOfficeCode({})).toBeNull();
    expect(signUpOfficeCode(null)).toBeNull();
  });
});
