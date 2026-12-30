import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ProfileProvider, useProfile, clearProfileCache } from './ProfileContext';
import { supabase } from '../lib/supabase';
import { logger } from '../utils/logger';

jest.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
    },
    from: jest.fn(),
  },
}));

jest.mock('../utils/logger', () => ({
  logger: {
    error: jest.fn(),
  },
}));

describe('ProfileContext', () => {
  let mockUnsubscribe: jest.Mock;
  let mockOnAuthStateChange: jest.Mock;
  let mockGetSession: jest.Mock;
  let mockFrom: jest.Mock;
  let mockSelect: jest.Mock;
  let mockEq: jest.Mock;
  let mockMaybeSingle: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    clearProfileCache();
    mockUnsubscribe = jest.fn();

    mockOnAuthStateChange = supabase.auth.onAuthStateChange as jest.Mock;
    mockOnAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: mockUnsubscribe } }
    });

    mockGetSession = supabase.auth.getSession as jest.Mock;

    mockMaybeSingle = jest.fn();
    mockEq = jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue({ maybeSingle: mockMaybeSingle }) });
    mockSelect = jest.fn().mockReturnValue({ eq: mockEq });
    mockFrom = supabase.from as jest.Mock;
    mockFrom.mockReturnValue({ select: mockSelect });
  });

  const renderProvider = async () => {
    let contextValue: any;
    const TestComponent = () => {
      contextValue = useProfile();
      return null;
    };

    let root: renderer.ReactTestRenderer;
    await act(async () => {
      root = renderer.create(
        <ProfileProvider>
          <TestComponent />
        </ProfileProvider>
      );
    });

    return { root: root!, getContext: () => contextValue };
  };

  it('sets profile to null if no session', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    const { getContext } = await renderProvider();

    expect(mockGetSession).toHaveBeenCalled();
    expect(getContext().profile).toBeNull();
    expect(getContext().loading).toBe(false);
  });

  it('fetches profile successfully if session exists', async () => {
    const mockProfile = { id: 'profile-123', company_name: 'Test Co' };
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-123' } } }
    });
    mockMaybeSingle.mockResolvedValue({ data: mockProfile, error: null });

    const { getContext } = await renderProvider();

    expect(mockGetSession).toHaveBeenCalled();
    expect(mockFrom).toHaveBeenCalledWith('business_profiles');
    expect(mockSelect).toHaveBeenCalledWith('*');
    expect(mockEq).toHaveBeenCalledWith('user_id', 'user-123');

    expect(getContext().profile).toEqual(mockProfile);
    expect(getContext().loading).toBe(false);
  });

  it('sets profile to null if no profile exists for user', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-123' } } }
    });
    // maybeSingle(): no row is data null without an error
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    const { getContext } = await renderProvider();

    expect(getContext().profile).toBeNull();
    expect(getContext().loading).toBe(false);
    expect(logger.error).not.toHaveBeenCalled();
  });
  it("returns cached profile if already fetched", async () => {
    const mockProfile = { id: "profile-cached", company_name: "Cached Co" };
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "user-123" } } }
    });
    mockMaybeSingle.mockResolvedValue({ data: mockProfile, error: null });

    const { root } = await renderProvider();

    mockGetSession.mockClear();

    await act(async () => {
      root.unmount();
    });

    const { getContext: getContextSecond } = await renderProvider();

    expect(mockGetSession).not.toHaveBeenCalled();
    expect(getContextSecond().profile).toEqual(mockProfile);
    expect(getContextSecond().loading).toBe(false);
  });
  it("awaits existing fetch promise if concurrent fetch requested", async () => {
    const mockProfile = { id: "profile-concurrent", company_name: "Concurrent Co" };
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "user-123" } } }
    });

    let resolveMockSingle: any;
    const mockMaybeSinglePromise = new Promise((resolve) => {
      resolveMockSingle = resolve;
    });
    mockMaybeSingle.mockReturnValue(mockMaybeSinglePromise);

    const { getContext } = await renderProvider(); // This starts the first fetch

    mockGetSession.mockClear();
    mockFrom.mockClear();

    // While the first fetch is in progress, render a second provider or trigger another fetch somehow.
    // The easiest way is to unmount and remount very fast, or just call refreshProfile if it didn`t forceRefresh.
    // Wait, refreshProfile forces refresh. But the second mount doesn`t force refresh!

    let getContextSecond: any;
    const TestComponent = () => {
      getContextSecond = useProfile();
      return null;
    };

    await act(async () => {
      renderer.create(
        <ProfileProvider>
          <TestComponent />
        </ProfileProvider>
      );
    });

    // Neither should have completed yet
    expect(getContext().loading).toBe(true);
    expect(getContextSecond.loading).toBe(true);

    // The second render shouldn`t have triggered another from() call because fetchPromise is pending
    expect(mockFrom).not.toHaveBeenCalled();

    // Resolve the single query
    await act(async () => {
      resolveMockSingle({ data: mockProfile, error: null });
    });

    // Both should now be populated and no longer loading
    expect(getContext().profile).toEqual(mockProfile);
    expect(getContextSecond.profile).toEqual(mockProfile);
    expect(getContext().loading).toBe(false);
    expect(getContextSecond.loading).toBe(false);
  });



  it('logs error if fetching profile fails', async () => {
    const dbError = { code: 'OTHER_ERR', message: 'DB Error' };
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-123' } } }
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: dbError });

    const { getContext } = await renderProvider();

    expect(logger.error).toHaveBeenCalledWith('Error fetching profile in ProfileContext:', dbError);
    expect(getContext().profile).toBeNull();
    expect(getContext().loading).toBe(false);
  });

  // Round 4 P1-1: a failed read used to overwrite the profile with null and count as fetched, for the whole session.
  it('a failed refresh keeps the profile it had', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'user-123' } } } });
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v1' }, error: null });
    const { getContext } = await renderProvider();
    expect(getContext().profile).toEqual({ id: 'profile-v1' });

    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
    await act(async () => {
      await getContext().refreshProfile();
    });

    expect(getContext().profile).toEqual({ id: 'profile-v1' });
    expect(getContext().loading).toBe(false);
  });

  // Round 2026-12-30 (Marveen 15144): a failed read gave a null profile with no sign of the failure, and the grant
  // page took it for an account without a company (and offered Pro to one with a plan).
  describe('says when the read failed', () => {
    const signedIn = () => mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'user-123' } } } });

    it('an error from the database, and a thrown one: failed, with no profile', async () => {
      signedIn();
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
      const first = await renderProvider();
      expect([first.getContext().profile, first.getContext().loading, first.getContext().failed]).toEqual([null, false, true]);

      clearProfileCache();
      mockMaybeSingle.mockRejectedValueOnce(new Error('Database exception'));
      const second = await renderProvider();
      expect([second.getContext().profile, second.getContext().loading, second.getContext().failed]).toEqual([null, false, true]);
    });

    it('a good read, an account without a company, and no session: not failed', async () => {
      signedIn();
      mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v1' }, error: null });
      expect((await renderProvider()).getContext().failed).toBe(false);

      clearProfileCache();
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
      const none = await renderProvider();
      expect([none.getContext().profile, none.getContext().failed]).toEqual([null, false]);

      clearProfileCache();
      mockGetSession.mockResolvedValue({ data: { session: null } });
      const out = await renderProvider();
      expect([out.getContext().profile, out.getContext().failed]).toEqual([null, false]);
    });

    it('reading again after a failure: failed is gone with the profile there, and back if the read fails again', async () => {
      signedIn();
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
      const { getContext } = await renderProvider();
      expect(getContext().failed).toBe(true);

      mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v1' }, error: null });
      await act(async () => { await getContext().refreshProfile(); });
      expect([getContext().profile, getContext().failed]).toEqual([{ id: 'profile-v1' }, false]);

      // the profile it had stays, and the failure is still said
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
      await act(async () => { await getContext().refreshProfile(); });
      expect([getContext().profile, getContext().failed]).toEqual([{ id: 'profile-v1' }, true]);
    });

    it('a second reader waiting for the same failed read hears of it too', async () => {
      signedIn();
      let fail: (v: unknown) => void = () => undefined;
      mockMaybeSingle.mockReturnValueOnce(new Promise((resolve) => { fail = resolve; }));
      const seen: any[] = [];
      const Reader = ({ n }: { n: number }) => { seen[n] = useProfile(); return null; };
      await act(async () => {
        renderer.create(<ProfileProvider><Reader n={0} /></ProfileProvider>);
        renderer.create(<ProfileProvider><Reader n={1} /></ProfileProvider>);
      });
      await act(async () => { fail({ data: null, error: { message: 'Network request failed' } }); });
      expect(mockMaybeSingle).toHaveBeenCalledTimes(1);
      expect(seen.map((c) => [c.profile, c.loading, c.failed])).toEqual([[null, false, true], [null, false, true]]);
    });

    it('a profile set by hand (a saved company, a sign-out) is not a failed read', async () => {
      signedIn();
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
      const { getContext } = await renderProvider();
      expect(getContext().failed).toBe(true);
      await act(async () => { getContext().setProfile({ id: 'saved' } as any); });
      expect([getContext().profile, getContext().failed]).toEqual([{ id: 'saved' }, false]);
    });
  });

  it('a failed first read is not cached: the next provider reads again and gets the profile', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'user-123' } } } });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'Network request failed' } });
    await renderProvider();

    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v1' }, error: null });
    const { getContext } = await renderProvider();

    expect(mockMaybeSingle).toHaveBeenCalledTimes(2);
    expect(getContext().profile).toEqual({ id: 'profile-v1' });
  });

  it('logs error if the database query throws an exception', async () => {
    const unexpectedError = new Error('Database exception');
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-123' } } }
    });
    mockMaybeSingle.mockRejectedValue(unexpectedError);

    await renderProvider();

    expect(logger.error).toHaveBeenCalledWith('Unexpected error fetching profile in ProfileContext:', unexpectedError);
  });

  it('logs unexpected errors', async () => {
    const unexpectedError = new Error('Unexpected');
    mockGetSession.mockRejectedValue(unexpectedError);

    const { getContext } = await renderProvider();

    expect(logger.error).toHaveBeenCalledWith('Unexpected error fetching profile in ProfileContext:', unexpectedError);
    expect(getContext().profile).toBeNull();
    expect(getContext().loading).toBe(false);
  });

  it('subscribes to auth state changes and updates profile accordingly', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    let authCallback: any;
    mockOnAuthStateChange.mockImplementation((callback) => {
      authCallback = callback;
      return { data: { subscription: { unsubscribe: mockUnsubscribe } } };
    });

    const { getContext, root } = await renderProvider();

    // Initially no profile
    expect(getContext().profile).toBeNull();

    // Trigger auth change with a user session
    // `fetchProfile` inside `authCallback` calls `getSession` so we need to mock it again
    mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'user-456' } } } });
    const mockProfile = { id: 'profile-456' };
    mockMaybeSingle.mockResolvedValue({ data: mockProfile, error: null });

    await act(async () => {
      authCallback('SIGNED_IN', { user: { id: 'user-456' } });
    });

    expect(getContext().profile).toEqual(mockProfile);

    // Trigger auth change with no session (sign out)
    await act(async () => {
      authCallback('SIGNED_OUT', null);
    });

    expect(getContext().profile).toBeNull();

    await act(async () => {
      root.unmount();
    });
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('refreshProfile function correctly fetches data again', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'user-123' } } }
    });

    // First fetch returns one profile
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v1' }, error: null });

    const { getContext } = await renderProvider();
    expect(getContext().profile).toEqual({ id: 'profile-v1' });

    // Second fetch (via refreshProfile) returns updated profile
    mockMaybeSingle.mockResolvedValueOnce({ data: { id: 'profile-v2' }, error: null });

    await act(async () => {
      await getContext().refreshProfile();
    });

    expect(getContext().profile).toEqual({ id: 'profile-v2' });
  });

  it('setProfile updates profile directly', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });

    const { getContext } = await renderProvider();
    expect(getContext().profile).toBeNull();

    const mockProfile = { id: 'profile-new', company_name: 'New Co' } as any;

    await act(async () => {
      getContext().setProfile(mockProfile);
    });

    expect(getContext().profile).toEqual(mockProfile);
  });

  // useHomeData's load depends on it: a new function on every render would load the list again and again.
  it('setProfile stays the same function after a change', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const { getContext } = await renderProvider();
    const before = getContext().setProfile;
    await act(async () => {
      before({ id: 'p' } as any);
    });
    expect(getContext().setProfile).toBe(before);
  });
});
