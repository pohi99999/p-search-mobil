import { Platform } from 'react-native';

/** What a key press carries; React Native's own type knows only `key`, a browser's event has the rest. */
interface KeyPress {
  nativeEvent: { key: string };
}
type BrowserKey = { key: string; shiftKey?: boolean; repeat?: boolean; isComposing?: boolean; keyCode?: number };

/**
 * True when this key press is an Enter that means "go" in a browser. False in the phone app (the keyboard's own key keeps
 * its work), with Shift, while an accent or a suggestion is being composed, and for a key that is held down: a held Enter
 * would send the same sign-in again and again.
 */
export function isSubmitEnter(e: KeyPress): boolean {
  if (Platform.OS !== 'web') return false;
  const k = e.nativeEvent as BrowserKey;
  return k.key === 'Enter' && !k.shiftKey && !k.repeat && !k.isComposing && k.keyCode !== 229;
}

/** A mouse and a keyboard, as far as a browser tells. On a touch screen Enter is the only way to a new line, so it stays one. */
export function hasDesktopKeyboard(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}
