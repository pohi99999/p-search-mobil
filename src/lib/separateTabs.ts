import type { SupabaseClient } from '@supabase/supabase-js';

type Auth = SupabaseClient['auth'];

const SIGNED_OUT = 'psearch-signed-out';

/**
 * Every browser tab has a session of its own (sessionStorage, #280), but the auth client tells the other tabs of each
 * sign-in and refresh, session included. Nothing stored it there, so such a tab looked signed in and asked for data
 * without a token (card fc94e61e). They no longer hear of it. Sharing the session instead would mean two tabs
 * refreshing the same token, and Supabase ends the whole session when a used one comes back.
 *
 * Signing out still reaches the other tabs where the same user is signed in, and now removes what they stored too.
 */
export function separateTabs(auth: Auth, openChannel: (name: string) => BroadcastChannel): BroadcastChannel {
  // Not public in auth-js: its own dispose() closes and clears it like this. The test holds it against the real client.
  const client = auth as unknown as { broadcastChannel: BroadcastChannel | null };
  client.broadcastChannel?.close();
  client.broadcastChannel = null;

  const signOut = auth.signOut.bind(auth);
  const signedIn = async () => (await auth.getSession()).data.session?.user.id;
  const channel = openChannel(SIGNED_OUT);

  auth.signOut = async (options) => {
    const user = await signedIn();
    const result = await signOut(options);
    if (user && !result.error) channel.postMessage(user);
    return result;
  };
  channel.onmessage = async ({ data: user }) => {
    try {
      if (user === (await signedIn())) await signOut({ scope: 'local' });
    } catch {
      // The server has ended this session already, so the next refresh signs this tab out.
    }
  };
  return channel;
}
