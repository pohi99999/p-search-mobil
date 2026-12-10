import { Platform, useWindowDimensions } from 'react-native';

/**
 * Features 5 and 6 (Péter 20014, 12-05). Two layouts:
 * - compact: the phone (always on native) and a browser under WIDE_MIN_WIDTH. The four main screens get the bottom
 *   tab bar instead of the home header's icon row.
 * - wide: a browser from WIDE_MIN_WIDTH. The home list and the open grant's details sit side by side; the four main
 *   screens get the side menu (SideMenu; a bottom bar on a laptop is out of place).
 */
export const WIDE_MIN_WIDTH = 1024;
/** The widest the side-by-side home gets; the other screens keep WEB_MAX_CONTENT_WIDTH (960). */
export const WIDE_MAX_WIDTH = 1280;

export type LayoutMode = 'compact' | 'wide';

export function layoutMode(width: number, os: string = Platform.OS): LayoutMode {
  return os === 'web' && width >= WIDE_MIN_WIDTH ? 'wide' : 'compact';
}

export function useLayoutMode(): LayoutMode {
  // A phone is always compact. Platform.OS never changes while the app runs, so the hook order stays the same.
  if (Platform.OS !== 'web') return 'compact';
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { width } = useWindowDimensions();
  return layoutMode(width);
}
