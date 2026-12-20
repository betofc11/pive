import {
  type ActiveWorkoutSessionV2,
  describeRunTarget,
  formatWorkoutSummary,
  normalizeActiveSession,
  normalizePace,
  normalizeRunResult,
  normalizeWorkoutBlock,
  normalizeWorkoutDay,
  normalizeWorkoutDays,
  sessionExercises,
  sessionHasProgress,
  summarizeSession,
  toActiveBlock,
  type WorkoutExercise,
} from './types';

const bench: WorkoutExercise = { name: 'Press de banca', sets: '4', reps: '8', description: 'Controlado', muscleGroups: ['Pecho'] };
const dips: WorkoutExercise = { name: 'Fondos', sets: '3', reps: '12', description: '', youtubeUrl: 'https://youtu.be/x' };

describe('normalizeWorkoutDay', () => {
  it('reads a day saved before phase 4 as one strength block', () => {
    expect(normalizeWorkoutDay({ name: 'Día 1 - Pecho', exercises: [bench, dips] })).toEqual({
      name: 'Día 1 - Pecho',
      blocks: [{ kind: 'strength', exercises: [bench, dips] }],
    });
  });

  it('keeps a v2 day as it is', () => {
    const day = {
      name: 'Día 2 - Carrera',
      blocks: [
        { kind: 'run' as const, runType: 'intervals' as const, durationMin: 45, zone: 4 as const, intervals: { reps: 6, work: '400 m', rest: '90 s' } },
        { kind: 'strength' as const, exercises: [bench] },
        { kind: 'mobility' as const, durationMin: 10, notes: 'Caderas' },
      ],
    };
    expect(normalizeWorkoutDay(day)).toEqual(day);
  });

  it('prefers blocks when a day has both', () => {
    const day = { name: 'D', blocks: [{ kind: 'mobility' as const, durationMin: 15 }], exercises: [bench] };
    expect(normalizeWorkoutDay(day).blocks).toEqual([{ kind: 'mobility', durationMin: 15 }]);
  });

  it('keeps an empty day (a rest day) with no blocks', () => {
    expect(normalizeWorkoutDay({ name: 'Descanso', exercises: [] })).toEqual({ name: 'Descanso', blocks: [] });
    expect(normalizeWorkoutDay({ name: 'Descanso' })).toEqual({ name: 'Descanso', blocks: [] });
    expect(normalizeWorkoutDay({ name: 'Descanso', blocks: [] })).toEqual({ name: 'Descanso', blocks: [] });
  });

  it('names a day without a name by its position', () => {
    expect(normalizeWorkoutDays([{ blocks: [] }, { name: '  ', blocks: [] }]).map((d) => d.name)).toEqual(['Día 1', 'Día 2']);
  });

  it('reads anything that is not a list of days as no days', () => {
    expect(normalizeWorkoutDays(undefined)).toEqual([]);
    expect(normalizeWorkoutDays([null, 'x'])).toEqual([]);
  });
});

describe('normalizeWorkoutBlock', () => {
  it('drops unknown kinds, run types and empty strength blocks', () => {
    expect(normalizeWorkoutBlock({ kind: 'swim', durationMin: 30 })).toBeNull();
    expect(normalizeWorkoutBlock({ kind: 'run', runType: 'fartlek' })).toBeNull();
    expect(normalizeWorkoutBlock({ kind: 'strength', exercises: [] })).toBeNull();
    expect(normalizeWorkoutBlock({ kind: 'mobility' })).toBeNull();
  });

  it('cleans a run: numbers, pace, zone and intervals', () => {
    expect(
      normalizeWorkoutBlock({
        kind: 'run',
        runType: 'easy',
        durationMin: '40',
        distanceKm: 6.04,
        targetPace: '5:45',
        zone: 7,
        intervals: { reps: 0, work: '400 m', rest: '' },
        notes: '  conversacional ',
      }),
    ).toEqual({ kind: 'run', runType: 'easy', durationMin: 40, distanceKm: 6, targetPace: '5:45/km', notes: 'conversacional' });
  });

  it('drops strength exercises without a name', () => {
    expect(normalizeWorkoutBlock({ kind: 'strength', exercises: [{ name: '' }, { name: 'Plancha', sets: 3, reps: '30 s' }] })).toEqual({
      kind: 'strength',
      exercises: [{ name: 'Plancha', sets: '3', reps: '30 s', description: '' }],
    });
  });
});

describe('normalizePace', () => {
  it.each([
    ['5:30', '5:30/km'],
    ['5:30/km', '5:30/km'],
    ['05:30 min/km', '5:30/km'],
    ['5:30 /km', '5:30/km'],
  ])('%p → %p', (input, expected) => expect(normalizePace(input)).toBe(expected));

  it.each(['rápido', '5:75', '0:30', '45:00', '', 5.5])('drops %p', (input) => expect(normalizePace(input)).toBeUndefined());
});

describe('normalizeActiveSession', () => {
  it('reads a session in progress saved before phase 4, keeping what was done', () => {
    const legacy = {
      dayName: 'Día 1 - Pecho',
      startedAt: 1000,
      exercises: [
        { ...bench, done: true },
        { ...dips, done: false },
      ],
    };
    expect(normalizeActiveSession(legacy)).toEqual({
      dayName: 'Día 1 - Pecho',
      startedAt: 1000,
      blocks: [{ kind: 'strength', exercises: [{ ...bench, done: true }, { ...dips, done: false }] }],
    });
  });

  it('keeps a v2 session with its results', () => {
    const session: ActiveWorkoutSessionV2 = {
      dayName: 'Mixto',
      startedAt: 5,
      blocks: [
        { kind: 'run', runType: 'easy', durationMin: 30, done: true, result: { distanceKm: 5.2, durationMin: 31, rpe: 4 } },
        { kind: 'mobility', durationMin: 10, done: false },
      ],
    };
    expect(normalizeActiveSession(session)).toEqual(session);
  });

  it('drops a result with nothing valid', () => {
    const session = normalizeActiveSession({ dayName: 'X', startedAt: 1, blocks: [{ kind: 'run', runType: 'easy', done: true, result: { rpe: 0 } }] });
    expect(session.blocks[0]).toEqual({ kind: 'run', runType: 'easy', done: true });
  });
});

describe('toActiveBlock', () => {
  it('starts every block not done', () => {
    expect(toActiveBlock({ kind: 'strength', exercises: [bench] })).toEqual({ kind: 'strength', exercises: [{ ...bench, done: false }] });
    expect(toActiveBlock({ kind: 'run', runType: 'long', distanceKm: 14 })).toEqual({ kind: 'run', runType: 'long', distanceKm: 14, done: false });
  });
});

describe('summarizeSession', () => {
  const mixed: ActiveWorkoutSessionV2 = {
    dayName: 'Mixto',
    startedAt: 0,
    blocks: [
      { kind: 'strength', exercises: [{ ...bench, done: true }, { ...dips, done: true }, { ...bench, done: false }] },
      { kind: 'run', runType: 'easy', distanceKm: 5, durationMin: 30, done: true, result: { distanceKm: 5.24, durationMin: 29.6 } },
      { kind: 'run', runType: 'intervals', distanceKm: 3, durationMin: 20, done: true },
      { kind: 'run', runType: 'long', distanceKm: 12, done: false },
      { kind: 'mobility', durationMin: 10, done: true },
      { kind: 'strength', exercises: [{ ...dips, done: true }, { ...dips, done: false }] },
    ],
  };

  it('counts exercises, and the km and minutes of the runs done (the result, or the plan)', () => {
    expect(summarizeSession(mixed)).toEqual({ strengthDone: 3, strengthTotal: 5, runKm: 8.2, runMin: 50, mobilityMin: 10 });
  });

  it('leaves out run and mobility when none was done', () => {
    expect(summarizeSession({ dayName: 'F', startedAt: 0, blocks: [{ kind: 'strength', exercises: [{ ...bench, done: true }] }, { kind: 'mobility', durationMin: 5, done: false }] })).toEqual({
      strengthDone: 1,
      strengthTotal: 1,
    });
  });

  it('says whether anything was done, and lists the strength exercises', () => {
    expect(sessionHasProgress(mixed)).toBe(true);
    expect(sessionHasProgress({ dayName: 'X', startedAt: 0, blocks: [toActiveBlock({ kind: 'mobility', durationMin: 5 }), toActiveBlock({ kind: 'strength', exercises: [bench] })] })).toBe(false);
    expect(sessionHasProgress({ dayName: 'X', startedAt: 0, blocks: [{ kind: 'mobility', durationMin: 5, done: true }] })).toBe(true);
    expect(sessionExercises(mixed)).toHaveLength(5);
  });
});

describe('formatWorkoutSummary', () => {
  it('shows only the parts the session had', () => {
    expect(formatWorkoutSummary({ strengthDone: 4, strengthTotal: 5, runKm: 5 })).toBe('4/5 ejercicios · 5 km');
    expect(formatWorkoutSummary({ strengthDone: 0, strengthTotal: 0, runMin: 35, mobilityMin: 10 })).toBe('35 min de carrera · 10 min movilidad');
    expect(formatWorkoutSummary({ strengthDone: 0, strengthTotal: 0 })).toBe('');
    expect(formatWorkoutSummary({ strengthDone: 0, strengthTotal: 0, runKm: 4.6 }, ',')).toBe('4,6 km');
  });
});

describe('describeRunTarget', () => {
  it('lists the target of a run', () => {
    expect(describeRunTarget({ kind: 'run', runType: 'easy', durationMin: 40, distanceKm: 6, targetPace: '5:45/km', zone: 2 })).toBe('Suave · 40 min · 6 km · 5:45/km · Z2');
    expect(describeRunTarget({ kind: 'run', runType: 'intervals', intervals: { reps: 6, work: '400 m', rest: '90 s' } })).toBe('Intervalos · 6 × 400 m (90 s)');
    expect(describeRunTarget({ kind: 'run', runType: 'long', distanceKm: 12.5 }, ',')).toBe('Largo · 12,5 km');
  });
});

describe('normalizeRunResult', () => {
  it('keeps valid numbers and clamps the RPE', () => {
    expect(normalizeRunResult({ distanceKm: '5,236', durationMin: 31.25, rpe: 7 })).toEqual({ distanceKm: 5.24, durationMin: 31.3, rpe: 7 });
    expect(normalizeRunResult({ distanceKm: -1, rpe: 11 })).toBeUndefined();
    expect(normalizeRunResult({ rpe: 0.4 })).toBeUndefined();
  });
});
