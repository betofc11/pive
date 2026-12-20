import { normalizeWorkoutPlan, WORKOUT_PLAN_INSTRUCTION } from './workoutPlan';
import { TRAINING_RULES } from '../prompts/training';

it('the instruction starts with the training rules and no longer asks for YouTube links', () => {
  expect(WORKOUT_PLAN_INSTRUCTION.startsWith(TRAINING_RULES)).toBe(true);
  expect(WORKOUT_PLAN_INSTRUCTION).not.toMatch(/youtube/i);
});

describe('normalizeWorkoutPlan', () => {
  const plan = normalizeWorkoutPlan({
    name: 'Push Pull Legs',
    days: [
      {
        name: 'Día 1: Push',
        exercises: [
          {
            name: 'Bench press',
            sets: 4,
            reps: '8-10',
            description: 'Baja controlado',
            muscleGroups: ['Pecho', 'Brazos', 'Tríceps', 'Pecho'],
            youtubeUrl: 'https://www.youtube.com/results?search_query=bench',
          },
        ],
      },
      { name: '', exercises: [{ name: 'Sentadillas', sets: '5', reps: '5', description: '', muscleGroups: ['Piernas'] }] },
      { name: 'Descanso', exercises: [] },
    ],
  });

  it('uses canonical names, limits muscle groups to the list and drops youtubeUrl', () => {
    expect(plan.days[0].exercises[0]).toEqual({
      name: 'Press de banca',
      sets: '4',
      reps: '8-10',
      description: 'Baja controlado',
      muscleGroups: ['Pecho', 'Brazos'],
    });
    expect(plan.days[1].exercises[0].name).toBe('Sentadilla');
  });

  it('names a day without a name by its position and keeps rest days', () => {
    expect(plan.days.map((day) => day.name)).toEqual(['Día 1: Push', 'Día 2', 'Descanso']);
  });
});

describe('normalizeWorkoutPlan with blocks', () => {
  const plan = normalizeWorkoutPlan({
    name: '10k + fuerza',
    days: [
      {
        name: 'Día 1: Pierna + suave',
        blocks: [
          { kind: 'strength', exercises: [{ name: 'squat', sets: 4, reps: '6', description: '', muscleGroups: ['Piernas'] }], runType: null, durationMin: null },
          { kind: 'run', runType: 'easy', durationMin: 30, distanceKm: null, targetPace: '6:00', zone: 2, intervals: null, notes: null },
          { kind: 'mobility', durationMin: null },
          { kind: 'swim', durationMin: 20 },
        ],
      },
      { name: 'Día 2: Series', blocks: [{ kind: 'run', runType: 'intervals', intervals: { reps: 6, work: '400 m', rest: '90 s' } }] },
      { name: 'Descanso', blocks: [] },
    ],
  });

  it('keeps the known blocks, cleaned, and canonical names', () => {
    expect(plan.days[0].blocks).toEqual([
      { kind: 'strength', exercises: [{ name: 'Sentadilla', sets: '4', reps: '6', description: '', muscleGroups: ['Piernas'] }] },
      { kind: 'run', runType: 'easy', durationMin: 30, targetPace: '6:00/km', zone: 2 },
    ]);
    expect(plan.days[1].blocks).toEqual([{ kind: 'run', runType: 'intervals', intervals: { reps: 6, work: '400 m', rest: '90 s' } }]);
    expect(plan.days[2]).toEqual({ name: 'Descanso', blocks: [], exercises: [] });
  });

  it('repeats the strength exercises as `exercises` for apps before phase 4', () => {
    expect(plan.days[0].exercises.map((e) => e.name)).toEqual(['Sentadilla']);
    expect(plan.days[1].exercises).toEqual([]);
  });

  it('the instruction asks for blocks', () => {
    expect(WORKOUT_PLAN_INSTRUCTION).toMatch(/strength/);
    expect(WORKOUT_PLAN_INSTRUCTION).toMatch(/mobility/);
  });
});
