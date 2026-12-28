import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** The two empty animations of public/index.html: they start when the browser fills a field in, and when that ends. */
export const AUTOFILL_ANIMATIONS = ['autofill-on', 'autofill-off'];

/**
 * True while the browser's own text stands in the field. Chrome shows a saved password as the page opens, but gives the
 * page an empty value until the first click, so the field looks empty to the app and its label stayed on the text
 * (seen on the live site, 2026-12-24). The style is the only sign of it, and a style change is seen through an animation's start.
 */
export function useAutofilled(testID: string): boolean {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const read = (e: AnimationEvent) => {
      const field = e.target as HTMLElement;
      if (AUTOFILL_ANIMATIONS.includes(e.animationName) && field.dataset?.testid === testID) setFilled(e.animationName === AUTOFILL_ANIMATIONS[0]);
    };
    document.addEventListener('animationstart', read);
    return () => document.removeEventListener('animationstart', read);
  }, [testID]);
  return filled;
}
