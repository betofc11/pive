import { NativeModules } from 'react-native';
import { importWorkoutsFromHealthKit } from './healthKitService';

jest.mock('react-native-health', () => ({
  __esModule: true,
  default: { Constants: { Permissions: { Workout: 'Workout', DistanceWalkingRunning: 'DistanceWalkingRunning' } } },
}));

const sample = {
  id: 'a',
  activityName: 'Running',
  distance: 3.2,
  start: '2026-12-20T06:30:00.000-0600',
  end: '2026-12-20T07:05:00.000-0600',
};
const native = {
  initHealthKit: jest.fn((_permissions, callback) => callback(null)),
  getSamples: jest.fn(),
  getAnchoredWorkouts: jest.fn(),
};
const since = new Date('2026-12-01T00:00:00.000Z');

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  NativeModules.AppleHealthKit = native;
  native.getSamples.mockImplementation((_options, callback) => callback(null, [sample, { ...sample, id: 'b' }, { ...sample, id: 'c', activityName: 'Yoga' }]));
  native.getAnchoredWorkouts.mockImplementation((_options, callback) => callback(null, { anchor: 'x', data: [{ ...sample, duration: 1920 }] }));
});

it('asks to read workouts and joins both readings, only with the runs', async () => {
  const workouts = await importWorkoutsFromHealthKit(since);
  expect(native.initHealthKit.mock.calls[0][0].permissions.read).toEqual(expect.arrayContaining(['Workout', 'DistanceWalkingRunning']));
  expect(native.getSamples.mock.calls[0][0]).toMatchObject({ type: 'Workout', startDate: since.toISOString() });
  expect(workouts.map((w) => [w.externalId, w.summary.runMin])).toEqual([['a', 32], ['b', 35]]);
});

it('works with one reading, and fails if both do', async () => {
  native.getAnchoredWorkouts.mockImplementation((_options, callback) => callback({ message: 'error' }));
  await expect(importWorkoutsFromHealthKit(since)).resolves.toHaveLength(2);
  native.getSamples.mockImplementation((_options, callback) => callback({ message: 'error' }));
  await expect(importWorkoutsFromHealthKit(since)).rejects.toThrow();
});
