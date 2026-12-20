// The chat on the app side: the advice card's shortcuts and what the chat screen shows while a message is on its
// way. Pure, so Jest tests it without Firestore.
import type { ChatMessage, ChatQuickAction, ChatResponse, CoachSession, MealProposal } from '../../functions/src/shared/api';
import type { SlotStatus } from '../../functions/src/shared/meals/budget';
import type { Macros } from '../../functions/src/shared/macros';
import type { PlannedSlot } from '../../functions/src/shared/meals/slots';
import { optionMacros, planCategoriesForSlot, type PlanLike } from '../../functions/src/shared/meals/plan';

export interface ChatShortcut {
  id: ChatQuickAction;
  /** On the chip */
  label: string;
  /** What gets sent */
  message: string;
}

const NEXT_MEAL_QUESTION: Record<PlannedSlot, string> = {
  breakfast: '¿Qué desayuno?',
  morning_snack: '¿Qué meriendo?',
  lunch: '¿Qué almuerzo?',
  afternoon_snack: '¿Qué meriendo?',
  dinner: '¿Qué ceno?',
};

/** "Me falta proteína" shows while more than this share of the day's protein is left */
export const LOW_PROTEIN_SHARE = 0.3;

/**
 * The advice card's shortcuts (diseno §6.1), calculated in code: "Comí fuera" always, one for the next meal still
 * to come, "Me falta proteína" while more than ~30% is left, and "Entrené hoy" after a finished workout.
 */
export function chatShortcuts(input: {
  /** computeSlotStatuses(...) of today; null without macro goals */
  statuses: { slots: SlotStatus[]; remaining: Macros; next: PlannedSlot | null } | null;
  goals: Macros | null | undefined;
  trainedToday: boolean;
}): ChatShortcut[] {
  const shortcuts: ChatShortcut[] = [{ id: 'ate_out', label: 'Comí fuera', message: 'Comí fuera' }];
  const next = input.statuses?.next;
  if (next) shortcuts.push({ id: 'next_meal', label: NEXT_MEAL_QUESTION[next], message: NEXT_MEAL_QUESTION[next] });
  const goal = input.goals?.protein ?? 0;
  if (input.statuses && goal > 0 && input.statuses.remaining.protein > goal * LOW_PROTEIN_SHARE) {
    shortcuts.push({ id: 'protein', label: 'Me falta proteína', message: 'Me falta proteína, ¿qué puedo comer?' });
  }
  if (input.trainedToday) shortcuts.push({ id: 'trained', label: 'Entrené hoy', message: 'Entrené hoy, ¿cómo ajusto mi comida?' });
  return shortcuts;
}

export interface ChatSessionDoc extends CoachSession {
  id: string;
}

/** A message sent and not yet in the session the screen reads */
export interface PendingTurn {
  text: string;
  sentAt: number;
  /** The server's answer, once it came (the session's snapshot may come before or after it) */
  response?: ChatResponse;
}

export interface ChatViewMessage extends ChatMessage {
  /** In a saved session: it can get 👍/👎 */
  saved: boolean;
}

export interface ChatView {
  messages: ChatViewMessage[];
  proposals: MealProposal[];
  /** The session the actions (feedback, proposals) go to; null before the first message */
  sessionId: string | null;
  /** Pive is writing */
  waiting: boolean;
}

/** Whether the pending turn is already in the session (then the screen forgets it) */
export function isPendingSaved(session: ChatSessionDoc | null, pending: PendingTurn | null): boolean {
  const response = pending?.response;
  return !!response && session?.id === response.sessionId && session.messages.some((m) => m.id === response.reply.id);
}

/**
 * What the chat shows: the active session (today's, with a message in the last 6 h), or today's advice as the
 * first message of the one about to start; then the message on its way and its answer until the session has it.
 * `error` goes last, as a notice.
 */
export function chatView(input: {
  /** Only if it's still active (isSessionActive) */
  session: ChatSessionDoc | null;
  advice?: string | null;
  pending: PendingTurn | null;
  error?: string | null;
}): ChatView {
  const { session, pending } = input;
  const messages: ChatViewMessage[] = session
    ? session.messages.map((m) => ({ ...m, saved: true }))
    : input.advice?.trim()
      ? [{ id: 'advice', role: 'assistant', text: input.advice.trim(), createdAt: 0, saved: false }]
      : [];
  const proposals = session ? [...session.proposals] : [];
  let sessionId = session?.id ?? null;
  let waiting = false;

  const answered = pending?.response;
  if (pending && !isPendingSaved(session, pending)) {
    messages.push({ id: 'pending', role: 'user', text: pending.text, createdAt: pending.sentAt, saved: false });
    if (answered) {
      messages.push({ ...answered.reply, saved: false });
      proposals.push(...answered.proposals);
      sessionId = answered.sessionId;
    } else {
      waiting = true;
    }
  }
  if (input.error) messages.push({ id: 'error', role: 'notice', text: input.error, createdAt: Date.now(), saved: false });
  return { messages, proposals, sessionId, waiting };
}

/** The proposals of one of Pive's messages, in the order it made them */
export function proposalsOf(message: ChatMessage, proposals: MealProposal[]): MealProposal[] {
  if (!message.proposalIds?.length) return [];
  const byId = new Map(proposals.map((p) => [p.id, p]));
  return message.proposalIds.map((id) => byId.get(id)).filter((p): p is MealProposal => p !== undefined);
}

/** A reply as plain text: the model sometimes marks bold with ** even when asked not to */
export const displayText = (text: string) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[*•]\s+/gm, '- ');

const ATE_QUESTION: Record<PlannedSlot, string> = {
  breakfast: '¿Desayunaste?',
  morning_snack: '¿Comiste tu merienda de la mañana?',
  lunch: '¿Almorzaste?',
  afternoon_snack: '¿Comiste tu merienda de la tarde?',
  dinner: '¿Cenaste?',
};

const ATE_MESSAGE: Record<PlannedSlot, string> = {
  breakfast: 'Sí desayuné, pero no lo registré',
  morning_snack: 'Sí comí mi merienda de la mañana, pero no la registré',
  lunch: 'Sí almorcé, pero no lo registré',
  afternoon_snack: 'Sí comí mi merienda de la tarde, pero no la registré',
  dinner: 'Sí cené, pero no lo registré',
};

export interface UnconfirmedMeal {
  slot: PlannedSlot;
  /** "¿Desayunaste?" */
  question: string;
  /** What "Otra cosa" sends to the chat */
  ateMessage: string;
  /** Slots still to confirm, this one included */
  remaining: number;
}

/**
 * The next slot to confirm: its time passed with nothing logged and no answer yet (`missed`). Pive asks instead of
 * assuming it wasn't eaten. Null if there's none.
 *
 * The app asks one at a time, like a queue: once answered, the next comes in. In the order of the day, so a day with
 * nothing logged reads as it went (desayuno, then almuerzo…).
 */
export function unconfirmedMeal(statuses: { slots: SlotStatus[] } | null | undefined): UnconfirmedMeal | null {
  const missed = (statuses?.slots ?? []).filter((s) => s.state === 'missed');
  const first = missed[0];
  return first
    ? { slot: first.slot, question: ATE_QUESTION[first.slot], ateMessage: ATE_MESSAGE[first.slot], remaining: missed.length }
    : null;
}

export interface LoggableOption {
  /** Its number in the plan ("Opción 2") */
  number: number;
  title: string;
  macros: Macros;
}

/**
 * The plan options of a slot that can be logged with one tap ("Sí, lo comí" → "Opción 2"): those of its main
 * category with macros, with their number in the plan. Empty without a plan for the slot.
 */
export function planOptionsForSlot(plan: PlanLike | null | undefined, slot: PlannedSlot): LoggableOption[] {
  const main = planCategoriesForSlot(plan, slot)[0];
  if (!main) return [];
  return (main.category.options ?? []).flatMap((option, i) => {
    const macros = optionMacros(option);
    return macros ? [{ number: i + 1, title: option.title, macros }] : [];
  });
}
