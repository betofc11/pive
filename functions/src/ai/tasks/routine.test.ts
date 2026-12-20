import type { CoachMemory, MemoryFact } from '../../shared/memory/memory';
import { PIVE_CORE } from '../prompts/core';
import { TRAINING_RULES } from '../prompts/training';
import { bestRecordLines, runVolumeFromKm, buildRoutinePrompt, normalizeRoutine, ROUTINE_INSTRUCTION, routineMemoryLines, validateRoutineRequest } from './routine';

const base = { strengthGoal: 'muscle', runGoal: '10k', daysPerWeek: 4 };

describe('validateRoutineRequest', () => {
  it('accepts the form and cleans its optional fields', () => {
    expect(
      validateRoutineRequest({
        ...base,
        gymMinutes: 75,
        gymExperience: '1_3y',
        runVolume: '10_25',
        easyPace: '6:00',
        notes: '  rodilla   sensible ',
        localDate: '2026-12-20',
      }),
    ).toEqual({
      ok: true,
      value: { strengthGoal: 'muscle', runGoal: '10k', daysPerWeek: 4, gymMinutes: 75, gymExperience: '1_3y', runVolume: '10_25', easyPace: '6:00/km', notes: 'rodilla sensible' },
    });
    expect(validateRoutineRequest({ ...base, easyPace: '', notes: '' })).toEqual({ ok: true, value: base });
  });

  it('takes a single goal, and drops the fields of the side that was not asked for', () => {
    expect(validateRoutineRequest({ runGoal: 'half', daysPerWeek: 3, gymMinutes: 90, gymExperience: 'new', runVolume: 'none' })).toEqual({
      ok: true,
      value: { runGoal: 'half', daysPerWeek: 3, runVolume: 'none' },
    });
    expect(validateRoutineRequest({ strengthGoal: 'fat_loss', daysPerWeek: 3, gymMinutes: 45, runVolume: 'over_25', easyPace: '5:30' })).toEqual({
      ok: true,
      value: { strengthGoal: 'fat_loss', daysPerWeek: 3, gymMinutes: 45 },
    });
  });

  it('reads the first form (an app not updated yet)', () => {
    expect(validateRoutineRequest({ goal: 'mixed', daysPerWeek: 4, minutesPerSession: 60, level: 'beginner', currentRunKmPerWeek: 15 })).toEqual({
      ok: true,
      value: { strengthGoal: 'strength', runGoal: 'fitness', daysPerWeek: 4, gymMinutes: 60, gymExperience: 'new', runVolume: '10_25' },
    });
    expect(validateRoutineRequest({ goal: '5k', daysPerWeek: 3, minutesPerSession: 45, level: 'advanced', currentRunKmPerWeek: 0 })).toEqual({
      ok: true,
      value: { runGoal: '5k', daysPerWeek: 3, runVolume: 'none' },
    });
  });

  it.each([
    [{ daysPerWeek: 4 }, /strengthGoal or runGoal/],
    [{ ...base, strengthGoal: 'bulk' }, /strengthGoal/],
    [{ ...base, runGoal: 'ultra' }, /runGoal/],
    [{ ...base, daysPerWeek: 1 }, /daysPerWeek/],
    [{ ...base, daysPerWeek: 3.5 }, /daysPerWeek/],
    [{ ...base, gymMinutes: 300 }, /gymMinutes/],
    [{ ...base, gymExperience: 'pro' }, /gymExperience/],
    [{ ...base, runVolume: 'mucho' }, /runVolume/],
    [{ ...base, easyPace: 'rápido' }, /easyPace/],
    [{ ...base, notes: 'x'.repeat(301) }, /notes/],
    [{ goal: 'marathon', daysPerWeek: 4 }, /strengthGoal or runGoal/],
    [null, /strengthGoal or runGoal/],
  ])('rejects %p', (body, error) => {
    const result = validateRoutineRequest(body);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(error);
  });
});

describe('the prompt', () => {
  it('starts with the core and the training rules, hybrid principles included', () => {
    expect(ROUTINE_INSTRUCTION.startsWith(`${PIVE_CORE}\n\n${TRAINING_RULES}\n\n`)).toBe(true);
    expect(TRAINING_RULES).toMatch(/descarga cada 3 o 4 semanas/);
    expect(TRAINING_RULES).toMatch(/día después de pierna pesada/);
  });

  const fact = (key: string, category: MemoryFact['category'], text: string): MemoryFact => ({
    key, category, text, source: 'chat', createdAt: 1, updatedAt: 1, lastConfirmedAt: 1,
  });
  const memory: CoachMemory = {
    enabled: true,
    updatedAt: 1,
    facts: {
      'food.pan': fact('food.pan', 'food', 'No le gusta el pan cuadrado'),
      'equipment.casa': fact('equipment.casa', 'equipment', 'Entrena en casa con mancuernas hasta 20 kg'),
      'injury.rodilla': fact('injury.rodilla', 'injury', 'Molestia en la rodilla derecha'),
    },
  };

  it('takes only injuries, schedule and equipment from the memory', () => {
    expect(routineMemoryLines(memory)).toEqual(['- Lesión: Molestia en la rodilla derecha', '- Equipo: Entrena en casa con mancuernas hasta 20 kg']);
    expect(routineMemoryLines(null)).toEqual([]);
  });

  it('keeps the best record per exercise, by canonical name, most recent first', () => {
    const lines = bestRecordLines([
      { exercise: 'Bench press', weight: 70, reps: 5, date: '2026-10-01' },
      { exercise: 'Press de banca', weight: 80, reps: 3, date: '2026-11-01' },
      { exercise: 'Sentadilla', weight: 100, date: '2026-12-01' },
      { exercise: 'Roto', weight: 'mucho' },
    ]);
    expect(lines).toEqual(['- Sentadilla: 100 kg', '- Press de banca: 80 kg × 3']);
    expect(bestRecordLines([{ exercise: 'A', weight: 1, date: '1' }, { exercise: 'B', weight: 1, date: '2' }], 1)).toEqual(['- B: 1 kg']);
  });

  it('writes the form, the notes, the memory and the records', () => {
    const prompt = buildRoutinePrompt({
      request: { strengthGoal: 'muscle', runGoal: '10k', daysPerWeek: 4, gymMinutes: 60, notes: 'Prefiero correr temprano' },
      memoryLines: ['- Lesión: Molestia en la rodilla derecha'],
      recordLines: [],
    });
    expect(prompt).toContain('- Gimnasio, objetivo: Ganar músculo');
    expect(prompt).toContain('- Gimnasio, minutos por sesión (máximo): 60');
    expect(prompt).toContain('- Gimnasio, tiempo entrenando: no lo dijo');
    expect(prompt).toContain('- Carrera, objetivo: Prepararse para un 10k');
    expect(prompt).toContain('- Carrera, lo que corre hoy: no lo dijo');
    expect(prompt).toContain('NOTAS DEL USUARIO (sus palabras)\nPrefiero correr temprano');
    expect(prompt).toContain('- Lesión: Molestia en la rodilla derecha');
    expect(prompt).toContain('No tiene récords.');
  });

  it('says which side was not asked for, and gives running no time', () => {
    const prompt = buildRoutinePrompt({ request: { runGoal: 'half', daysPerWeek: 4, runVolume: '10_25' }, memoryLines: [], recordLines: [] });
    expect(prompt).toContain('- Gimnasio: no lo pidió');
    expect(prompt).toContain('- Carrera, lo que corre hoy: Entre 10 y 25 km por semana');
    expect(prompt).not.toMatch(/minutos/);
    expect(buildRoutinePrompt({ request: { strengthGoal: 'maintain', daysPerWeek: 3 }, memoryLines: [], recordLines: [] })).toContain('- Carrera: no la pidió');
  });
});

it('runVolumeFromKm buckets the first form\'s km', () => {
  expect([0, 0.5, 10, 10.5, 25, 40].map(runVolumeFromKm)).toEqual(['none', 'up_to_10', 'up_to_10', '10_25', '10_25', 'over_25']);
});

describe('normalizeRoutine', () => {
  const request = { runGoal: '10k' as const, daysPerWeek: 2 };

  it('drops rest days, cuts to the days asked for and keeps only blocks', () => {
    const routine = normalizeRoutine(
      {
        name: '10k + fuerza',
        rationale: 'Dos días separados.',
        days: [
          { name: 'Día 1', blocks: [{ kind: 'run', runType: 'easy', durationMin: 30 }] },
          { name: 'Descanso', blocks: [] },
          { name: 'Día 2', blocks: [{ kind: 'strength', exercises: [{ name: 'squat', sets: '3', reps: '8', description: '', muscleGroups: ['Piernas'] }] }] },
          { name: 'Día 3', blocks: [{ kind: 'mobility', durationMin: 10 }] },
        ],
      },
      request,
    );
    expect(routine).toEqual({
      name: '10k + fuerza',
      rationale: 'Dos días separados.',
      days: [
        { name: 'Día 1', blocks: [{ kind: 'run', runType: 'easy', durationMin: 30 }] },
        { name: 'Día 2', blocks: [{ kind: 'strength', exercises: [{ name: 'Sentadilla', sets: '3', reps: '8', description: '', muscleGroups: ['Piernas'] }] }] },
      ],
    });
  });

  it('names a routine without a name, and throws without training days', () => {
    expect(normalizeRoutine({ days: [{ name: 'D', blocks: [{ kind: 'mobility', durationMin: 10 }] }] }, request).name).toBe('Rutina · 2 días');
    expect(() => normalizeRoutine({ days: [{ name: 'D', blocks: [] }] }, request)).toThrow();
  });
});
