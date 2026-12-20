import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { X } from 'lucide-react-native';
import { useAuth } from '../src/hooks/useAuth';
import { useDailyLog } from '../src/hooks/useDailyLog';
import { useEntitlements } from '../src/hooks/useEntitlements';
import { useLatestChatSession } from '../src/hooks/useChatSession';
import { ChatMessageList } from '../src/components/chat/ChatMessageList';
import { ChatInput } from '../src/components/chat/ChatInput';
import { FoodDialog } from '../src/components/FoodDialog';
import { LocationNotice } from '../src/components/LocationNotice';
import { LimitReachedError, sendChatAction, sendChatMessage } from '../src/services/geminiService';
import { addMealToDailyLog, logPlanOption, markSlotsSkipped } from '../src/services/dailyLogService';
import { saveMealToHealthKit } from '../src/services/healthKitService';
import { refreshAutoLocation } from '../src/services/locationProfileService';
import { chatView, isPendingSaved, type PendingTurn, planOptionsForSlot, unconfirmedMeal } from '../src/lib/chat';
import { daySlotStatuses } from '../src/lib/mealSlots';
import { MissedMealPrompt } from '../src/components/chat/MissedMealPrompt';
import { chatRemainingLabel, limitReachedMessage } from '../src/lib/limits';
import { isAutoLocationStale, LOCATION_ENABLED, shouldShowLocationNotice } from '../src/lib/location';
import { getLocalDateString } from '../src/lib/utils';
import { Theme } from '../src/theme';
import { CHAT_QUICK_ACTIONS, type ChatQuickAction, type MealProposal } from '../functions/src/shared/api';
import { isSessionActive } from '../functions/src/shared/chat';
import type { MealSlot } from '../functions/src/shared/meals/slots';

const SEND_ERROR = 'No pude responderte. Revisa tu conexión e intenta de nuevo.';

const isQuickAction = (value: unknown): value is ChatQuickAction =>
  typeof value === 'string' && (CHAT_QUICK_ACTIONS as readonly string[]).includes(value);

/**
 * The chat with Pive (diseno §6.1). `?q=` sends a shortcut's message on opening (`&qa=` says which shortcut) and
 * `?focus=1` opens the keyboard. The conversation is read live from the session; the server writes it.
 */
export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const params = useLocalSearchParams<{ q?: string; qa?: string; focus?: string }>();
  const today = getLocalDateString();
  const { session: latest } = useLatestChatSession(user?.uid);
  const todayLog = useDailyLog(user?.uid, today);
  const { remaining, loading: limitsLoading } = useEntitlements();

  const [input, setInput] = useState('');
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggedIds, setLoggedIds] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<{ proposal: MealProposal; slot: MealSlot; sessionId: string } | null>(null);

  // Today's session while it's active; otherwise the advice opens the one about to start
  const active = isSessionActive(latest, today, Date.now()) ? latest : null;
  const view = chatView({ session: active, advice: todayLog?.aiAdvice, pending, error });
  const sessionDate = active?.localDate ?? today;

  // Once the session has the turn on its way, the screen forgets it
  useEffect(() => {
    if (isPendingSaved(latest, pending)) setPending(null);
  }, [latest, pending]);

  const send = async (text: string, quickAction?: ChatQuickAction) => {
    const message = text.trim();
    if (!message || view.waiting) return;
    setError(null);
    setInput('');
    const sentAt = Date.now();
    setPending({ text: message, sentAt });
    try {
      const response = await sendChatMessage({ message, sessionId: view.sessionId, quickAction });
      setPending((p) => (p?.sentAt === sentAt ? { ...p, response } : p));
    } catch (err) {
      setPending((p) => (p?.sentAt === sentAt ? null : p));
      // The text comes back to the field, so nothing typed is lost
      setInput((current) => current || message);
      setError(err instanceof LimitReachedError ? limitReachedMessage(err, today) : SEND_ERROR);
    }
  };

  // A shortcut from the advice card: sent once, then taken out of the URL (a reload must not send it again)
  const sentShortcut = useRef(false);
  useEffect(() => {
    if (sentShortcut.current || !user || typeof params.q !== 'string' || !params.q.trim()) return;
    sentShortcut.current = true;
    send(params.q, isQuickAction(params.qa) ? params.qa : undefined);
    router.setParams({ q: undefined, qa: undefined });
    // send reads the latest state when it runs; this only reacts to the URL and the user
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q, user]);

  // Location (off for now, LOCATION_ENABLED): refresh an automatic place older than 6 h when the chat opens
  const locationChecked = useRef(false);
  useEffect(() => {
    if (!LOCATION_ENABLED || locationChecked.current || !user || !profile) return;
    locationChecked.current = true;
    if (isAutoLocationStale(profile.location, Date.now())) {
      refreshAutoLocation(user.uid, { allowPrompt: true }).catch((err) => console.warn('[Location] Could not refresh it:', err));
    }
  }, [user, profile]);

  const markLogged = (proposal: MealProposal, sessionId: string) => {
    setLoggedIds((ids) => new Set(ids).add(proposal.id));
    sendChatAction({ sessionId, action: 'proposal', proposalId: proposal.id, status: 'logged' }).catch((err) =>
      console.warn('[Chat] Could not mark the proposal as logged:', err),
    );
  };

  const logProposal = async (proposal: MealProposal, slot: MealSlot) => {
    const sessionId = view.sessionId;
    if (!user || !sessionId) return;
    try {
      await addMealToDailyLog(user.uid, sessionDate, {
        id: Date.now().toString(),
        name: proposal.name,
        time: new Date().toISOString(),
        macros: proposal.macros,
        slot,
        slotSource: slot === proposal.slot ? 'suggested' : 'user',
      });
    } catch (err) {
      console.error('[Chat] Could not log the proposal:', err);
      setError('No pude registrar la comida. Intenta de nuevo.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    saveMealToHealthKit(proposal.name, proposal.macros).catch((err) => console.warn('[HealthKit] Error syncing the chat meal:', err));
    markLogged(proposal, sessionId);
  };

  const editProposal = (proposal: MealProposal, slot: MealSlot) => {
    if (view.sessionId) setEditing({ proposal, slot, sessionId: view.sessionId });
  };

  // FoodDialog resets its fields when initialData changes: one object per proposal being edited
  const editingData = useMemo(
    () =>
      editing && {
        name: editing.proposal.name,
        ingredients: editing.proposal.ingredients,
        macros: editing.proposal.macros,
        slot: editing.slot,
        saveAsFavorite: false,
      },
    [editing],
  );

  const sendFeedback = async (messageId: string, value: 'up' | 'down' | null) => {
    if (!active) return;
    await sendChatAction({ sessionId: active.id, action: 'feedback', messageId, value });
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const noMessagesLeft = !limitsLoading && remaining.chat <= 0;
  const remainingLabel = limitsLoading ? null : chatRemainingLabel(remaining.chat);
  const showLocationNotice = LOCATION_ENABLED && !!user && shouldShowLocationNotice(profile?.location, Date.now());
  // A meal whose time passed with nothing logged: the same question as on the advice card
  const missedMeal = profile?.macroGoals ? unconfirmedMeal(daySlotStatuses(todayLog, profile, true)) : null;
  const header =
    (showLocationNotice && user) || missedMeal ? (
      <>
        {showLocationNotice && user ? <LocationNotice uid={user.uid} location={profile?.location} /> : null}
        {missedMeal && user ? (
          <MissedMealPrompt
            meal={missedMeal}
            options={planOptionsForSlot(profile?.nutritionalPlan, missedMeal.slot)}
            onLogOption={async (option) => {
              await logPlanOption(user.uid, today, missedMeal.slot, option);
              saveMealToHealthKit(option.title, option.macros).catch((err) => console.warn('[HealthKit] Error syncing the plan meal:', err));
            }}
            onOther={() => send(missedMeal.ateMessage, 'ate_missed')}
            onSkipped={() => markSlotsSkipped(user.uid, today, [missedMeal.slot])}
          />
        ) : null}
      </>
    ) : null;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        <View style={styles.headerSide} />
        <Text style={styles.title} accessibilityRole="header">
          Pive
        </Text>
        <Pressable style={styles.closeButton} onPress={close} accessibilityRole="button" accessibilityLabel="Cerrar el chat">
          <X size={24} color={Theme.colors.onBackground} />
        </Pressable>
      </View>

      <ChatMessageList
        messages={view.messages}
        proposals={view.proposals}
        waiting={view.waiting}
        loggedIds={loggedIds}
        header={header}
        onFeedback={sendFeedback}
        onLogProposal={logProposal}
        onEditProposal={editProposal}
      />

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {remainingLabel && <Text style={styles.remaining}>{remainingLabel}</Text>}
        <ChatInput
          value={input}
          onChangeText={setInput}
          onSend={() => send(input)}
          sending={view.waiting}
          disabled={noMessagesLeft}
          autoFocus={params.focus === '1'}
          placeholder={noMessagesLeft ? 'Ya no te quedan mensajes hoy' : 'Escríbele a Pive…'}
        />
      </View>

      <FoodDialog
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        initialData={editingData}
        date={sessionDate}
        onSaved={() => editing && markLogged(editing.proposal, editing.sessionId)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.border,
  },
  headerSide: {
    width: 44,
  },
  title: {
    fontFamily: Theme.fonts.headline,
    fontSize: 20,
    color: Theme.colors.onBackground,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: Theme.colors.border,
    paddingTop: 4,
  },
  remaining: {
    textAlign: 'center',
    fontFamily: Theme.fonts.label,
    fontSize: 12,
    color: Theme.colors.tertiary,
    paddingTop: 6,
  },
});
