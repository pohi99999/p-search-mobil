import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, act } from '../../test-utils/renderHook';
import { useTesterDays } from '../useTesterDays';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('../../utils/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const today = () => new Date().toISOString().split('T')[0];
const run = async (enabled = true) => {
  const { result } = renderHook(() => useTesterDays(enabled));
  const first = result.current;
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { first, result: result.current };
};

describe('useTesterDays', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setItem.mockResolvedValue(undefined);
  });

  it('the first day: null while it is read, then 1, and today is stored', async () => {
    getItem.mockResolvedValue(null);
    expect(await run()).toEqual({ first: null, result: 1 });
    expect(setItem).toHaveBeenCalledWith('@beta_testing_days', JSON.stringify([today()]));
  });

  it('today is counted once', async () => {
    getItem.mockResolvedValue(JSON.stringify(['2026-06-13', '2026-06-14', today()]));
    expect((await run()).result).toBe(3);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('once the 14 days are done it says nothing; the day before it still does', async () => {
    const days = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => `2026-06-${10 + i}`));
    getItem.mockResolvedValue(days(12));
    expect((await run()).result).toBe(13);
    getItem.mockResolvedValue(days(13));
    expect((await run()).result).toBeNull();
  });

  it('a failed read is null, never "0 days"', async () => {
    getItem.mockRejectedValue(new Error('storage'));
    expect((await run()).result).toBeNull();
  });

  it('switched off, it neither reads nor stores', async () => {
    getItem.mockResolvedValue(null);
    expect((await run(false)).result).toBeNull();
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });
});
