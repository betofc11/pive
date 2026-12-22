import { mapHealthKitWorkout } from '../../functions/src/shared/workouts/healthkit';
import type { CompletedWorkout } from '../types';
import { duplicateMessage, healthImportSince, importResultMessage, planHealthImport } from './healthWorkouts';
import { buildManualRun } from './workouts';

const DAY = 86_400_000;
// Local dates, so the tests don't depend on the time zone
const start = new Date(2026, 11, 20, 6, 30);
const health = (id: string, from = start, km = 5, min = 30) =>
  mapHealthKitWorkout({
    id,
    activityName: 'Running',
    distance: km / 1.609344,
    start: from.toISOString(),
    end: new Date(from.getTime() + min * 60_000).toISOString(),
    duration: min * 60,
  })!;
const manual = (input: { distanceKm?: number; durationMin?: number }, date = '2026-12-20') =>
  buildManualRun('u1', { date, runType: 'easy', ...input }, new Date(2026, 11, 21, 9))!;
const session = (from: Date, to: Date, done = true): CompletedWorkout => ({
  id: 's1', userId: 'u1', dayName: 'Mixto', source: 'app', exercises: [],
  startedAt: from.getTime(), finishedAt: to.getTime(), date: to.toISOString(),
  blocks: [{ kind: 'run', runType: 'easy', distanceKm: 8, done }],
});

describe('healthImportSince', () => {
  const now = start.getTime();
  it('reads 30 days first, then a week before the last import, at most 90 days', () => {
    expect(healthImportSince(undefined, now).getTime()).toBe(now - 30 * DAY);
    expect(healthImportSince(now - DAY, now).getTime()).toBe(now - 8 * DAY);
    expect(healthImportSince(now - 300 * DAY, now).getTime()).toBe(now - 90 * DAY);
  });
});

describe('planHealthImport', () => {
  it('saves new runs with their owner, oldest first', () => {
    const later = health('b', new Date(2026, 11, 21, 7));
    const { toSave, duplicates } = planHealthImport('u1', [later, health('a')], []);
    expect(toSave.map((w) => [w.id, w.userId])).toEqual([['hk-a', 'u1'], ['hk-b', 'u1']]);
    expect(duplicates).toEqual([]);
  });

  it('skips a run already imported, or linked to a manual one', () => {
    const history = [{ ...health('a'), userId: 'u1' }, { ...manual({ distanceKm: 5 }), externalId: 'b' }];
    expect(planHealthImport('u1', [health('a'), health('b')], history)).toEqual({ toSave: [], duplicates: [] });
  });

  it('asks about a manual run of the same day with a similar distance, whatever its hour', () => {
    const existing = manual({ distanceKm: 5.3 }); // saved at noon
    const { toSave, duplicates } = planHealthImport('u1', [health('a')], [existing]);
    expect(toSave).toEqual([]);
    expect(duplicates).toMatchObject([{ imported: { id: 'hk-a' }, existing: { id: existing.id } }]);
  });

  it('compares the time when the manual run has no distance', () => {
    expect(planHealthImport('u1', [health('a')], [manual({ durationMin: 31 })]).duplicates).toHaveLength(1);
    expect(planHealthImport('u1', [health('a')], [manual({ durationMin: 45 })]).duplicates).toHaveLength(0);
  });

  it("doesn't ask with another distance or another day", () => {
    expect(planHealthImport('u1', [health('a')], [manual({ distanceKm: 8 })]).toSave).toHaveLength(1);
    expect(planHealthImport('u1', [health('a')], [manual({ distanceKm: 5 }, '2026-12-19')]).toSave).toHaveLength(1);
  });

  it('asks about a plan session with a run done at the same time', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);
    expect(planHealthImport('u1', [health('a')], [session(at(6, 25), at(7, 10))]).duplicates).toHaveLength(1);
    expect(planHealthImport('u1', [health('a')], [session(at(6, 25), at(7, 10), false)]).duplicates).toHaveLength(0);
    expect(planHealthImport('u1', [health('a')], [session(at(17), at(18))]).duplicates).toHaveLength(0);
  });

  it('imports once a run that two apps wrote to Apple Health', () => {
    const garmin = health('garmin');
    const strava = health('strava', new Date(start.getTime() + 60_000), 0, 29);
    expect(planHealthImport('u1', [strava, garmin], []).toSave.map((w) => w.id)).toEqual(['hk-garmin']);
    // Already imported, or linked to a manual run, from the other app
    expect(planHealthImport('u1', [garmin, strava], [{ ...strava, userId: 'u1' }])).toEqual({ toSave: [], duplicates: [] });
    expect(planHealthImport('u1', [garmin], [{ ...strava, userId: 'u1' }])).toEqual({ toSave: [], duplicates: [] });
    expect(planHealthImport('u1', [garmin, strava], [{ ...manual({ distanceKm: 5 }), externalId: 'strava' }])).toEqual({ toSave: [], duplicates: [] });
    // Back to back they are two
    expect(planHealthImport('u1', [garmin, health('b', new Date(2026, 11, 20, 7, 0))], []).toSave).toHaveLength(2);
  });

  it('matches each entry of the history once', () => {
    const { toSave, duplicates } = planHealthImport('u1', [health('a'), health('b', new Date(2026, 11, 20, 18))], [manual({ distanceKm: 5 })]);
    expect(duplicates.map((d) => d.imported.id)).toEqual(['hk-a']);
    expect(toSave.map((w) => w.id)).toEqual(['hk-b']);
  });
});

it('describes a possible duplicate and the result', () => {
  const [duplicate] = planHealthImport('u1', [health('a')], [manual({ distanceKm: 5.3 })]).duplicates;
  expect(duplicateMessage(duplicate, new Date(2026, 11, 20, 20))).toBe('En Apple Health: Hoy, 6:30 AM · 30 min · 5 km\nEn Pive: Carrera suave · 5,3 km');
  expect(importResultMessage(1, 0)).toMatch(/1 carrera /);
  expect(importResultMessage(3, 1)).toMatch(/3 carreras/);
  expect(importResultMessage(0, 1)).toMatch(/al día/);
  expect(importResultMessage(0, 0)).toMatch(/Ajustes/);
});
