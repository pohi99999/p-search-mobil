import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import type { MatchWithGrant } from '../hooks/useHomeData';
import type { PaywallSource } from '../services/events';

export type RootStackParamList = {
  // Round 12-10 (B2): search = start one search with the data just saved (the documents' button). One-shot: the home
  // clears it when the search starts. Open it with popTo, so a home already in the stack is reused.
  // 'idle' (the side menu's button): the same, but dropped when a search is already running.
  Home: { search?: boolean | 'idle' } | undefined;
  Auth: undefined;
  Onboarding: { edit?: boolean } | undefined;
  // [G2]: where it was opened from, for the paywall_view event.
  // vc23 (Lumen L7): from a grant, its title and deadline, so the offer names what the user came for.
  // Round 12-10 (A2): matchId, so a trial started there goes on to that grant's action plan.
  Paywall: { source?: PaywallSource; grantTitle?: string; deadline?: string | null; matchId?: string } | undefined;
  Settings: undefined;
  DocumentUpload: undefined;
  ActionPlan: {
    matchId: string;
    businessProfileId?: string;
    // "B) Idővonal" PR 4: the grant's deadline from the detail view; the plan data has none.
    deadline?: string | null;
    // Round 12-10 (A2): the user has just asked for the plan, so it is made on opening when there is none yet.
    create?: boolean;
  };
  CopilotChat: { matchId?: string } | undefined;
  // Card [B]: the match as the home list loaded it (grants(*) included), so the view needs no query.
  // [G2]: rank = its 1-based position in the home list, for the match_open / match_feedback events.
  // Opened from its web address (config/linking.ts) it is the match's id alone, and the screen loads the rest.
  GrantDetail: { match: MatchWithGrant | string; rank?: number };
  // Round 11-21 (#5): the followed grants with their deadlines.
  FollowedGrants: undefined;
  // Round 12-24 (D2): every open call, searchable, the same on a free and a Pro account.
  AllGrants: undefined;
};

export type RootStackNavigationProp = NativeStackNavigationProp<RootStackParamList>;
export type ActionPlanScreenRouteProp = RouteProp<RootStackParamList, 'ActionPlan'>;
export type CopilotChatScreenRouteProp = RouteProp<RootStackParamList, 'CopilotChat'>;

export type ActionPlanScreenProps = NativeStackScreenProps<RootStackParamList, 'ActionPlan'>;
export type GrantDetailScreenProps = NativeStackScreenProps<RootStackParamList, 'GrantDetail'>;
export type SettingsScreenProps = NativeStackScreenProps<RootStackParamList, 'Settings'>;
export type FollowedGrantsScreenProps = NativeStackScreenProps<RootStackParamList, 'FollowedGrants'>;
export type AllGrantsScreenProps = NativeStackScreenProps<RootStackParamList, 'AllGrants'>;
export type DocumentUploadScreenProps = NativeStackScreenProps<RootStackParamList, 'DocumentUpload'>;
