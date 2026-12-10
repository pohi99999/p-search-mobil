import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Round 12-10, the new sign-in screen (Péter 20774 via Marveen 11448): it opens on "Regisztráció", except on a device
 * where someone has an account already; there it opens on "Bejelentkezés".
 *
 * Only a mark is kept, "1": no e-mail address, no user id, no date. It stays after a sign-out, that is its purpose.
 */
export const SIGNED_IN_BEFORE_KEY = '@auth_signed_in_before';

/** Puts the mark on this device. A storage that refuses (some private modes) only costs a tap on the other tab. */
export async function rememberSignedIn(): Promise<void> {
  try {
    await AsyncStorage.setItem(SIGNED_IN_BEFORE_KEY, '1');
  } catch {
    // the screen opens on "Regisztráció" next time
  }
}

/**
 * The mark, as far as it can be told without waiting. On the web AsyncStorage is localStorage under the same key, so
 * the first frame already has the right tab instead of jumping to it; on a phone the answer comes a moment later.
 */
function readNow(): boolean {
  if (Platform.OS !== 'web') return false;
  try {
    return window.localStorage.getItem(SIGNED_IN_BEFORE_KEY) === '1';
  } catch {
    return false;
  }
}

export function useSignedInBefore(): boolean {
  const [before, setBefore] = useState(readNow);
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let mounted = true;
    AsyncStorage.getItem(SIGNED_IN_BEFORE_KEY)
      .then((v) => { if (mounted && v === '1') setBefore(true); })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, []);
  return before;
}
