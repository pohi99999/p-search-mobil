import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '../utils/logger';

const STORAGE_KEY = '@beta_testing_days';
export const REQUIRED_TESTER_DAYS = 14;

/**
 * The closed test's active days on this device: today is added on the first call of the day. Null while unread, when
 * the read failed (never a guessed count), when off, and once the 14 days are done (nothing left to do).
 * Round 12-10 (A4): the folding card on the home screen became a part of its status line.
 */
export function useTesterDays(enabled: boolean): number | null {
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const trackActivity = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        const list: string[] = stored ? JSON.parse(stored) : [];
        const today = new Date().toISOString().split('T')[0];
        if (!list.includes(today)) {
          list.push(today);
          await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        }
        if (alive) setDays(list.length);
      } catch (err) {
        logger.error('Error tracking beta testing progress:', err);
      }
    };
    void trackActivity();
    return () => { alive = false; };
  }, [enabled]);

  return enabled && days !== null && days < REQUIRED_TESTER_DAYS ? days : null;
}
