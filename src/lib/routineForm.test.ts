import {
  DEFAULT_ROUTINE_FORM,
  routineFormFromParams,
  routineRequestFromForm,
  routineSuggestionParams,
  visibleRoutineFields,
  type RoutineForm,
} from './routineForm';

const hybrid: RoutineForm = { ...DEFAULT_ROUTINE_FORM, strengthGoal: 'muscle', runGoal: '10k', gymExperience: '1_3y', runVolume: '10_25' };

describe('visibleRoutineFields', () => {
  it('shows each side only once its goal is picked, and the pace only if they already run', () => {
    expect(visibleRoutineFields(DEFAULT_ROUTINE_FORM)).toEqual({ gym: false, run: false, easyPace: false });
    expect(visibleRoutineFields({ ...DEFAULT_ROUTINE_FORM, strengthGoal: 'fat_loss' })).toEqual({ gym: true, run: false, easyPace: false });
    expect(visibleRoutineFields({ ...DEFAULT_ROUTINE_FORM, runGoal: 'start', runVolume: 'none' })).toEqual({ gym: false, run: true, easyPace: false });
    expect(visibleRoutineFields(hybrid)).toEqual({ gym: true, run: true, easyPace: true });
  });
});

describe('routineRequestFromForm', () => {
  it('sends only what is shown, cleaned', () => {
    expect(routineRequestFromForm({ ...hybrid, easyPace: '6:15', notes: ' corro  temprano ' })).toEqual({
      ok: true,
      request: { strengthGoal: 'muscle', runGoal: '10k', daysPerWeek: 4, gymMinutes: 60, gymExperience: '1_3y', runVolume: '10_25', easyPace: '6:15/km', notes: 'corro temprano' },
    });
    // Running only: no gym minutes or experience, even if they were picked before
    expect(routineRequestFromForm({ ...hybrid, strengthGoal: 'none', runGoal: 'half', runVolume: 'none', easyPace: '6:15' })).toEqual({
      ok: true,
      request: { runGoal: 'half', daysPerWeek: 4, runVolume: 'none' },
    });
    expect(routineRequestFromForm({ ...hybrid, runGoal: 'none', gymMinutes: 90 })).toEqual({
      ok: true,
      request: { strengthGoal: 'muscle', daysPerWeek: 4, gymMinutes: 90, gymExperience: '1_3y' },
    });
  });

  it('says what to fix', () => {
    expect(routineRequestFromForm(DEFAULT_ROUTINE_FORM)).toMatchObject({ ok: false, error: expect.stringMatching(/gimnasio, corriendo/) });
    expect(routineRequestFromForm({ ...hybrid, gymExperience: null })).toMatchObject({ ok: false, error: expect.stringMatching(/llevas entrenando/) });
    expect(routineRequestFromForm({ ...hybrid, runVolume: null })).toMatchObject({ ok: false, error: expect.stringMatching(/corres hoy/) });
    expect(routineRequestFromForm({ ...hybrid, easyPace: '6.15' })).toMatchObject({ ok: false, error: expect.stringMatching(/ritmo/) });
    expect(routineRequestFromForm({ ...hybrid, notes: 'x'.repeat(301) })).toMatchObject({ ok: false });
  });
});

describe('routineFormFromParams', () => {
  it('prefills what is valid and keeps the default for the rest', () => {
    expect(
      routineFormFromParams({ strengthGoal: 'bulk', runGoal: '10k', daysPerWeek: '4', gymMinutes: '50', runVolume: 'up_to_10', easyPace: '6:00/km', notes: 'rodilla' }),
    ).toEqual({
      ...DEFAULT_ROUTINE_FORM,
      runGoal: '10k',
      daysPerWeek: 4,
      gymMinutes: 45,
      runVolume: 'up_to_10',
      easyPace: '6:00',
      notes: 'rodilla',
    });
  });

  it('caps the days at the largest option and ignores junk', () => {
    expect(routineFormFromParams({ daysPerWeek: 7, gymMinutes: 'x', gymExperience: 'pro' })).toEqual({ ...DEFAULT_ROUTINE_FORM, daysPerWeek: 6 });
    expect(routineFormFromParams({})).toEqual(DEFAULT_ROUTINE_FORM);
  });
});

describe('routineSuggestionParams', () => {
  it('turns a suggestion into route params that prefill the same form', () => {
    const params = routineSuggestionParams({ strengthGoal: 'strength', runGoal: 'half', daysPerWeek: 5, gymExperience: 'over_3y', easyPace: '6:00/km', notes: 'sin saltos' }, 42);
    expect(params).toEqual({ generate: '42', strengthGoal: 'strength', runGoal: 'half', daysPerWeek: '5', gymExperience: 'over_3y', easyPace: '6:00/km', notes: 'sin saltos' });
    expect(routineFormFromParams(params)).toEqual({
      ...DEFAULT_ROUTINE_FORM,
      strengthGoal: 'strength',
      runGoal: 'half',
      daysPerWeek: 5,
      gymExperience: 'over_3y',
      easyPace: '6:00',
      notes: 'sin saltos',
    });
  });
});
