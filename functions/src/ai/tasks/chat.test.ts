import { buildSummaryContents, CHAT_INSTRUCTION, cleanReply, FALLBACK_REPLY } from './chat';
import { PIVE_CORE } from '../prompts/core';
import { NUTRITION_RULES } from '../prompts/nutrition';
import { TRAINING_RULES } from '../prompts/training';
import { CHAT_TOOL_NAMES } from '../../chat/tools';

it('the instruction starts with the shared core, nutrition and training, in that order (for the cache)', () => {
  expect(CHAT_INSTRUCTION.startsWith(`${PIVE_CORE}\n\n${NUTRITION_RULES}\n\n${TRAINING_RULES}\n\n# Tu tarea: conversar`)).toBe(true);
});

it('the instruction says when to use every tool', () => {
  for (const name of CHAT_TOOL_NAMES) expect(CHAT_INSTRUCTION).toContain(`- ${name}:`);
  expect(CHAT_INSTRUCTION).toContain('Compensar no es castigar');
});

it('the summary input integrates the previous summary and leaves out the notices', () => {
  const messages = [
    { id: '1', role: 'assistant' as const, text: 'Para el almuerzo,\n tu opción 2.', createdAt: 1 },
    { id: '2', role: 'notice' as const, text: 'Pive recuerda cosas', createdAt: 2 },
    { id: '3', role: 'user' as const, text: 'Comí tacos', createdAt: 3 },
  ];
  expect(buildSummaryContents('Desayunó avena.', messages)).toBe(
    'RESUMEN ANTERIOR:\nDesayunó avena.\n\nCONVERSACIÓN:\nPive: Para el almuerzo, tu opción 2.\nUsuario: Comí tacos',
  );
  expect(buildSummaryContents(undefined, messages.slice(2))).toBe('CONVERSACIÓN:\nUsuario: Comí tacos');
});

it('cleanReply trims, bounds the length and never saves an empty reply', () => {
  expect(cleanReply('  Hola  ')).toBe('Hola');
  expect(cleanReply('')).toBe(FALLBACK_REPLY);
  expect(cleanReply(undefined)).toBe(FALLBACK_REPLY);
  const long = cleanReply('a'.repeat(5000));
  expect(long).toHaveLength(4001);
  expect(long.endsWith('…')).toBe(true);
});
