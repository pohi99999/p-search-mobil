// The full list of open calls (round 12-24, D2) holds calls the user's search never returned, so they have no match row.
// The details, the follow button and the web address all work on a match; such a call gets a stand-in with an id of its
// own kind. It is no match: it has no score, and nothing that needs a stored match (the action plan, the document, the
// Copilot's questions about the call, the feedback) may be offered for it. Pure module.
import type { MatchWithGrant } from '../hooks/useHomeData';
import type { Grant } from '../types/database';

const PREFIX = 'kiiras-';

export function listedOnly(grant: Grant): MatchWithGrant {
  return { id: PREFIX + grant.id, business_id: '', grant_id: grant.id, match_score: 0, match_reasoning: null, status: 'listed', created_at: '', grants: grant };
}

/** The call's id when the match's id is a stand-in's, else null. */
export function listedGrantId(matchId: string): string | null {
  return matchId.startsWith(PREFIX) ? matchId.slice(PREFIX.length) : null;
}

/**
 * The match a screen may ask the server about. A typed address can carry a stand-in's id, or none: both mean that no
 * stored match is chosen.
 */
export function storedMatchId(param: string | null | undefined): string | undefined {
  return param && listedGrantId(param) === null ? param : undefined;
}

export function isListedOnly(match: { id: string }): boolean {
  return listedGrantId(match.id) !== null;
}
