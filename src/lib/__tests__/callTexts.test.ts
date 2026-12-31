import { act, renderHook as mount } from '../../test-utils/renderHook';
import { callTexts, loadCallTexts, resetCallTextsForTest, useCallTexts, useCallTextsFailed } from '../callTexts';
import { fetchCallTexts } from '../eligibilityData';

jest.mock('../eligibilityData', () => ({ fetchCallTexts: jest.fn() }));
const read = fetchCallTexts as jest.Mock;
const A = [{ call_code: 'A' }];
// A view left open would read the rules again in the next test.
const open: (() => void)[] = [];
const renderHook = <T,>(hook: () => T) => {
  const view = mount(hook);
  open.push(view.unmount);
  return view;
};

describe('the calls kept for the session', () => {
  beforeEach(() => {
    resetCallTextsForTest();
    read.mockReset();
  });
  afterEach(() => act(() => open.splice(0).forEach((unmount) => unmount())));

  it.each([['failed', null], ['empty', []]])('a %s read keeps the earlier rules, and they still count as read', async (_name, answer) => {
    const { result } = renderHook(() => useCallTextsFailed());
    read.mockResolvedValueOnce(A).mockResolvedValueOnce(answer);
    await act(loadCallTexts);
    await act(loadCallTexts);
    expect(callTexts()).toEqual(A);
    expect(result.current).toBe(false);
  });

  it('says that there are no rules because the read failed, until they are read', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(A);
    const { result } = renderHook(() => ({ calls: useCallTexts(), failed: useCallTextsFailed() }));
    expect(result.current.failed).toBe(false);
    await act(async () => {});
    expect(result.current).toEqual({ calls: [], failed: true });
    expect(read).toHaveBeenCalledTimes(1);
    await act(loadCallTexts);
    expect(result.current.failed).toBe(true);
    await act(loadCallTexts);
    expect(result.current).toEqual({ calls: A, failed: false });
  });

  it('an answer without rules is not a failure', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce([]);
    const { result } = renderHook(() => useCallTextsFailed());
    await act(loadCallTexts);
    expect(result.current).toBe(true);
    await act(loadCallTexts);
    expect(result.current).toBe(false);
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
