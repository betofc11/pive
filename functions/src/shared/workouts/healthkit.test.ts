import { type HealthKitWorkoutLike, mapHealthKitWorkout, mergeHealthKitSamples } from './healthkit';

const run: HealthKitWorkoutLike = {
  id: 'A1B2',
  activityName: 'Running',
  distance: 3.2,
  start: '2026-12-20T06:30:00.000-0600',
  end: '2026-12-20T07:05:00.000-0600',
  duration: 32 * 60,
};

describe('mapHealthKitWorkout', () => {
  it('maps a run: miles to km, the time without pauses and the real hours', () => {
    const finishedAt = Date.parse('2026-12-20T13:05:00.000Z');
    expect(mapHealthKitWorkout(run)).toEqual({
      id: 'hk-A1B2',
      externalId: 'A1B2',
      source: 'healthkit',
      dayName: 'Carrera',
      startedAt: Date.parse('2026-12-20T12:30:00.000Z'),
      finishedAt,
      date: '2026-12-20T13:05:00.000Z',
      exercises: [],
      blocks: [{ kind: 'run', runType: 'easy', done: true, result: { distanceKm: 5.15, durationMin: 32 } }],
      summary: { strengthDone: 0, strengthTotal: 0, runKm: 5.2, runMin: 32 },
    });
  });

  it('uses the elapsed time without a duration, and leaves the distance out when there is none', () => {
    const { duration: _duration, ...noDuration } = run;
    expect(mapHealthKitWorkout({ ...noDuration, distance: 0 })?.blocks).toEqual([
      { kind: 'run', runType: 'easy', done: true, result: { durationMin: 35 } },
    ]);
  });

  it('reads dates in UTC too', () => {
    expect(mapHealthKitWorkout({ ...run, start: '2026-12-20T12:30:00.000Z', end: '2026-12-20T13:05:00.000+0000' })?.startedAt).toBe(
      Date.parse('2026-12-20T12:30:00.000Z'),
    );
  });

  it('gives null for other activities, broken dates and runs under a minute', () => {
    expect(mapHealthKitWorkout({ ...run, activityName: 'Cycling' })).toBeNull();
    expect(mapHealthKitWorkout({ ...run, activityName: 'Walking' })).toBeNull();
    expect(mapHealthKitWorkout({ ...run, start: 'ayer' })).toBeNull();
    expect(mapHealthKitWorkout({ ...run, end: run.start })).toBeNull();
    expect(mapHealthKitWorkout({ ...run, duration: 20 })).toBeNull();
    expect(mapHealthKitWorkout({ ...run, id: '' })).toBeNull();
  });
});

it('mergeHealthKitSamples: one entry per workout, with the duration when some reading has it', () => {
  const { duration: _duration, ...sample } = run;
  const noMetadata = { ...sample, id: 'C3' };
  expect(mergeHealthKitSamples([sample, noMetadata], [run])).toEqual([run, noMetadata]);
  expect(mergeHealthKitSamples([], [run])).toEqual([run]);
});
