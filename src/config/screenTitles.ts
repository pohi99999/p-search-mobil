import type { RootStackParamList } from '../types/navigation';

/**
 * Review 2026-11-03: on web React Navigation names the browser tab after `options.title`, falling back to
 * the route name, so the sign-in tab read "Auth". Hungarian titles for every screen. Native hides the
 * header (headerShown: false), so these show only in the browser tab. No en or em dash: "|" separates.
 */
/**
 * The headings of the pages the tabs open. Each begins with its tab's own word, so the page reads as the place the tab named: "Követett"
 * opened "Saját pályázataim" and "Iratok" opened "Dokumentum feltöltése", two names for one thing each (Stratéga 12-28, item 9). The tab
 * keeps its short word (AppTabBar: a longer one was cut off on a phone at a large font); the page and the tab's spoken name say the rest.
 * "Iratok a cégedről": the company's own papers, not the document the Pro plan writes for a grant.
 */
export const TAB_PAGE_HEADINGS = {
  FollowedGrants: 'Követett pályázataim',
  DocumentUpload: 'Iratok a cégedről',
  Settings: 'Beállítások',
} as const;

export const SCREEN_TITLES: Record<keyof RootStackParamList, string> = {
  Auth: 'Belépés | P-Search',
  Home: 'Kezdőlap | P-Search',
  Onboarding: 'Cégprofil | P-Search',
  Paywall: 'Előfizetés | P-Search',
  Settings: `${TAB_PAGE_HEADINGS.Settings} | P-Search`,
  DocumentUpload: `${TAB_PAGE_HEADINGS.DocumentUpload} | P-Search`,
  GrantDetail: 'Részletek | P-Search',
  ActionPlan: 'Akcióterv | P-Search',
  CopilotChat: 'Copilot | P-Search',
  FollowedGrants: `${TAB_PAGE_HEADINGS.FollowedGrants} | P-Search`,
  AllGrants: 'Nyitott kiírások | P-Search',
};
