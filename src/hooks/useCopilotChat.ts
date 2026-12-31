import { useState, useEffect, useRef, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { track, type ErrorCode } from '../services/events';
import { formatChatErrorMessage } from '../utils/error';
import { logger } from '../utils/logger';
import { newMessageId } from '../utils/messageId';

export interface Message {
  id: string;
  text: string;
  sender: 'user' | 'ai';
  created_at: string;
  sources?: string[];
  /** The free day's messages are used up: the Pro has no such limit. */
  dailyLimit?: true;
}

export const MAX_HISTORY_MESSAGES = 50;

/** Round 12-10 (A5): one name everywhere ("AI pályázati Copilot", "AI asszisztens" and "Copilot" meant the same). */
export const COPILOT_WELCOME = 'Szia! A Copilot vagyok, a P-Search AI-segítője. Miben segíthetek a felkészülésben?';

export const CHAT_HISTORY_KEY_PREFIX = '@copilot_chat_history_';

export const getChatHistoryStorageKey = (userId: string, matchId: string | null) =>
  `${CHAT_HISTORY_KEY_PREFIX}${userId}_${matchId ?? 'general'}`;

// Kijelentkezéskor az eszközön tárolt beszélgetés-előzményt el kell dobni:
// a tulajdonosi döntés szerint nem titkosítva tároljuk, hanem kilépéskor töröljük.
// Csak a saját előhívónkkal kezdődő kulcsokat érinti, más tárolt adatot nem.
export const clearStoredChatHistory = async (): Promise<void> => {
  const keys = await AsyncStorage.getAllKeys();
  const chatKeys = keys.filter(key => key.startsWith(CHAT_HISTORY_KEY_PREFIX));
  if (chatKeys.length > 0) {
    await AsyncStorage.multiRemove(chatKeys);
  }
};

// A question begun in the chat beside the plan, for the chat screen that opens in its place on a window made narrow. It is
// taken once, by the next chat, and is kept nowhere else (not in the address, not on the device).
let handedDraft: { matchId: string | null; text: string } | null = null;
export const handDraft = (matchId: string | null, text: string) => { handedDraft = text ? { matchId, text } : null; };

// Two chats about one grant can live at once: the one beside the plan, hidden on a window made narrow, and the chat screen
// opened over it. Each saves its whole list in the same place, so each must have every message: what is said in one is
// passed on to the other at once, an answer that arrives after its own screen was left too.
type Said = { from: object; key: string; message: Message; dataChanged: boolean };
const listeners = new Set<(said: Said) => void>();

/** `onDataChanged`: the answer also changed the user's data on the server (it closed a step of the plan). */
export function useCopilotChat(matchId: string | null, profileId: string | undefined, onDataChanged?: () => void) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      text: COPILOT_WELCOME,
      sender: 'ai',
      created_at: new Date().toISOString()
    }
  ]);
  const [inputText, setInputText] = useState(() => (handedDraft?.matchId === matchId ? handedDraft.text : ''));
  useEffect(() => { handedDraft = null; }, []);
  const [isTyping, setIsTyping] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const hasLoadedHistoryRef = useRef(false);
  const userIdRef = useRef<string | null>(null);
  /** What was said since the stored conversation began to load: the loaded list must not take its place. */
  const saidRef = useRef<Message[]>([]);
  const add = useCallback((message: Message) => {
    saidRef.current.push(message);
    setMessages(prev => [...prev, message]);
  }, []);
  /** Adds the message here and in the other open chat about the same grant. */
  const say = (message: Message, dataChanged = false) => {
    add(message);
    if (!userIdRef.current) return;
    const key = getChatHistoryStorageKey(userIdRef.current, matchId);
    listeners.forEach((hear) => hear({ from: saidRef, key, message, dataChanged }));
  };

  // Bejelentkezett felhasználó azonosítójának lekérése, hogy a cache kulcsa
  // felhasználónként elkülönüljön (elkerülve a kijelentkezés utáni "átszivárgást")
  useEffect(() => {
    let isMounted = true;
    supabase.auth.getSession()
      .then(({ data }) => {
        if (isMounted) {
          setUserId(data?.session?.user?.id ?? null);
        }
      })
      .catch(err => {
        logger.error('Failed to resolve authenticated user for chat history:', err);
        if (isMounted) {
          setUserId(null);
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    userIdRef.current = userId;
    if (!userId) return;
    const key = getChatHistoryStorageKey(userId, matchId);
    const hear = (said: Said) => {
      if (said.from === saidRef || said.key !== key) return;
      add(said.message);
      if (said.dataChanged) onDataChanged?.();
    };
    listeners.add(hear);
    return () => { listeners.delete(hear); };
  }, [userId, matchId, onDataChanged, add]);

  // Korábbi beszélgetés-előzmény betöltése eszközön tárolt cache-ből
  useEffect(() => {
    hasLoadedHistoryRef.current = false;
    // Ismeretlen felhasználó esetén nem töltünk be és nem is mentünk előzményt,
    // nehogy egy másik felhasználó beszélgetése szivárogjon át (nincs fallback kulcs).
    if (!userId) return;
    saidRef.current = [];
    const loadHistory = async () => {
      try {
        const stored = await AsyncStorage.getItem(getChatHistoryStorageKey(userId, matchId));
        if (stored) {
          const parsed: unknown = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // a chat saved before 12-10 starts with the old greeting, under the old name
            const saved = (parsed as Message[]).map((m) => (m.id === 'welcome' ? { ...m, text: COPILOT_WELCOME } : m));
            setMessages([...saved, ...saidRef.current.filter((m) => !saved.some((s) => s.id === m.id))]);
          }
        }
      } catch (err) {
        logger.error('Failed to load persisted chat history:', err);
      } finally {
        hasLoadedHistoryRef.current = true;
      }
    };
    loadHistory();
  }, [matchId, userId]);

  // Beszélgetés-előzmény mentése eszközön tárolt cache-be minden változáskor
  useEffect(() => {
    if (!hasLoadedHistoryRef.current || !userId) return;
    const cappedMessages = messages.slice(-MAX_HISTORY_MESSAGES);
    AsyncStorage.setItem(getChatHistoryStorageKey(userId, matchId), JSON.stringify(cappedMessages)).catch(err => {
      logger.error('Failed to persist chat history:', err);
    });
  }, [messages, matchId, userId]);

  /**
   * The user's company, asked for here when the screen has none: its read may have failed, and then a general chat went out
   * without it and the AI asked back what the user had already given. Null when there is none, or it cannot be read now either.
   */
  const companyId = async (): Promise<string | null> => {
    if (profileId) return profileId;
    if (!userIdRef.current) return null;
    try {
      const { data } = await supabase.from('business_profiles').select('id').eq('user_id', userIdRef.current).limit(1).maybeSingle();
      return (data as { id: string } | null)?.id ?? null;
    } catch (err) {
      logger.warn('The company could not be read for the chat:', err);
      return null;
    }
  };

  /** Sends the text as the user's message; a draft in the input other than this text stays there. */
  const sendText = async (text: string) => {
    const userText = text.trim();
    if (!userText) return;

    // The whole send runs inside try: anything that throws (2026-10-19 it was a missing global
    // `crypto` on the device, before the request even left) must surface as an error message in
    // the chat, never as a silently swallowed rejection that leaves the text in the input.
    try {
      const userMessage: Message = {
        id: newMessageId(),
        text: userText,
        sender: 'user',
        created_at: new Date().toISOString()
      };

      say(userMessage);
      setInputText(draft => (draft.trim() === userText ? '' : draft));
      setIsTyping(true);

      const business_profile_id = await companyId();
      // Supabase Edge Function meghívása a valós AI válaszért
      const { data, error: invokeError } = await supabase.functions.invoke('chat-with-gemini', {
        body: {
          message: userText,
          history: messages.slice(-MAX_HISTORY_MESSAGES),
          business_profile_id,
          match_id: matchId
        }
      });

      if (invokeError) {
        // Card [L]: the free daily chat cap answers 403 {code:'chat_daily_limit', error}; the server's Hungarian
        // text is shown as it is instead of the generic failure.
        const ctx = (invokeError as { context?: { status?: number; json?: () => Promise<{ code?: string; error?: string }> } }).context;
        // 63a125ae: no answer from the model comes as 503 {code:'gemini_...', error}, with what to do in Hungarian; "check
        // your internet connection" would send the user after the wrong fault.
        if ((ctx?.status === 403 || ctx?.status === 503) && ctx.json) {
          const body = await ctx.json().catch(() => null);
          const known = ctx.status === 403 ? body?.code === 'chat_daily_limit' : body?.code?.startsWith('gemini_');
          if (known && body?.error) throw Object.assign(new Error(body.error), { code: body.code, context: ctx, serverText: body.error });
        }
        throw invokeError;
      }
      if (data?.error) throw new Error(data.error);

      const replyText = data?.reply || data?.text || data?.response || '';

      if (!replyText) {
        throw new Error('Sajnálom, hiba történt az AI válasz generálása során. Kérlek, próbáld újra!');
      }

      const sources = Array.isArray(data?.sources) ? data.sources : undefined;

      const aiResponse: Message = {
        id: newMessageId(),
        text: replyText,
        sender: 'ai',
        created_at: new Date().toISOString(),
        sources: sources
      };

      say(aiResponse, data?.database_updated === true);
      track('chat_message_sent', { ok: true });
      if (data?.database_updated === true) onDataChanged?.();
    } catch (err: unknown) {
      logger.error('Chat error details:', err);
      // Only a code, never the text: the message body stays out of the event log (card [G]).
      const status = (err as { context?: { status?: number } })?.context?.status;
      const capHit = (err as { code?: string })?.code === 'chat_daily_limit';
      const code: ErrorCode = capHit ? 'chat_daily_limit' : status === 429 ? 'gemini_quota' : status === 503 ? 'gemini_busy' : status ? 'server' : 'network';
      track('chat_message_sent', { ok: false, error_code: code });
      const errorMessageText = (err as { serverText?: string })?.serverText ?? formatChatErrorMessage(err);

      const errorMessage: Message = {
        id: newMessageId('err-'),
        text: errorMessageText,
        sender: 'ai',
        created_at: new Date().toISOString(),
        ...(capHit ? { dailyLimit: true as const } : {})
      };
      say(errorMessage);
    } finally {
      setIsTyping(false);
    }
  };

  const handleSend = () => sendText(inputText);

  return {
    messages,
    setMessages,
    inputText,
    setInputText,
    isTyping,
    setIsTyping,
    handleSend,
    sendText
  };
}
