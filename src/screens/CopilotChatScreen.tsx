import React from 'react';
import { View, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { Text, IconButton } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBilling } from '../context/BillingContext';
import { useProfile } from '../context/ProfileContext';
import { useMatchGrant } from '../hooks/useMatchGrant';
import { storedMatchId } from '../lib/listedGrant';
import { grantDeadline } from '../lib/grantSchedule';
import { CopilotPanel } from '../components/copilot/CopilotPanel';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import { tokens } from '../config/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'CopilotChat'>;

export function CopilotChatScreen({ route, navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { profile } = useProfile();
  const { isPro, isLoading, unknown } = useBilling();
  const matchId = storedMatchId(route?.params?.matchId) ?? null;
  const grant = useMatchGrant(matchId);
  const deadline = grant ? grantDeadline(grant) : null;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <View style={styles.header}>
        <IconButton
          icon="arrow-left"
          size={24}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          testID="copilot-chat-back-button"
          style={styles.iconTarget44}
          accessibilityLabel="Vissza"
        />
        <View style={styles.headerTextContainer}>
          <Text role="heading" aria-level={1} variant="titleMedium" style={styles.headerTitle}>Copilot</Text>
          {/* The grant under discussion by name: "a kiválasztott pályázat" did not say which one. */}
          <Text variant="bodySmall" style={styles.headerSubtitle} numberOfLines={2} testID="copilot-grant-title">
            {grant?.title ?? (matchId ? 'Kérdezz a kiválasztott pályázatról' : 'Kérdezz a felkészülésről')}
          </Text>
          {deadline && deadline.tone !== 'unknown' ? (
            <Text variant="bodySmall" style={styles.headerDeadline} testID="copilot-grant-deadline">{deadline.label}</Text>
          ) : null}
        </View>
      </View>

      <CopilotPanel matchId={matchId} profileId={profile?.id} bottomInset={insets.bottom} onAboutPro={isPro || isLoading || unknown ? undefined : () => navigation.navigate('Paywall')} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  container: {
    flex: 1,
    backgroundColor: tokens.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: tokens.surface,
    borderBottomWidth: 1,
    borderBottomColor: tokens.line,
    elevation: 1,
  },
  headerTextContainer: {
    flex: 1,
  },
  headerTitle: {
    fontWeight: 'bold',
    color: tokens.heading,
  },
  // Not the green of tokens.good (it was, under a general line): on a grant's title it would read as "you are eligible".
  headerSubtitle: {
    color: tokens.ink,
    fontWeight: '600',
  },
  headerDeadline: {
    color: tokens.ink2,
  },
});
