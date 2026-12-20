// Chat sessions (diseno §6.4), pure: when a session is reused, what the model sees of it, when it's summarized and
// consolidated, and the actions the app asks for. No SDK imports (only types), so the root Jest can test it.
import type { Content } from "@google/genai";
import {
  CHAT_QUICK_ACTIONS,
  type ChatActionRequest,
  type ChatMessage,
  type ChatQuickAction,
  type ChatRequest,
  type CoachSession,
  type MealProposal,
} from "../shared/api";
import { isSessionActive } from "../shared/chat";
import { isClockTime, isDateKey } from "../shared/dates";
import { isMacros } from "../shared/macros";
import { isMealSlot } from "../shared/meals/slots";
import { parseRoutineSuggestion } from "../ai/tasks/routine";

export { SESSION_IDLE_MS } from "../shared/chat";
/** With more user turns than this not yet summarized, the oldest ones go into the summary… */
export const SUMMARY_TRIGGER_TURNS = 10;
/** …and these last turns stay word for word (so the summary isn't called on every message) */
export const KEEP_TURNS_AFTER_SUMMARY = 6;
/** A session is consolidated into the memory after this long without messages */
export const CONSOLIDATION_IDLE_MS = 30 * 60 * 1000;
/** Sessions per run of the scheduled consolidation */
export const CONSOLIDATION_BATCH = 50;
export const MAX_MESSAGE_CHARS = 2000;

/** The memory notice of the first chat (diseno §4.7) */
export const MEMORY_NOTICE_TEXT =
  "Pive recuerda lo importante que le cuentas (alergias, gustos, lesiones, horarios) para darte mejores consejos. Puedes verlo, editarlo o desactivarlo en Perfil → Lo que Pive sabe de ti.";

// ---------------------------------------------------------------------------------------------------------------
// Reading what Firestore has (any age or shape)

const asNumber = (value: unknown, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

function parseMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== "string" || typeof m.text !== "string") return null;
  if (m.role !== "user" && m.role !== "assistant" && m.role !== "notice") return null;
  const message: ChatMessage = { id: m.id, role: m.role, text: m.text, createdAt: asNumber(m.createdAt) };
  if (m.feedback === "up" || m.feedback === "down") message.feedback = m.feedback;
  if (Array.isArray(m.proposalIds)) {
    const ids = m.proposalIds.filter((id): id is string => typeof id === "string");
    if (ids.length > 0) message.proposalIds = ids;
  }
  if (m.routineSuggestion && typeof m.routineSuggestion === "object") message.routineSuggestion = parseRoutineSuggestion(m.routineSuggestion);
  return message;
}

function parseProposal(raw: unknown): MealProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || typeof p.name !== "string" || !isMealSlot(p.slot) || !isMacros(p.macros)) return null;
  const status = p.status === "logged" || p.status === "dismissed" ? p.status : "pending";
  return { id: p.id, slot: p.slot, name: p.name, macros: p.macros, ingredients: Array.isArray(p.ingredients) ? p.ingredients : [], status };
}

/** A session document as Firestore has it, or null if it isn't one */
export function parseCoachSession(raw: unknown): CoachSession | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (!isDateKey(s.localDate)) return null;
  const session: CoachSession = {
    localDate: s.localDate,
    startedAt: asNumber(s.startedAt),
    lastMessageAt: asNumber(s.lastMessageAt),
    messages: Array.isArray(s.messages) ? s.messages.map(parseMessage).filter((m): m is ChatMessage => m !== null) : [],
    proposals: Array.isArray(s.proposals) ? s.proposals.map(parseProposal).filter((p): p is MealProposal => p !== null) : [],
    consolidated: s.consolidated === true || s.consolidated === "skipped" ? s.consolidated : false,
  };
  if (typeof s.summary === "string" && s.summary.trim()) session.summary = s.summary;
  if (typeof s.summarizedUpTo === "number") session.summarizedUpTo = s.summarizedUpTo;
  if (typeof s.consolidatedUpTo === "number") session.consolidatedUpTo = s.consolidatedUpTo;
  return session;
}

// ---------------------------------------------------------------------------------------------------------------
// Requests

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateChatRequest(body: unknown): Validated<ChatRequest> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const message = typeof b.message === "string" ? b.message.trim() : "";
  if (!message) return { ok: false, error: "message is required" };
  if (message.length > MAX_MESSAGE_CHARS) return { ok: false, error: `message is longer than ${MAX_MESSAGE_CHARS} characters` };
  if (!isDateKey(b.localDate) || !isClockTime(b.localTime)) return { ok: false, error: "localDate (YYYY-MM-DD) and localTime (HH:mm) are required" };
  if (b.quickAction !== undefined && !(CHAT_QUICK_ACTIONS as readonly unknown[]).includes(b.quickAction)) {
    return { ok: false, error: "invalid quickAction" };
  }
  if (b.sessionId !== undefined && (typeof b.sessionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(b.sessionId))) {
    return { ok: false, error: "invalid sessionId" };
  }
  const value: ChatRequest = { message, localDate: b.localDate, localTime: b.localTime };
  if (b.quickAction !== undefined) value.quickAction = b.quickAction as ChatQuickAction;
  if (typeof b.sessionId === "string") value.sessionId = b.sessionId;
  return { ok: true, value };
}

const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export function validateChatAction(body: unknown): Validated<ChatActionRequest> {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isId(b.sessionId)) return { ok: false, error: "sessionId is required" };
  if (b.action === "feedback") {
    if (!isId(b.messageId)) return { ok: false, error: "messageId is required" };
    if (b.value !== "up" && b.value !== "down" && b.value !== null) return { ok: false, error: "value must be up, down or null" };
    return { ok: true, value: { sessionId: b.sessionId, action: "feedback", messageId: b.messageId, value: b.value } };
  }
  if (b.action === "proposal") {
    if (!isId(b.proposalId)) return { ok: false, error: "proposalId is required" };
    if (b.status !== "logged" && b.status !== "dismissed") return { ok: false, error: "status must be logged or dismissed" };
    return { ok: true, value: { sessionId: b.sessionId, action: "proposal", proposalId: b.proposalId, status: b.status } };
  }
  return { ok: false, error: "action must be feedback or proposal" };
}

/**
 * The change an action makes to a session: only Pive's messages get feedback (null takes it away). Null if the
 * message or proposal isn't in the session.
 */
export function applyChatAction(
  session: CoachSession,
  action: ChatActionRequest,
): Pick<CoachSession, "messages"> | Pick<CoachSession, "proposals"> | null {
  if (action.action === "feedback") {
    const index = session.messages.findIndex((m) => m.id === action.messageId && m.role === "assistant");
    if (index < 0) return null;
    const messages = session.messages.map((m, i) => {
      if (i !== index) return m;
      const { feedback: _old, ...rest } = m;
      return action.value ? { ...rest, feedback: action.value } : rest;
    });
    return { messages };
  }
  const index = session.proposals.findIndex((p) => p.id === action.proposalId);
  if (index < 0) return null;
  return { proposals: session.proposals.map((p, i) => (i === index ? { ...p, status: action.status } : p)) };
}

// ---------------------------------------------------------------------------------------------------------------
// The session of a message

/** Whether a new message goes into this session (the app uses the same rule to show it) */
export const canReuseSession = (session: CoachSession | null, localDate: string, now: number): session is CoachSession =>
  isSessionActive(session, localDate, now);

/**
 * The first messages of a new session: today's advice as Pive's first message, and the memory notice the first
 * time the user chats (while the memory is on).
 */
export function initialMessages(input: { aiAdvice?: unknown; showMemoryNotice: boolean; now: number; newId: () => string }): ChatMessage[] {
  const messages: ChatMessage[] = [];
  if (typeof input.aiAdvice === "string" && input.aiAdvice.trim()) {
    messages.push({ id: input.newId(), role: "assistant", text: input.aiAdvice.trim(), createdAt: input.now });
  }
  if (input.showMemoryNotice) {
    messages.push({ id: input.newId(), role: "notice", text: MEMORY_NOTICE_TEXT, createdAt: input.now });
  }
  return messages;
}

/** Index of the first message the model sees word for word (the ones before are in the summary) */
const firstUnsummarized = (session: CoachSession) =>
  typeof session.summarizedUpTo === "number" && session.summary ? Math.min(session.summarizedUpTo + 1, session.messages.length) : 0;

/**
 * The messages to summarize before answering: with more than SUMMARY_TRIGGER_TURNS user turns the model still sees
 * word for word, everything before the last KEEP_TURNS_AFTER_SUMMARY turns. Null if there's nothing to summarize.
 * `upTo` is the index of the last message that goes into the summary.
 */
export function planSummary(session: CoachSession): { messages: ChatMessage[]; upTo: number } | null {
  const start = firstUnsummarized(session);
  const userIndexes = session.messages.map((m, i) => (i >= start && m.role === "user" ? i : -1)).filter((i) => i >= 0);
  if (userIndexes.length <= SUMMARY_TRIGGER_TURNS) return null;
  const keepFrom = userIndexes[userIndexes.length - KEEP_TURNS_AFTER_SUMMARY];
  const messages = session.messages.slice(start, keepFrom).filter((m) => m.role !== "notice");
  return { messages, upTo: keepFrom - 1 };
}

/** What the model sees word for word: everything after the summary, without the app's notices */
export function historyForModel(session: CoachSession): ChatMessage[] {
  return session.messages.slice(firstUnsummarized(session)).filter((m) => m.role !== "notice");
}

const QUICK_ACTION_HINTS: Record<ChatQuickAction, string> = {
  ate_out: 'Tocó el atajo "Comí fuera". Si no dice qué comió ni cuánto, pregúntaselo en una frase antes de estimar.',
  next_meal: "Tocó el atajo de su próxima comida: recomiéndale una opción de su plan y déjasela lista con proposePlanOption.",
  protein: 'Tocó el atajo "Me falta proteína": dale 2 o 3 formas concretas de cubrirla hoy, con cantidades.',
  trained: 'Tocó el atajo "Entrené hoy": revisa su entreno con getTraining y ajusta lo que le recomiendas comer.',
  ate_missed:
    "Tocó \"Otra cosa\" (o \"Sí, lo comí\" sin opciones del plan) en una comida SIN CONFIRMAR: pregúntale qué comió y déjaselo listo para registrar en ese tiempo, con proposePlanOption si fue una opción de su plan o con estimateMeal y proposeMealLog si no.",
};

/**
 * The conversation for the model: the user's context (and the summary) in the first turn, the history, and the new
 * message. Consecutive turns of the same role are merged, so they always alternate.
 */
export function buildChatContents(input: {
  context: string;
  summary?: string;
  history: ChatMessage[];
  message: string;
  quickAction?: ChatQuickAction;
}): Content[] {
  const first = [`CONTEXTO DEL USUARIO (úsalo para responder; no lo repitas entero):\n${input.context}`];
  if (input.summary) first.push(`RESUMEN DE LO QUE YA HABLARON HOY:\n${input.summary}`);
  const turns: Content[] = [{ role: "user", parts: [{ text: first.join("\n\n") }] }];
  for (const m of input.history) turns.push({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.text }] });
  const hint = input.quickAction ? `(${QUICK_ACTION_HINTS[input.quickAction]})\n` : "";
  turns.push({ role: "user", parts: [{ text: `${hint}${input.message}` }] });

  const merged: Content[] = [];
  for (const turn of turns) {
    const last = merged[merged.length - 1];
    if (last && last.role === turn.role) last.parts = [...(last.parts ?? []), ...(turn.parts ?? [])];
    else merged.push({ role: turn.role, parts: [...(turn.parts ?? [])] });
  }
  return merged;
}

// ---------------------------------------------------------------------------------------------------------------
// Consolidation ("while you sleep", diseno §4.3)

/** Not consolidated yet and 30 min without messages (the scheduled query asks the same) */
export function isConsolidationDue(session: CoachSession, now: number): boolean {
  return session.consolidated === false && session.lastMessageAt < now - CONSOLIDATION_IDLE_MS;
}

/** What the user wrote since the last consolidation, and the index the next one starts from */
export function messagesToConsolidate(session: CoachSession): { texts: string[]; upTo: number } {
  const from = Math.max(0, session.consolidatedUpTo ?? 0);
  const texts = session.messages.slice(from).filter((m) => m.role === "user").map((m) => m.text);
  return { texts, upTo: session.messages.length };
}
