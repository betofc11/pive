import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react-native';
import { router } from 'expo-router';
import { NoticeBubble } from './NoticeBubble';
import { ProposalCard } from './ProposalCard';
import { Theme } from '../../theme';
import { displayText, proposalsOf, type ChatViewMessage } from '../../lib/chat';
import type { MealProposal } from '../../../functions/src/shared/api';
import { routineSuggestionParams } from '../../lib/routineForm';
import type { MealSlot } from '../../../functions/src/shared/meals/slots';

type Feedback = 'up' | 'down' | null;

/** The conversation: bubbles, the proposals under Pive's messages, 👍/👎 and "Pive está escribiendo…". */
export function ChatMessageList({
  messages,
  proposals,
  waiting,
  loggedIds,
  header,
  onFeedback,
  onLogProposal,
  onEditProposal,
}: {
  messages: ChatViewMessage[];
  proposals: MealProposal[];
  waiting: boolean;
  loggedIds: ReadonlySet<string>;
  header?: React.ReactNode;
  onFeedback: (messageId: string, value: Feedback) => Promise<void>;
  onLogProposal: (proposal: MealProposal, slot: MealSlot) => Promise<void>;
  onEditProposal: (proposal: MealProposal, slot: MealSlot) => void;
}) {
  const scrollRef = useRef<ScrollView>(null);
  // What the user just tapped, until the session says so
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});

  const toggleFeedback = async (message: ChatViewMessage, value: 'up' | 'down') => {
    const current = message.id in feedback ? feedback[message.id] : (message.feedback ?? null);
    const next = current === value ? null : value;
    setFeedback((f) => ({ ...f, [message.id]: next }));
    try {
      await onFeedback(message.id, next);
    } catch (error) {
      console.warn('[Chat] Could not save the feedback:', error);
      setFeedback((f) => ({ ...f, [message.id]: current }));
    }
  };

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
    >
      {header}
      <View style={styles.messages} accessibilityLiveRegion="polite">
        {messages.map((message) => {
          if (message.role === 'notice') {
            return message.id === 'error' ? (
              <NoticeBubble key={message.id} text={message.text} tone="error" />
            ) : (
              <NoticeBubble key={message.id} text={message.text} action={{ label: 'Ver en tu perfil', onPress: () => router.push('/profile') }} />
            );
          }
          if (message.role === 'user') {
            return (
              <View key={message.id} style={[styles.bubble, styles.userBubble]} accessibilityLabel={`Tú: ${message.text}`}>
                <Text style={styles.userText}>{message.text}</Text>
              </View>
            );
          }
          const current = message.id in feedback ? feedback[message.id] : (message.feedback ?? null);
          const text = displayText(message.text);
          return (
            <View key={message.id} style={styles.assistantBlock}>
              <View style={[styles.bubble, styles.assistantBubble]} accessibilityLabel={`Pive: ${text}`}>
                <Text style={styles.assistantText}>{text}</Text>
              </View>
              {proposalsOf(message, proposals).map((proposal) => (
                <ProposalCard
                  key={proposal.id}
                  proposal={proposal}
                  logged={loggedIds.has(proposal.id)}
                  onLog={(slot) => onLogProposal(proposal, slot)}
                  onEdit={(slot) => onEditProposal(proposal, slot)}
                />
              ))}
              {message.routineSuggestion && (
                <Pressable
                  style={styles.routineButton}
                  onPress={() => router.navigate({ pathname: '/coach', params: routineSuggestionParams(message.routineSuggestion!) })}
                  accessibilityRole="button"
                  accessibilityLabel="Abrir el generador de rutinas"
                >
                  <Sparkles size={16} color={Theme.colors.primary} />
                  <Text style={styles.routineButtonText}>Abrir el generador</Text>
                </Pressable>
              )}
              {message.saved && (
                <View style={styles.feedbackRow}>
                  <Pressable
                    style={styles.feedbackButton}
                    onPress={() => toggleFeedback(message, 'up')}
                    accessibilityRole="button"
                    accessibilityLabel="Me sirvió"
                    accessibilityState={{ selected: current === 'up' }}
                  >
                    <ThumbsUp size={16} color={current === 'up' ? Theme.colors.secondary : Theme.colors.onSurfaceVariant} />
                  </Pressable>
                  <Pressable
                    style={styles.feedbackButton}
                    onPress={() => toggleFeedback(message, 'down')}
                    accessibilityRole="button"
                    accessibilityLabel="No me sirvió"
                    accessibilityState={{ selected: current === 'down' }}
                  >
                    <ThumbsDown size={16} color={current === 'down' ? Theme.colors.tertiary : Theme.colors.onSurfaceVariant} />
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
        {waiting && (
          <View style={[styles.bubble, styles.assistantBubble, styles.typing]} accessibilityLabel="Pive está escribiendo">
            <ActivityIndicator size="small" color={Theme.colors.primary} />
            <Text style={styles.typingText}>Pive está escribiendo…</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  routineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Theme.colors.primary,
    backgroundColor: Theme.colors.primary + '1a',
  },
  routineButtonText: {
    fontFamily: Theme.fonts.bodyBold,
    fontSize: 13,
    color: Theme.colors.primary,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  messages: {
    gap: 12,
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: Theme.colors.primary,
    borderBottomRightRadius: 6,
  },
  userText: {
    fontFamily: Theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: Theme.colors.onPrimary,
  },
  assistantBlock: {
    gap: 8,
    alignItems: 'stretch',
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    backgroundColor: Theme.colors.surfaceContainerHigh,
    borderBottomLeftRadius: 6,
  },
  assistantText: {
    fontFamily: Theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: Theme.colors.onSurface,
  },
  feedbackRow: {
    flexDirection: 'row',
    marginTop: -6,
  },
  feedbackButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  typingText: {
    fontFamily: Theme.fonts.body,
    fontSize: 14,
    color: Theme.colors.onSurfaceVariant,
  },
});
