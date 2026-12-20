import {
  applyChatAction,
  buildChatContents,
  canReuseSession,
  CONSOLIDATION_IDLE_MS,
  historyForModel,
  initialMessages,
  isConsolidationDue,
  MEMORY_NOTICE_TEXT,
  messagesToConsolidate,
  parseCoachSession,
  planSummary,
  SESSION_IDLE_MS,
  validateChatAction,
  validateChatRequest,
} from './session';
import type { ChatMessage, CoachSession } from '../shared/api';

const NOW = Date.UTC(2026, 11, 20, 18);
const HOUR = 60 * 60 * 1000;

let ids = 0;
const newId = () => `id${++ids}`;
const msg = (role: ChatMessage['role'], text: string, createdAt = NOW): ChatMessage => ({ id: newId(), role, text, createdAt });

const session = (overrides: Partial<CoachSession> = {}): CoachSession => ({
  localDate: '2026-12-20',
  startedAt: NOW - 2 * HOUR,
  lastMessageAt: NOW - HOUR,
  messages: [],
  proposals: [],
  consolidated: false,
  ...overrides,
});

/** n user/assistant pairs */
const turns = (n: number) => Array.from({ length: n }, (_, i) => [msg('user', `pregunta ${i + 1}`), msg('assistant', `respuesta ${i + 1}`)]).flat();

describe('canReuseSession', () => {
  it('reuses the session of the same day with a message in the last 6 h', () => {
    expect(canReuseSession(session(), '2026-12-20', NOW)).toBe(true);
    expect(canReuseSession(session({ lastMessageAt: NOW - SESSION_IDLE_MS + 1 }), '2026-12-20', NOW)).toBe(true);
  });

  it('starts a new one after 6 h without messages, on another day, or without a session', () => {
    expect(canReuseSession(session({ lastMessageAt: NOW - SESSION_IDLE_MS }), '2026-12-20', NOW)).toBe(false);
    expect(canReuseSession(session({ lastMessageAt: NOW - 10 * 60 * 1000 }), '2026-12-21', NOW)).toBe(false);
    expect(canReuseSession(null, '2026-12-20', NOW)).toBe(false);
  });
});

describe('initialMessages', () => {
  it("the first message is today's advice, then the memory notice", () => {
    const messages = initialMessages({ aiAdvice: '  Para el almuerzo, tu opción 2.  ', showMemoryNotice: true, now: NOW, newId });
    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ['assistant', 'Para el almuerzo, tu opción 2.'],
      ['notice', MEMORY_NOTICE_TEXT],
    ]);
    expect(MEMORY_NOTICE_TEXT).toContain('Perfil → Lo que Pive sabe de ti');
  });

  it('without advice or once the notice was seen, nothing', () => {
    expect(initialMessages({ aiAdvice: undefined, showMemoryNotice: false, now: NOW, newId })).toEqual([]);
    expect(initialMessages({ aiAdvice: '', showMemoryNotice: false, now: NOW, newId })).toEqual([]);
    expect(initialMessages({ aiAdvice: 42, showMemoryNotice: true, now: NOW, newId }).map((m) => m.role)).toEqual(['notice']);
  });
});

describe('summary', () => {
  it('nothing to summarize with up to 10 user turns', () => {
    expect(planSummary(session({ messages: turns(10) }))).toBeNull();
  });

  it('past 10 turns, everything but the last 6 goes into the summary (notices left out)', () => {
    const messages = [msg('assistant', 'consejo'), msg('notice', 'aviso'), ...turns(11)];
    const plan = planSummary(session({ messages }))!;
    // consejo + aviso + 5 pairs; the 6th-last user turn is turn 6, at index 2 + 5 * 2 = 12
    expect(plan.upTo).toBe(11);
    expect(plan.messages.map((m) => m.text)).toEqual(['consejo', ...turns(5).map((m) => m.text)]);
    expect(plan.messages.some((m) => m.role === 'notice')).toBe(false);
  });

  it('the model sees the summary plus what comes after it; the next summary starts there', () => {
    const messages = turns(11);
    const summarized = session({ messages, summary: 'Hablaron del almuerzo.', summarizedUpTo: 9 });
    const history = historyForModel(summarized);
    expect(history[0].text).toBe('pregunta 6');
    expect(history).toHaveLength(12);
    // 6 turns seen word for word: no new summary until there are more than 10
    expect(planSummary(summarized)).toBeNull();
    expect(planSummary(session({ messages: [...messages, ...turns(5)], summary: 'x', summarizedUpTo: 9 }))?.upTo).toBe(19);
  });

  it('a summarizedUpTo without a summary (a failed call) is ignored', () => {
    expect(historyForModel(session({ messages: turns(2), summarizedUpTo: 1 }))).toHaveLength(4);
  });

  it('the history for the model never has the notices', () => {
    expect(historyForModel(session({ messages: [msg('notice', 'aviso'), msg('user', 'hola')] })).map((m) => m.role)).toEqual(['user']);
  });
});

describe('buildChatContents', () => {
  it('context first, then the history, then the new message with the shortcut hint; roles always alternate', () => {
    const contents = buildChatContents({
      context: 'COMIDAS DE HOY…',
      summary: 'Ya comió.',
      history: [msg('assistant', 'consejo'), msg('user', 'hola'), msg('assistant', '¡Hola!')],
      message: 'Comí fuera',
      quickAction: 'ate_out',
    });
    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user', 'model', 'user']);
    expect(contents[0].parts?.[0].text).toMatch(/^CONTEXTO DEL USUARIO.*\nCOMIDAS DE HOY…\n\nRESUMEN DE LO QUE YA HABLARON HOY:\nYa comió\.$/s);
    expect(contents[4].parts?.[0].text).toMatch(/^\(Tocó el atajo "Comí fuera".*\)\nComí fuera$/s);
  });

  it('merges two user turns in a row (the context and the first message)', () => {
    const contents = buildChatContents({ context: 'ctx', history: [], message: '¿Qué ceno?' });
    expect(contents).toHaveLength(1);
    expect(contents[0].parts?.map((p) => p.text)).toEqual(['CONTEXTO DEL USUARIO (úsalo para responder; no lo repitas entero):\nctx', '¿Qué ceno?']);
  });
});

describe('validateChatRequest', () => {
  const base = { message: ' ¿Qué ceno? ', localDate: '2026-12-20', localTime: '19:30' };

  it('accepts a valid request and trims the message', () => {
    expect(validateChatRequest({ ...base, quickAction: 'next_meal', sessionId: 'abc-123' })).toEqual({
      ok: true,
      value: { message: '¿Qué ceno?', localDate: '2026-12-20', localTime: '19:30', quickAction: 'next_meal', sessionId: 'abc-123' },
    });
  });

  it.each([
    [{ ...base, message: '   ' }],
    [{ ...base, message: 'x'.repeat(2001) }],
    [{ ...base, localDate: '20/12/2026' }],
    [{ ...base, localTime: '7pm' }],
    [{ ...base, quickAction: 'dance' }],
    [{ ...base, sessionId: '../other' }],
    [undefined],
  ])('rejects %p', (body) => {
    expect(validateChatRequest(body).ok).toBe(false);
  });
});

describe('chat actions', () => {
  const reply = { ...msg('assistant', 'Haz tu opción 2.'), id: 'r1' };
  const question = { ...msg('user', 'hola'), id: 'u1' };
  const proposal = { id: 'p1', slot: 'lunch' as const, name: 'Casado', macros: { calories: 600, protein: 35, carbs: 70, fats: 18 }, ingredients: [], status: 'pending' as const };
  const s = session({ messages: [question, reply], proposals: [proposal] });

  it('validates the two kinds of action', () => {
    expect(validateChatAction({ sessionId: 's1', action: 'feedback', messageId: 'r1', value: 'up' }).ok).toBe(true);
    expect(validateChatAction({ sessionId: 's1', action: 'feedback', messageId: 'r1', value: null }).ok).toBe(true);
    expect(validateChatAction({ sessionId: 's1', action: 'proposal', proposalId: 'p1', status: 'logged' }).ok).toBe(true);
    expect(validateChatAction({ sessionId: 's1', action: 'feedback', messageId: 'r1', value: 'meh' }).ok).toBe(false);
    expect(validateChatAction({ sessionId: 's1', action: 'proposal', proposalId: 'p1', status: 'pending' }).ok).toBe(false);
    expect(validateChatAction({ action: 'feedback', messageId: 'r1', value: 'up' }).ok).toBe(false);
  });

  it("feedback only goes on Pive's messages, and null takes it away", () => {
    const up = applyChatAction(s, { sessionId: 's1', action: 'feedback', messageId: 'r1', value: 'up' }) as { messages: ChatMessage[] };
    expect(up.messages[1].feedback).toBe('up');
    const cleared = applyChatAction({ ...s, messages: up.messages }, { sessionId: 's1', action: 'feedback', messageId: 'r1', value: null }) as {
      messages: ChatMessage[];
    };
    expect('feedback' in cleared.messages[1]).toBe(false);
    expect(applyChatAction(s, { sessionId: 's1', action: 'feedback', messageId: 'u1', value: 'down' })).toBeNull();
  });

  it('a proposal changes its status; an unknown one is not found', () => {
    const logged = applyChatAction(s, { sessionId: 's1', action: 'proposal', proposalId: 'p1', status: 'logged' }) as { proposals: typeof s.proposals };
    expect(logged.proposals[0].status).toBe('logged');
    expect(applyChatAction(s, { sessionId: 's1', action: 'proposal', proposalId: 'nope', status: 'logged' })).toBeNull();
  });
});

describe('consolidation', () => {
  it('a session is due once it is not consolidated and 30 min idle', () => {
    expect(isConsolidationDue(session({ lastMessageAt: NOW - CONSOLIDATION_IDLE_MS - 1 }), NOW)).toBe(true);
    expect(isConsolidationDue(session({ lastMessageAt: NOW - CONSOLIDATION_IDLE_MS + 1000 }), NOW)).toBe(false);
    expect(isConsolidationDue(session({ lastMessageAt: NOW - 2 * HOUR, consolidated: true }), NOW)).toBe(false);
    expect(isConsolidationDue(session({ lastMessageAt: NOW - 2 * HOUR, consolidated: 'skipped' }), NOW)).toBe(false);
  });

  it("only the user's messages since the last consolidation", () => {
    const messages = [msg('assistant', 'consejo'), msg('user', 'soy alérgico al maní'), msg('assistant', 'anotado'), msg('user', 'no me gusta el pan cuadrado')];
    expect(messagesToConsolidate(session({ messages }))).toEqual({ texts: ['soy alérgico al maní', 'no me gusta el pan cuadrado'], upTo: 4 });
    expect(messagesToConsolidate(session({ messages, consolidatedUpTo: 3 }))).toEqual({ texts: ['no me gusta el pan cuadrado'], upTo: 4 });
  });
});

it('parseCoachSession tolerates old or broken documents', () => {
  expect(parseCoachSession(undefined)).toBeNull();
  expect(parseCoachSession({ localDate: 'hoy' })).toBeNull();
  const parsed = parseCoachSession({
    localDate: '2026-12-20',
    messages: [
      { id: 'a', role: 'user', text: 'hola', createdAt: 1 },
      { id: 'b', role: 'robot', text: 'x' },
      null,
      { id: 'c', role: 'assistant', text: 'Listo', createdAt: 2, proposalIds: ['p', 3] },
    ],
    proposals: [{ id: 'p', slot: 'lunch', name: 'Casado', macros: { calories: 1, protein: 1, carbs: 1, fats: 1 } }, { id: 'q' }],
    consolidated: 'maybe',
  })!;
  expect(parsed.messages.map((m) => m.id)).toEqual(['a', 'c']);
  expect(parsed.messages[1].proposalIds).toEqual(['p']);
  expect(parsed.proposals).toEqual([expect.objectContaining({ id: 'p', status: 'pending', ingredients: [] })]);
  expect(parsed.consolidated).toBe(false);
});

it("parseCoachSession keeps a reply's routine suggestion, cleaned", () => {
  const parsed = parseCoachSession({
    localDate: '2026-12-20',
    messages: [{ id: 'a', role: 'assistant', text: 'Te dejé el generador listo', createdAt: 1, routineSuggestion: { goal: '10k', daysPerWeek: 4, level: 'pro' } }],
  });
  expect(parsed?.messages[0].routineSuggestion).toEqual({ runGoal: '10k', daysPerWeek: 4 });
});
