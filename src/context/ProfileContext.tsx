import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { BusinessProfile } from '../types/database';
import { logger } from '../utils/logger';

let cachedProfile: BusinessProfile | null = null;
let hasFetched = false;
let fetchPromise: Promise<void> | null = null;
// Whether the last read failed. A failed read leaves the profile as it was (null on a first read), so without this an
// account whose company could not be read looks like one without a company.
let lastReadFailed = false;

// Only to be used in tests
export const clearProfileCache = () => {
  cachedProfile = null;
  hasFetched = false;
  fetchPromise = null;
  lastReadFailed = false;
};


interface ProfileContextType {
  profile: BusinessProfile | null;
  loading: boolean;
  /** The last read of the profile failed: a null profile then does not say that the account has no company. */
  failed: boolean;
  refreshProfile: () => Promise<void>;
  setProfile: (profile: BusinessProfile | null) => void;
}

const ProfileContext = createContext<ProfileContextType>({
  profile: null,
  loading: true,
  failed: false,
  refreshProfile: async () => {},
  setProfile: () => {},
});

export const useProfile = () => useContext(ProfileContext);

export const ProfileProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [profile, setProfileState] = useState<BusinessProfile | null>(cachedProfile);
  const [failed, setFailed] = useState(false);

  const setProfile = useCallback((newProfile: BusinessProfile | null) => {
    cachedProfile = newProfile;
    hasFetched = true;
    lastReadFailed = false;
    setProfileState(newProfile);
    setFailed(false);
  }, []);
  const [loading, setLoading] = useState(true);

  const fetchProfile = async (forceRefresh = false, userId?: string) => {
    if (hasFetched && !forceRefresh) {
      setProfileState(cachedProfile);
      setFailed(false);
      setLoading(false);
      return;
    }

    if (fetchPromise && !forceRefresh) {
      setLoading(true);
      await fetchPromise;
      setProfileState(cachedProfile);
      setFailed(lastReadFailed);
      setLoading(false);
      return;
    }

    setLoading(true);

    fetchPromise = (async () => {
      let failed = false;
      try {
        let currentUserId = userId;
        if (!currentUserId) {
          const { data: { session } } = await supabase.auth.getSession();
          currentUserId = session?.user?.id;
        }

        if (!currentUserId) {
          cachedProfile = null;
          return;
        }

        const { data, error } = await supabase
          .from('business_profiles')
          .select('*')
          .eq('user_id', currentUserId)
          .limit(1)
          .maybeSingle();

        // A failed read says nothing about the profile: what we had stays, and the next fetch reads again.
        if (error) {
          failed = true;
          logger.error('Error fetching profile in ProfileContext:', error);
          return;
        }

        cachedProfile = (data as BusinessProfile | null) ?? null;
      } catch (err) {
        failed = true;
        logger.error('Unexpected error fetching profile in ProfileContext:', err);
      } finally {
        hasFetched = !failed;
        lastReadFailed = failed;
        fetchPromise = null;
      }
    })();

    await fetchPromise;
    setProfileState(cachedProfile);
    setFailed(lastReadFailed);
    setLoading(false);
  };

  useEffect(() => {
    // In production with Supabase JS v2, INITIAL_SESSION fires immediately inside this call.
    let listenerFired = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      listenerFired = true;
      if (session?.user) {
        // Only force refresh if it's an actual state change, not the initial session load,
        // to avoid duplicate fetches if we already fetched.
        fetchProfile(event !== 'INITIAL_SESSION', session.user.id);
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    // In tests where the mock doesn't fire synchronously, we might need a fallback.
    // We only trigger it if the listener didn't fire synchronously.
    if (!listenerFired) {
      fetchProfile();
    }

    return () => {
      subscription.unsubscribe();
    };
  }, [setProfile]);

  return (
    <ProfileContext.Provider value={{ profile, loading, failed, refreshProfile: () => fetchProfile(true), setProfile }}>
      {children}
    </ProfileContext.Provider>
  );
};
