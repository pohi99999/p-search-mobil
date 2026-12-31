// The grant named in the chat's header (A5). Three changes of the hook passed the whole suite (Ellenőr 11617).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, act } from '../../test-utils/renderHook';
import { useMatchGrant } from '../useMatchGrant';

const CALL = 'GINOP_PLUSZ-2.1.3-24';
const DAY = 864e5;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const mockWindows = jest.fn();
const mockAnswers: Record<string, (grant: unknown) => void> = {};
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn() } }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table: string) => (table === 'grant_windows' ? { select: () => mockWindows() } : { select: () => ({ eq: (_column: string, id: string) => ({
      single: () => new Promise((resolve) => { mockAnswers[id] = (grants) => resolve({ data: { grants }, error: null }); }),
    }) }) }),
  },
}));

const answer = (id: string, title: string) => act(async () => { mockAnswers[id]({ title, deadline: null }); });
const open = (first: string) => {
  const hook = renderHook((id: string | undefined) => useMatchGrant(id ?? null));
  hook.rerender(first);
  return hook;
};

beforeEach(async () => {
  await AsyncStorage.clear();
  mockWindows.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('useMatchGrant', () => {
  it('another match: the former title goes at once, it does not stand there while the new one loads', async () => {
    const { result, rerender } = open('a');
    await answer('a', 'Első kiírás');
    expect(result.current).toMatchObject({ title: 'Első kiírás', deadline: null });
    rerender('b');
    expect(result.current).toBeNull();
    await answer('b', ' Második kiírás ');
    expect(result.current?.title).toBe('Második kiírás');
  });

  it('a late answer about the former match does not replace the one on the screen', async () => {
    const { result, rerender } = open('a');
    rerender('b');
    await answer('b', 'Második kiírás');
    await answer('a', 'Első kiírás');
    expect(result.current?.title).toBe('Második kiírás');
  });

  it('a title of spaces only is no title: the header keeps its general line', async () => {
    const { result } = open('a');
    await answer('a', '   ');
    expect(result.current).toBeNull();
  });

  describe('the closing that counts now, as on the details', () => {
    const window = (opens: number, closes: number) => ({ call_code: CALL, label: '', opens_at: at(opens), closes_at: at(closes), amount_min: null, amount_max: null, checked_on: at(0).slice(0, 10) });
    // the loaded row keeps the last window's closing
    const call = { title: 'Technológiai fejlesztés', deadline: at(137), source_url: `https://www.palyazat.gov.hu/palyazatok/redirect?op=X&code=${CALL}` };
    const read = async (windows: unknown) => {
      mockWindows.mockResolvedValue(windows);
      const { result } = open('a');
      await act(async () => { mockAnswers.a(call); });
      return result.current;
    };

    it('the open window, not the last one', async () => {
      const windows = [window(105, 137), window(-17, 46)];
      const grant = await read({ data: windows, error: null });
      expect(grant?.deadline).toBe(windows[1].closes_at);
      expect(grant?.opens_at).toBeNull();
    });

    it('a call that opens later carries its opening day', async () => {
      const windows = [window(40, 137)];
      expect((await read({ data: windows, error: null }))?.opens_at).toBe(windows[0].opens_at);
    });

    it('windows that could never be read leave the one deadline, and the grant is still named', async () => {
      expect(await read({ data: null, error: { code: 'PGRST205' } })).toMatchObject({ title: call.title, deadline: call.deadline });
    });

    it('nothing is shown before the windows arrived: the wrong day does not flash', async () => {
      let give!: (v: unknown) => void;
      mockWindows.mockReturnValue(new Promise((resolve) => { give = resolve; }));
      const { result } = open('a');
      await act(async () => { mockAnswers.a(call); });
      expect(result.current).toBeNull();
      await act(async () => { give({ data: [window(-17, 46)], error: null }); });
      expect(result.current?.title).toBe(call.title);
    });
  });
});
