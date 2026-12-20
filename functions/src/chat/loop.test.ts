import type { Content } from '@google/genai';
import { MAX_TOOL_ROUNDS, type ModelTurn, runToolLoop } from './loop';

const text = (t: string): ModelTurn => ({ text: t, functionCalls: [] });
const calls = (...names: string[]): ModelTurn => ({
  text: '',
  functionCalls: names.map((name, i) => ({ id: `c${i}`, name, args: { n: i } })),
  content: { role: 'model', parts: [{ text: 'pensando', thoughtSignature: 'sig' }, ...names.map((name) => ({ functionCall: { name } }))] },
});

const start: Content[] = [{ role: 'user', parts: [{ text: '¿Qué ceno?' }] }];

it('answers directly when the model asks for no tools', async () => {
  const generate = jest.fn(async () => text('  Tu opción 2.  '));
  const execute = jest.fn();
  expect(await runToolLoop({ contents: start, generate, execute })).toEqual({ text: 'Tu opción 2.', calls: 1, toolCalls: [], toolErrors: [], finishReasons: ['?'] });
  expect(generate).toHaveBeenCalledWith(start, true);
  expect(execute).not.toHaveBeenCalled();
});

it("runs the tools in order and sends the model's content back as it came, with the responses", async () => {
  const order: string[] = [];
  const generate = jest.fn<Promise<ModelTurn>, [Content[], boolean]>().mockResolvedValueOnce(calls('estimateMeal', 'proposeMealLog')).mockResolvedValueOnce(text('Listo.'));
  const execute = jest.fn(async (name?: string) => {
    order.push(name!);
    return name === 'estimateMeal' ? { output: '600 kcal' } : { error: 'No tengo los macros' };
  });

  const result = await runToolLoop({ contents: start, generate, execute });
  expect(result).toEqual({
    text: 'Listo.',
    calls: 2,
    toolCalls: ['estimateMeal', 'proposeMealLog'],
    toolErrors: [{ name: 'proposeMealLog', error: 'No tengo los macros' }],
    finishReasons: ['?', '?'],
  });
  expect(order).toEqual(['estimateMeal', 'proposeMealLog']);
  expect(execute).toHaveBeenNthCalledWith(1, 'estimateMeal', { n: 0 });

  const second = generate.mock.calls[1][0];
  expect(second).toHaveLength(3);
  // The thought signature goes back untouched
  expect(second[1].parts?.[0]).toEqual({ text: 'pensando', thoughtSignature: 'sig' });
  expect(second[2]).toEqual({
    role: 'user',
    parts: [
      { functionResponse: { id: 'c0', name: 'estimateMeal', response: { output: '600 kcal' } } },
      { functionResponse: { id: 'c1', name: 'proposeMealLog', response: { error: 'No tengo los macros' } } },
    ],
  });
  // The caller's array is not touched
  expect(start).toHaveLength(1);
});

it('after 3 rounds of tools, a last call without tools forces the answer', async () => {
  const generate = jest.fn(async (_contents: Content[], allowTools: boolean) => (allowTools ? calls('getDaySummary') : text('Con lo que tengo: tu opción 1.')));
  const execute = jest.fn(async () => ({ output: 'ok' }));

  const result = await runToolLoop({ contents: start, generate, execute });
  expect(result).toMatchObject({ text: 'Con lo que tengo: tu opción 1.', calls: MAX_TOOL_ROUNDS + 1, toolCalls: Array(MAX_TOOL_ROUNDS).fill('getDaySummary') });
  expect(generate.mock.calls.map(([, allowTools]) => allowTools)).toEqual([true, true, true, false]);
});

it("if the forced answer still asks for tools, they don't run: its text is the answer", async () => {
  const generate = jest.fn(async () => ({ ...calls('getTraining'), text: 'Hoy toca pierna.' }));
  const execute = jest.fn(async () => ({ output: 'ok' }));
  const result = await runToolLoop({ contents: start, maxRounds: 0, generate, execute });
  expect(result).toMatchObject({ text: 'Hoy toca pierna.', calls: 1, toolCalls: [] });
  expect(execute).not.toHaveBeenCalled();
});

it('if the last call gives no text, the answer is the text the model wrote next to its tool calls', async () => {
  // Gemini sometimes writes the whole answer in the same turn as the proposal, then has nothing left to say
  const generate = jest
    .fn<Promise<ModelTurn>, [Content[], boolean]>()
    .mockResolvedValueOnce({ ...calls('proposePlanOption'), text: 'Haz tu opción 3. Te la dejé lista.', finishReason: 'STOP' })
    .mockResolvedValueOnce({ text: '  ', functionCalls: [], finishReason: 'STOP' });
  const result = await runToolLoop({ contents: start, generate, execute: async () => ({ output: 'Propuesta lista' }) });
  expect(result).toMatchObject({ text: 'Haz tu opción 3. Te la dejé lista.', finishReasons: ['STOP', 'STOP'], toolErrors: [] });
});

it('without the model content (an older SDK answer), rebuilds the turn from the calls', async () => {
  const generate = jest
    .fn<Promise<ModelTurn>, [Content[], boolean]>()
    .mockResolvedValueOnce({ text: '', functionCalls: [{ name: 'getTraining' }] })
    .mockResolvedValueOnce(text('Hoy toca pierna.'));
  await runToolLoop({ contents: start, generate, execute: async () => ({ output: 'Pierna' }) });
  const second = generate.mock.calls[1][0];
  expect(second[1]).toEqual({ role: 'model', parts: [{ functionCall: { name: 'getTraining' } }] });
  expect(second[2].parts?.[0]).toEqual({ functionResponse: { name: 'getTraining', response: { output: 'Pierna' } } });
});
