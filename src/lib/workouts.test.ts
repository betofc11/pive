import type { ActiveWorkoutSessionV2, WorkoutDayV2 } from '../../functions/src/shared/workouts/types';
import {
  buildManualRun,
  buildSession,
  completedFromSession,
  formatRunResult,
  markBlock,
  parseDurationMin,
  recentDateKeys,
  recentDateLabel,
  runResultFromInputs,
  toggleExercise,
} from './workouts';

const day: WorkoutDayV2 = {
  name: 'Día 2 - Pierna + carrera',
  blocks: [
    { kind: 'strength', exercises: [{ name: 'Sentadilla', sets: '4', reps: '6', description: '' }, { name: 'Zancadas', sets: '3', reps: '10', description: '' }] },
    { kind: 'run', runType: 'easy', durationMin: 30, distanceKm: 5 },
    { kind: 'mobility', durationMin: 10 },
  ],
};

describe('session steps', () => {
  const session = buildSession(day, 1000);

  it('starts every block and exercise not done', () => {
    expect(session.blocks.map((b) => (b.kind === 'strength' ? b.exercises.map((e) => e.done) : b.done))).toEqual([[false, false], false, false]);
    expect(session).toMatchObject({ dayName: day.name, startedAt: 1000 });
  });

  it('toggles one exercise, and leaves the session as it was for a wrong index or block', () => {
    const toggled = toggleExercise(session, 0, 1);
    expect(toggled.blocks[0]).toMatchObject({ exercises: [{ done: false }, { done: true }] });
    expect(toggleExercise(toggled, 0, 1).blocks[0]).toMatchObject({ exercises: [{ done: false }, { done: false }] });
    expect(toggleExercise(session, 1, 0)).toBe(session);
    expect(toggleExercise(session, 9, 0)).toBe(session);
  });

  it('marks a run done with its result, and drops the result when unmarked', () => {
    const done = markBlock(session, 1, true, { distanceKm: 5.3, durationMin: 31, rpe: 5 });
    expect(done.blocks[1]).toEqual({ kind: 'run', runType: 'easy', durationMin: 30, distanceKm: 5, done: true, result: { distanceKm: 5.3, durationMin: 31, rpe: 5 } });
    expect(markBlock(done, 1, false).blocks[1]).toEqual({ kind: 'run', runType: 'easy', durationMin: 30, distanceKm: 5, done: false });
    expect(markBlock(session, 1, true, {}).blocks[1]).not.toHaveProperty('result');
  });

  it('marks mobility, and leaves strength blocks alone', () => {
    expect(markBlock(session, 2, true).blocks[2]).toEqual({ kind: 'mobility', durationMin: 10, done: true });
    expect(markBlock(session, 0, true)).toBe(session);
  });

  it('builds the history entry with summary, source and the strength exercises', () => {
    const finished: ActiveWorkoutSessionV2 = markBlock(toggleExercise(session, 0, 0), 1, true, { distanceKm: 5.3 });
    const workout = completedFromSession('u1', finished, 5000);
    expect(workout).toMatchObject({
      id: '1000',
      userId: 'u1',
      dayName: day.name,
      startedAt: 1000,
      finishedAt: 5000,
      date: new Date(5000).toISOString(),
      source: 'app',
      summary: { strengthDone: 1, strengthTotal: 2, runKm: 5.3, runMin: 30 },
    });
    expect(workout.exercises.map((e) => e.name)).toEqual(['Sentadilla', 'Zancadas']);
    expect(workout.blocks).toBe(finished.blocks);
  });
});

describe('buildManualRun', () => {
  const now = new Date(2026, 11, 20, 18, 30);

  it("ends today's run now, and starts it its minutes before", () => {
    const workout = buildManualRun('u1', { date: '2026-12-20', runType: 'easy', distanceKm: 6, durationMin: 35, rpe: 4 }, now)!;
    expect(workout).toMatchObject({
      id: `manual-${now.getTime()}`,
      userId: 'u1',
      dayName: 'Carrera suave',
      source: 'manual',
      finishedAt: now.getTime(),
      startedAt: now.getTime() - 35 * 60_000,
      exercises: [],
      blocks: [{ kind: 'run', runType: 'easy', done: true, result: { distanceKm: 6, durationMin: 35, rpe: 4 } }],
      summary: { strengthDone: 0, strengthTotal: 0, runKm: 6, runMin: 35 },
    });
  });

  it("ends another day's run at noon of that day", () => {
    const workout = buildManualRun('u1', { date: '2026-12-18', runType: 'long', distanceKm: 14 }, now)!;
    expect(workout.finishedAt).toBe(new Date(2026, 11, 18, 12).getTime());
    expect(workout.startedAt).toBe(workout.finishedAt);
    expect(workout.dayName).toBe('Carrera larga');
  });

  it('needs a valid past date and a distance or a time', () => {
    expect(buildManualRun('u1', { date: '2026-12-18', runType: 'easy', rpe: 5 }, now)).toBeNull();
    expect(buildManualRun('u1', { date: '2026-12-21', runType: 'easy', distanceKm: 5 }, now)).toBeNull();
    expect(buildManualRun('u1', { date: '2026-02-31', runType: 'easy', distanceKm: 5 }, now)).toBeNull();
    expect(buildManualRun('u1', { date: 'ayer', runType: 'easy', distanceKm: 5 }, now)).toBeNull();
  });
});

describe('run result inputs', () => {
  it('reads minutes, mm:ss and h:mm:ss', () => {
    expect(parseDurationMin('32')).toBe(32);
    expect(parseDurationMin('32,5')).toBe(32.5);
    expect(parseDurationMin('32:15')).toBe(32.3);
    expect(parseDurationMin('1:05:30')).toBe(65.5);
    expect(parseDurationMin('0')).toBeNull();
    expect(parseDurationMin('media hora')).toBeNull();
    expect(parseDurationMin('32:75')).toBeNull();
  });

  it('builds the result from what was typed, every field optional', () => {
    expect(runResultFromInputs({ distance: '5,2', time: '31:00', rpe: '6' })).toEqual({ ok: true, result: { distanceKm: 5.2, durationMin: 31, rpe: 6 } });
    expect(runResultFromInputs({ distance: '', time: '', rpe: '' })).toEqual({ ok: true, result: undefined });
    expect(runResultFromInputs({ distance: 'cinco', time: '', rpe: '' })).toMatchObject({ ok: false, error: expect.stringMatching(/distancia/) });
    expect(runResultFromInputs({ distance: '', time: 'x', rpe: '' })).toMatchObject({ ok: false, error: expect.stringMatching(/tiempo/) });
    expect(runResultFromInputs({ distance: '', time: '', rpe: '11' })).toMatchObject({ ok: false, error: expect.stringMatching(/RPE/) });
  });

  it('formats a logged result', () => {
    expect(formatRunResult({ distanceKm: 5.2, durationMin: 31.3, rpe: 6 })).toBe('5,2 km · 31 min · RPE 6');
    expect(formatRunResult(undefined)).toBe('');
  });
});

describe('recent dates', () => {
  const now = new Date(2026, 11, 2, 8, 0); // Wed Dec 2

  it('lists the last days, today first, across a month', () => {
    expect(recentDateKeys(now, 4)).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29']);
  });

  it('labels them', () => {
    expect(['2026-12-02', '2026-12-01', '2026-11-30'].map((k) => recentDateLabel(k, now))).toEqual(['Hoy', 'Ayer', 'Lun 30']);
  });
});
