// The free/Pro line as the app shows it (owner decision 2026-11-21, Péter GO 17591). The server enforces the caps
// (supabase/functions/_shared/entitlement.ts: FREE_DAILY_SEARCH_CAP, FREE_DAILY_CHAT_CAP; the follow limit is
// client side in followedGrants.ts). planLimits.test.ts reads the server file and fails if the numbers drift apart.
// No import from followedGrants here: it pulls in the Supabase client, and the paywall must not need it.

/** Followed grants on a free account (followedGrants.ts FREE_FOLLOW_LIMIT, equal by test). */
export const FREE_FOLLOW_LIMIT = 3;

/** AI searches a day on a free account (server: FREE_DAILY_SEARCH_CAP). */
export const FREE_DAILY_SEARCHES = 3;
/** Copilot messages a day on a free account (server: FREE_DAILY_CHAT_CAP). */
export const FREE_DAILY_COPILOT_MESSAGES = 5;
