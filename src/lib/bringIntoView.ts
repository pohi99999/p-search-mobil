import { Platform, type ScrollView, type View } from 'react-native';

/**
 * Scrolls to what a press just opened under it: on a 588 px tall phone window the new part was below the edge, and
 * nothing said it was there (Ellenőr's walkthrough, 12-24).
 */
export function bringIntoView(part: View | null, scroll: ScrollView | null): void {
  if (!part) return;
  if (Platform.OS === 'web') {
    (part as unknown as HTMLElement).scrollIntoView?.({ block: 'center' });
    return;
  }
  // the types only know the older getInnerViewNode, a number the new architecture does not take
  const content = (scroll as unknown as { getInnerViewRef?: () => View | null } | null)?.getInnerViewRef?.();
  if (content) part.measureLayout(content, (_x, y) => scroll?.scrollTo({ y: Math.max(0, y - 80) }));
}
