import { chatShortcuts, chatView, displayText, isPendingSaved, planOptionsForSlot, proposalsOf, unconfirmedMeal, type ChatSessionDoc } from './chat';
import type { SlotStatus } from '../../functions/src/shared/meals/budget';
import type { ChatResponse } from '../../functions/src/shared/api';

const m = (calories: number, protein: number, carbs: number, fats: number) => ({ calories, protein, carbs, fats });
const goals = m(2000, 150, 200, 60);
const statuses = (next: 'lunch' | 'dinner' | null, remainingProtein: number) => ({ slots: [], remaining: m(800, remainingProtein, 90, 20), next });

describe('chatShortcuts', () => {
  it('"Comí fuera" always; the next meal; protein while more than 30% is left; the workout if there was one', () => {
    expect(chatShortcuts({ statuses: statuses('lunch', 100), goals, trainedToday: true }).map((s) => s.label)).toEqual([
      'Comí fuera',
      '¿Qué almuerzo?',
      'Me falta proteína',
      'Entrené hoy',
    ]);
  });

  it('depends on the next meal, the protein left and the workout', () => {
    expect(chatShortcuts({ statuses: statuses('dinner', 45), goals, trainedToday: false })).toEqual([
      { id: 'ate_out', label: 'Comí fuera', message: 'Comí fuera' },
      { id: 'next_meal', label: '¿Qué ceno?', message: '¿Qué ceno?' },
    ]);
    // 45 g is exactly 30%: not shown; 46 g is
    expect(chatShortcuts({ statuses: statuses(null, 46), goals, trainedToday: false }).map((s) => s.id)).toEqual(['ate_out', 'protein']);
  });

  it('without goals, only "Comí fuera" (and the workout)', () => {
    expect(chatShortcuts({ statuses: null, goals: null, trainedToday: true }).map((s) => s.id)).toEqual(['ate_out', 'trained']);
  });
});

const proposal = { id: 'p1', slot: 'lunch' as const, name: 'Tacos', macros: m(600, 30, 50, 30), ingredients: [], status: 'pending' as const };
const session: ChatSessionDoc = {
  id: 's1',
  localDate: '2026-12-20',
  startedAt: 1,
  lastMessageAt: 3,
  messages: [
    { id: 'a', role: 'assistant', text: 'Para el almuerzo, tu opción 2.', createdAt: 1 },
    { id: 'b', role: 'user', text: 'Comí fuera', createdAt: 2 },
    { id: 'c', role: 'assistant', text: 'Te dejo los tacos listos.', createdAt: 3, proposalIds: ['p1'] },
  ],
  proposals: [proposal],
  consolidated: false,
};
const response = (sessionId = 's1'): ChatResponse => ({
  sessionId,
  reply: { id: 'r', role: 'assistant', text: 'Para la cena, tu opción 1.', createdAt: 5, proposalIds: ['p2'] },
  proposals: [{ ...proposal, id: 'p2', slot: 'dinner' }],
  remainingToday: 40,
});

describe('chatView', () => {
  it("without an active session, today's advice is the first message (no feedback on it)", () => {
    expect(chatView({ session: null, advice: '  Tu opción 2.  ', pending: null })).toEqual({
      messages: [{ id: 'advice', role: 'assistant', text: 'Tu opción 2.', createdAt: 0, saved: false }],
      proposals: [],
      sessionId: null,
      waiting: false,
    });
    expect(chatView({ session: null, advice: '', pending: null }).messages).toEqual([]);
  });

  it('the active session as it is, its messages can get feedback', () => {
    const view = chatView({ session, advice: 'otro consejo', pending: null });
    expect(view.messages.map((msg) => [msg.id, msg.saved])).toEqual([
      ['a', true],
      ['b', true],
      ['c', true],
    ]);
    expect(view.sessionId).toBe('s1');
  });

  it('a message on its way shows at once, with Pive writing; then its answer until the session has it', () => {
    const sending = chatView({ session, pending: { text: '¿Y la cena?', sentAt: 4 } });
    expect(sending.messages.slice(-1)[0]).toMatchObject({ id: 'pending', role: 'user', text: '¿Y la cena?' });
    expect(sending.waiting).toBe(true);

    const answered = chatView({ session, pending: { text: '¿Y la cena?', sentAt: 4, response: response() } });
    expect(answered.messages.slice(-2).map((msg) => msg.id)).toEqual(['pending', 'r']);
    expect(answered.proposals.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(answered.waiting).toBe(false);

    const saved = { ...session, messages: [...session.messages, { id: 'u', role: 'user' as const, text: '¿Y la cena?', createdAt: 4 }, response().reply] };
    expect(isPendingSaved(saved, { text: '¿Y la cena?', sentAt: 4, response: response() })).toBe(true);
    expect(chatView({ session: saved, pending: { text: '¿Y la cena?', sentAt: 4, response: response() } }).messages.map((msg) => msg.id)).toEqual([
      'a',
      'b',
      'c',
      'u',
      'r',
    ]);
  });

  it('a new session (the server started one) takes the actions to its id', () => {
    const view = chatView({ session: null, advice: 'Tu opción 2.', pending: { text: 'Hola', sentAt: 4, response: response('s2') } });
    expect(view.sessionId).toBe('s2');
    expect(view.messages.map((msg) => msg.id)).toEqual(['advice', 'pending', 'r']);
    expect(isPendingSaved(session, { text: 'Hola', sentAt: 4, response: response('s2') })).toBe(false);
  });

  it('an error goes last, as a notice', () => {
    const view = chatView({ session, pending: null, error: 'Llegaste al límite de hoy, se reinicia mañana.' });
    expect(view.messages.slice(-1)[0]).toMatchObject({ role: 'notice', text: 'Llegaste al límite de hoy, se reinicia mañana.' });
  });
});

it("proposalsOf: the proposals of one of Pive's messages", () => {
  expect(proposalsOf(session.messages[2], session.proposals)).toEqual([proposal]);
  expect(proposalsOf(session.messages[0], session.proposals)).toEqual([]);
  expect(proposalsOf({ ...session.messages[2], proposalIds: ['p1', 'gone'] }, session.proposals)).toEqual([proposal]);
});

it('displayText drops the bold marks and keeps the lists readable', () => {
  expect(displayText('Haz tu **opción 2**:\n* 40 g de queso\n• 1 tortilla')).toBe('Haz tu opción 2:\n- 40 g de queso\n- 1 tortilla');
});

describe('unconfirmedMeal', () => {
  const status = (slot: SlotStatus['slot'], state: SlotStatus['state']) => ({ slot, state }) as SlotStatus;

  it('asks about one meal at a time, in the order of the day, and says how many are left', () => {
    const slots = [status('breakfast', 'missed'), status('lunch', 'missed'), status('afternoon_snack', 'missed'), status('dinner', 'next')];
    expect(unconfirmedMeal({ slots })).toEqual({ slot: 'breakfast', question: '¿Desayunaste?', ateMessage: 'Sí desayuné, pero no lo registré', remaining: 3 });
    // Once breakfast is answered, lunch comes next
    const answered = [status('breakfast', 'skipped'), status('lunch', 'missed'), status('afternoon_snack', 'missed'), status('dinner', 'next')];
    expect(unconfirmedMeal({ slots: answered })).toMatchObject({ slot: 'lunch', question: '¿Almorzaste?', remaining: 2 });
  });

  it('nothing to ask once logged or answered with "No lo comí"', () => {
    expect(unconfirmedMeal({ slots: [status('breakfast', 'logged'), status('lunch', 'skipped'), status('dinner', 'next')] })).toBeNull();
    expect(unconfirmedMeal(null)).toBeNull();
  });
});

describe('planOptionsForSlot', () => {
  const plan = {
    meals: [
      {
        type: 'Desayuno',
        slot: 'breakfast' as const,
        options: [
          { title: 'Gallo pinto con huevo', macros: m(420, 22, 50, 14) },
          { title: 'Sin macros' },
          { title: 'Omelette', ingredients: [{ name: 'Huevo', quantity: 2, unit: 'unidad', macros: m(140, 12, 1, 10) }] },
        ],
      },
      { type: 'Cena', slot: 'dinner' as const, options: [{ title: 'Pescado con arroz', macros: m(450, 35, 40, 12) }] },
      { type: 'Snack nocturno', slot: 'dinner' as const, options: [{ title: 'Yogur', macros: m(150, 12, 10, 3) }] },
    ],
  };

  it('the options with macros, with their number in the plan', () => {
    expect(planOptionsForSlot(plan, 'breakfast')).toEqual([
      { number: 1, title: 'Gallo pinto con huevo', macros: m(420, 22, 50, 14) },
      { number: 3, title: 'Omelette', macros: m(140, 12, 1, 10) },
    ]);
  });

  it('only the main category when the slot has two, and nothing without a plan for the slot', () => {
    expect(planOptionsForSlot(plan, 'dinner').map((o) => o.title)).toEqual(['Pescado con arroz']);
    expect(planOptionsForSlot(plan, 'lunch')).toEqual([]);
    expect(planOptionsForSlot(undefined, 'lunch')).toEqual([]);
  });
});
