// The grant named in the chat's header (A5). Three changes of the hook passed the whole suite (Ellenőr 11617).
import { renderHook, act } from '../../test-utils/renderHook';
import { useMatchGrant } from '../useMatchGrant';

const mockAnswers: Record<string, (grant: unknown) => void> = {};
jest.mock('../../utils/logger', () => ({ logger: { warn: jest.fn() } }));
jest.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: (_column: string, id: string) => ({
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

describe('useMatchGrant', () => {
  it('another match: the former title goes at once, it does not stand there while the new one loads', async () => {
    const { result, rerender } = open('a');
    await answer('a', 'Első kiírás');
    expect(result.current).toEqual({ title: 'Első kiírás', deadline: null });
    rerender('b');
    expect(result.current).toBeNull();
    await answer('b', 'Második kiírás');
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
});
