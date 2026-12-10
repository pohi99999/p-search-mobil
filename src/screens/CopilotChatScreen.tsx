import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, FlatList, KeyboardAvoidingView, Platform } from 'react-native';
import { Text, TextInput, ActivityIndicator, Surface, IconButton } from 'react-native-paper';
import { useProfile } from '../context/ProfileContext';
import { useCopilotChat, Message } from '../hooks/useCopilotChat';
import { splitBold } from '../lib/inlineBold';

import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import { BRAND_BLUE } from '../config/brand';
import { tokens } from '../config/tokens';


type Props = NativeStackScreenProps<RootStackParamList, 'CopilotChat'>;

const MessageItem = React.memo(({ item }: { item: Message }) => {
  const isUser = item.sender === 'user';
  const isError = item.id.startsWith('err-');

  return (
    <View style={[
      styles.messageRow,
      isUser ? styles.userRow : styles.aiRow
    ]}>
      <Surface style={[
        styles.bubble,
        isUser ? styles.userBubble : styles.aiBubble,
        isError && styles.errorBubble
      ]} elevation={1}>
        <Text style={[
          styles.messageText,
          isUser ? styles.userText : styles.aiText,
          isError && styles.errorText
        ]}>
          {/* The AI's "**bold**" shows as bold, without the asterisks; the user's own text stays as typed. */}
          {isUser
            ? item.text
            : splitBold(item.text).map((seg, i) =>
                seg.bold ? <Text key={i} style={styles.boldText}>{seg.text}</Text> : seg.text,
              )}
        </Text>

        {/* RAG források megjelenítése a válasz alatt */}
        {!isUser && item.sources && item.sources.length > 0 && (
          <View style={styles.sourcesContainer}>
            <Text style={styles.sourcesTitle}>Források:</Text>
            <View style={styles.sourcesList}>
              {item.sources.map((src, index) => (
                <View key={index} style={styles.sourceTag}>
                  <Text style={styles.sourceTagText}>{src}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        <Text style={[
          styles.timestampText,
          isUser ? styles.userTimestamp : styles.aiTimestamp
        ]}>
          {new Date(item.created_at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}
        </Text>
      </Surface>
    </View>
  );
});
MessageItem.displayName = 'MessageItem';


export function CopilotChatScreen({ route, navigation }: Props) {
  const { profile } = useProfile();
  const matchId = route?.params?.matchId || null;
  const flatListRef = useRef<FlatList<Message>>(null);

  const {
    messages,
    inputText,
    setInputText,
    isTyping,
    handleSend
  } = useCopilotChat(matchId, profile?.id);

  // Automatikus görgetés a lista aljára, ha új üzenet érkezik vagy az AI gépel
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages, isTyping]);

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
          <Text role="heading" aria-level={1} variant="titleMedium" style={styles.headerTitle}>AI pályázati Copilot</Text>
          <Text variant="bodySmall" style={styles.headerSubtitle}>Kérdezz a kiválasztott pályázatról</Text>
        </View>
      </View>

      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <MessageItem item={item} />}
        contentContainerStyle={styles.listContent}
        ListFooterComponent={
          isTyping ? (
            <View style={styles.typingContainer}>
              <Surface style={styles.typingBubble} elevation={1}>
                <ActivityIndicator size="small" color={BRAND_BLUE} style={styles.typingIndicator} />
                <Text style={styles.typingText}>Az asszisztens gépel...</Text>
              </Surface>
            </View>
          ) : null
        }
      />

      <View style={styles.inputContainer}>
        <TextInput
          mode="outlined"
          value={inputText}
          onChangeText={setInputText}
          placeholder="Írd ide az üzeneted..."
          style={styles.textInput}
          outlineStyle={styles.textInputOutline}
          multiline
          maxLength={500}
          right={
            <TextInput.Icon
              icon="send"
              color={inputText.trim() ? tokens.heading : tokens.ink3}
              onPress={handleSend}
              disabled={!inputText.trim() || isTyping}
              accessibilityLabel="Üzenet küldése"
              style={styles.iconTarget44}
            />
          }
          disabled={isTyping}
        />
      </View>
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
    paddingVertical: 4,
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
  // #4CAF50 was 2.78:1 on white; #2E7D32 keeps the green and is 5.13:1.
  headerSubtitle: {
    color: tokens.good,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  messageRow: {
    flexDirection: 'row',
    marginVertical: 6,
    width: '100%',
  },
  userRow: {
    justifyContent: 'flex-end',
  },
  aiRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    maxWidth: '80%',
  },
  userBubble: {
    backgroundColor: tokens.fill,
    borderBottomRightRadius: 4,
  },
  aiBubble: {
    backgroundColor: tokens.surface,
    borderBottomLeftRadius: 4,
  },
  errorBubble: {
    backgroundColor: tokens.badSoft,
    borderWidth: 1,
    borderColor: tokens.line,
  },
  messageText: {
    fontSize: 15,
    lineHeight: 20,
  },
  userText: {
    color: tokens.onFill,
  },
  aiText: {
    color: tokens.ink,
  },
  boldText: {
    fontWeight: 'bold',
  },
  errorText: {
    color: tokens.bad,
  },
  timestampText: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  userTimestamp: {
    color: tokens.onFill,
  },
  aiTimestamp: {
    color: tokens.ink3,
  },
  typingContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginVertical: 6,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderBottomLeftRadius: 4,
    backgroundColor: tokens.surface,
  },
  typingIndicator: {
    marginRight: 8,
  },
  typingText: {
    fontSize: 14,
    color: tokens.ink3,
    fontStyle: 'italic',
  },
  inputContainer: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: tokens.surface,
    borderTopWidth: 1,
    borderTopColor: tokens.line,
  },
  textInput: {
    maxHeight: 100,
    backgroundColor: tokens.surface,
  },
  textInputOutline: {
    borderRadius: 24,
  },
  sourcesContainer: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: tokens.line,
    paddingTop: 6,
    width: '100%',
  },
  sourcesTitle: {
    fontSize: 10,
    fontWeight: 'bold',
    color: tokens.ink3,
    marginBottom: 4,
  },
  sourcesList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  // E2E vc 18 (Marveen 4801): a long grant title ran out of the bubble (559 px at a 390 px screen);
  // the tag may be at most as wide as the bubble and its text wraps.
  sourceTag: {
    maxWidth: '100%',
    backgroundColor: tokens.surface2,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 4,
    marginBottom: 4,
  },
  sourceTagText: {
    flexShrink: 1,
    fontSize: 11,
    color: tokens.ink2,
    fontWeight: '600',
  }
});
