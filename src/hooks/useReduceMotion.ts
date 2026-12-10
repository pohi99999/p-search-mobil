import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** The system's reduce-motion setting; null while it is read, false when it cannot be read. */
export function useReduceMotion(): boolean | null {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => { if (alive) setReduceMotion(on); })
      .catch(() => { if (alive) setReduceMotion(false); });
    return () => { alive = false; };
  }, []);
  return reduceMotion;
}
