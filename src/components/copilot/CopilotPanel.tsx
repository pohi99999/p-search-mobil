import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { View, StyleSheet, FlatList, Pressable, type TextInput as NativeTextInput, type TextInputKeyPressEvent } from 'react-native';
import { Text, TextInput, ActivityIndicator, Surface } from 'react-native-paper';
import { useCopilotChat, Message } from '../../hooks/useCopilotChat';
import { AboutProButton } from '../AboutProButton';
import { AiReport } from '../AiReport';
import { splitBold } from '../../lib/inlineBold';
import { hasDesktopKeyboard, isSubmitEnter } from '../../lib/enterKey';
import { BRAND_BLUE } from '../../config/brand';
import { tokens } from '../../config/tokens';

/**
 * Round 12-10 (A5): the first question in one tap. They ask about the listing, not for a verdict on the company
 * ("Jogosult a cégem?" would invite a yes the AI cannot vouch for).
 */
export const STARTER_QUESTIONS = ['Milyen feltételeknek kell megfelelnem?', 'Milyen iratok kellenek?', 'Mennyi önerő kell?'];

const MessageItem = React.memo(({ item, docked, matchId, onAboutPro }: { item: Message; docked: boolean; matchId: string | null; onAboutPro?: () => void }) => {
  const isUser = item.sender === 'user';
  const isError = item.id.startsWith('err-');
  // The greeting and the error messages are the app's own words, not the AI's.
  const canReport = !isUser && !isError && item.id !== 'welcome';

  return (
    <View style={[
      styles.messageRow,
      isUser ? styles.userRow : styles.aiRow
    ]}>
      <Surface style={[
        styles.bubble,
        isUser ? styles.userBubble : styles.aiBubble,
        docked && styles.bubbleDocked,
        docked && isUser && styles.userBubbleDocked,
        isError && styles.errorBubble
      ]} elevation={1}>
        <Text style={[
          styles.messageText,
          isUser ? styles.userText : styles.aiText,
          docked && isUser && styles.userTextDocked,
          isError && styles.errorText
        ]}>
          {/* The AI's "**bold**" shows as bold, without the asterisks; the user's own text stays as typed. */}
          {isUser
            ? item.text
            : splitBold(item.text).map((seg, i) =>
                seg.bold ? <Text key={i} style={styles.boldText}>{seg.text}</Text> : seg.text,
              )}
        </Text>

        {item.dailyLimit && onAboutPro ? <AboutProButton onPress={onAboutPro} testID="copilot-about-pro" /> : null}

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

        <View style={canReport ? styles.answerFoot : null}>
          {canReport ? (
            <AiReport subject={{ surface: 'copilot', text: item.text, matchId }} style={styles.report} />
          ) : null}
          <Text style={[
            styles.timestampText,
            isUser ? styles.userTimestamp : styles.aiTimestamp,
            docked && isUser && styles.userTimestampDocked,
            canReport && styles.timestampInRow,
          ]}>
            {new Date(item.created_at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </View>
      </Surface>
    </View>
  );
});
MessageItem.displayName = 'MessageItem';

export interface CopilotPanelHandle {
  /** Writes the question into the input and puts the cursor there, unsent. A text the user has started stays as it is. */
  suggest: (question: string) => void;
  /** Takes the unsent text out of the input. */
  takeDraft: () => string;
}

interface CopilotPanelProps {
  matchId: string | null;
  profileId: string | undefined;
  /** Beside other content: wider bubbles in the narrower column, and the user's own ones in the night blue. */
  docked?: boolean;
  /** False while the column is hidden: a hidden list loses its place, so it goes to the last message when it is back. */
  shown?: boolean;
  /** Opens what the Pro gives, from the message about the free day's limit; none on a Pro account. */
  onAboutPro?: () => void;
  /** An answer changed the user's data on the server (it closed a step of the plan). */
  onDataChanged?: () => void;
  ref?: React.Ref<CopilotPanelHandle>;
}

/**
 * The conversation and its input, without a header (round 12-24, D3): the chat screen has its own above it, and so has
 * the action plan, which shows the chat beside the steps. It fills the column it is put in.
 */
export function CopilotPanel({ matchId, profileId, docked = false, shown = true, onAboutPro, onDataChanged, ref }: CopilotPanelProps) {
  const flatListRef = useRef<FlatList<Message>>(null);
  const inputRef = useRef<NativeTextInput>(null);
  const {
    messages,
    inputText,
    setInputText,
    isTyping,
    handleSend,
    sendText
  } = useCopilotChat(matchId, profileId, onDataChanged);

  const suggested = useRef('');
  // The input is disabled while an answer is being written and cannot take the cursor; it gets it right after.
  const focusLater = useRef(false);
  useImperativeHandle(ref, () => ({
    suggest: (question) => {
      // An earlier suggestion nobody touched is not the user's text: the one for the next step takes its place.
      if (!inputText.trim() || inputText === suggested.current) {
        suggested.current = question;
        setInputText(question);
      }
      if (isTyping) focusLater.current = true;
      else inputRef.current?.focus();
    },
    takeDraft: () => { setInputText(''); return inputText; },
  }));
  useEffect(() => {
    if (isTyping || !focusLater.current) return;
    focusLater.current = false;
    inputRef.current?.focus();
  }, [isTyping]);

  // Only about a grant, and only until the first question of this chat.
  const showStarters = !!matchId && !isTyping && !messages.some((m) => m.sender === 'user');

  /** At a computer Enter sends and Shift+Enter is a new line; on a phone or a tablet Enter stays a new line. */
  function sendOnEnter(e: TextInputKeyPressEvent) {
    if (!isSubmitEnter(e) || !hasDesktopKeyboard()) return;
    e.preventDefault();
    if (inputText.trim() && !isTyping) void handleSend();
  }

  // Automatikus görgetés a lista aljára, ha új üzenet érkezik vagy az AI gépel
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages, isTyping, shown]);

  return (
    <>
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <MessageItem item={item} docked={docked} matchId={matchId} onAboutPro={onAboutPro} />}
        contentContainerStyle={styles.listContent}
        ListFooterComponent={
          isTyping ? (
            <View style={styles.typingContainer}>
              <Surface style={styles.typingBubble} elevation={1}>
                <ActivityIndicator size="small" color={BRAND_BLUE} style={styles.typingIndicator} />
                <Text style={styles.typingText}>A Copilot válaszol...</Text>
              </Surface>
            </View>
          ) : showStarters ? (
            <View style={styles.starters} testID="copilot-starters">
              {STARTER_QUESTIONS.map((q) => (
                <Pressable
                  key={q}
                  onPress={() => sendText(q)}
                  accessibilityRole="button"
                  accessibilityLabel={`Kérdés küldése: ${q}`}
                  style={({ pressed }) => [styles.starter, pressed && styles.starterPressed]}
                >
                  <Text variant="bodyMedium" style={styles.starterText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          ) : null
        }
      />

      <View style={styles.inputContainer}>
        <TextInput
          ref={inputRef}
          mode="outlined"
          value={inputText}
          onChangeText={setInputText}
          onKeyPress={sendOnEnter}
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
    </>
  );
}

const styles = StyleSheet.create({
  // Paper's IconButton box is 40 px; 44 px is the smallest comfortable touch target (visual review 12-05).
  iconTarget44: {
    width: 44,
    height: 44,
  },
  starters: {
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 10,
  },
  starter: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: tokens.lineStrong,
  },
  starterPressed: {
    backgroundColor: tokens.surface2,
  },
  starterText: {
    color: tokens.accentInk,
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
  bubbleDocked: {
    maxWidth: '92%',
  },
  userBubbleDocked: {
    backgroundColor: tokens.hero,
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
  userTextDocked: {
    color: tokens.onHero,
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
  // The button is 44 px tall; the margin lets it use the bubble's own bottom padding.
  answerFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: -10,
  },
  // Its icon starts where the answer's text does.
  report: {
    marginLeft: -8,
  },
  timestampText: {
    fontSize: 12,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  timestampInRow: {
    alignSelf: 'center',
    marginTop: 0,
  },
  userTimestamp: {
    color: tokens.onFill,
  },
  userTimestampDocked: {
    color: tokens.onHero2,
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
    fontSize: 12,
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
    fontSize: 12,
    color: tokens.ink2,
    fontWeight: '600',
  }
});
