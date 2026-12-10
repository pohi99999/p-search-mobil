import { act, renderHook } from '../../test-utils/renderHook';
import { callTexts, loadCallTexts, resetCallTextsForTest, useCallTexts } from '../callTexts';
import { fetchCallTexts } from '../eligibilityData';

jest.mock('../eligibilityData', () => ({ fetchCallTexts: jest.fn() }));
const read = fetchCallTexts as jest.Mock;
const A = [{ call_code: 'A' }];

describe('the calls kept for the session', () => {
  beforeEach(() => {
    resetCallTextsForTest();
    read.mockReset();
  });

  it('a failed (empty) read keeps the earlier rules', async () => {
    read.mockResolvedValueOnce(A).mockResolvedValueOnce([]);
    await loadCallTexts();
    await loadCallTexts();
    expect(callTexts()).toEqual(A);
  });

  it('a view opened alone reads them once, and shows them when they come', async () => {
    read.mockResolvedValue(A);
    const first = renderHook(() => useCallTexts());
    await act(async () => {});
    expect(first.result.current).toEqual(A);
    const second = renderHook(() => useCallTexts());
    await act(async () => {});
    expect(second.result.current).toEqual(A);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a database without the table: one try, no loop', async () => {
    read.mockResolvedValue([]);
    const { result } = renderHook(() => useCallTexts());
    await act(async () => {});
    expect(result.current).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
