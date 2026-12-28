import { findFocusedRoute, getPathFromState, getStateFromPath, type LinkingOptions } from '@react-navigation/native';
import type { RootStackParamList } from '../types/navigation';

/**
 * Round 12-18 (web review, item 4): the web app had one address for every screen, so the browser's Back left the site
 * from anywhere in it, and a refresh always landed on the home screen. With these the browser's history follows the
 * screens. Web only (App.tsx): the phone app has its own back button and opens no addresses.
 *
 * None of them may be the name of a page in public/ or of a redirect in vercel.json (linking.test.ts).
 */
export const SCREEN_PATHS: Record<keyof RootStackParamList, string> = {
  Home: '',
  Auth: 'belepes',
  Onboarding: 'cegprofil',
  Paywall: 'elofizetes',
  Settings: 'beallitasok',
  DocumentUpload: 'dokumentumok',
  GrantDetail: 'palyazat/:match',
  ActionPlan: 'akcioterv/:matchId?',
  CopilotChat: 'copilot/:matchId?',
  FollowedGrants: 'sajat-palyazataim',
  AllGrants: 'palyazatok',
};

const withoutQuery = (path: string): string => path.split(/[?#]/)[0];

export const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [],
  config: {
    // Every screen opened from its address has the home screen under it, as the menus build it (AppTabBar tabStack).
    initialRouteName: 'Home',
    screens: {
      ...SCREEN_PATHS,
      // The details get the whole match inside the app; the address carries its id only, and the screen loads it.
      GrantDetail: { path: SCREEN_PATHS.GrantDetail, stringify: { match: (m: unknown) => (typeof m === 'string' ? m : (m as { id: string }).id) } },
    },
  },
  /**
   * The other parameters never reach the address: `search` and `create` start an AI run, so an address with them would
   * start it again on every refresh, and the rest (a grant's title, a deadline) is not the browser history's business.
   */
  getPathFromState: (state, options) => {
    const focused = findFocusedRoute(state);
    // The first filling of the profile is where the home screen sends a user who has none; it keeps the home's address,
    // so a refresh decides again. The address below opens the stored profile for editing.
    if (focused?.name === 'Onboarding' && !(focused.params as RootStackParamList['Onboarding'])?.edit) return '/';
    return withoutQuery(getPathFromState(state, options));
  },
  getStateFromPath: (path, options) => {
    const state = getStateFromPath(withoutQuery(path), options);
    if (!state) return state;
    // An empty form over a stored profile could not be saved (one profile per user), so this address always edits.
    return { ...state, routes: state.routes.map((r) => (r.name === 'Onboarding' ? { ...r, params: { edit: true } } : r)) };
  },
};
