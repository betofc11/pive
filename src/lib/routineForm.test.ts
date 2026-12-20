import { DEFAULT_ROUTINE_FORM, routineFormFromParams, routineRequestFromForm, routineSuggestionParams } from './routineForm';

describe('routineRequestFromForm', () => {
  it('sends only what was filled in, cleaned', () => {
    expect(routineRequestFromForm(DEFAULT_ROUTINE_FORM)).toEqual({
      ok: true,
      request: { goal: 'mixed', level: 'intermediate', daysPerWeek: 4, minutesPerSession: 60 },
    });
    expect(routineRequestFromForm({ ...DEFAULT_ROUTINE_FORM, goal: '10k', runKm: ' 12,5 ', easyPace: '6:15', notes: ' corro  temprano ' })).toEqual({
      ok: true,
      request: { goal: '10k', level: 'intermediate', daysPerWeek: 4, minutesPerSession: 60, currentRunKmPerWeek: 12.5, easyPace: '6:15/km', notes: 'corro temprano' },
    });
  });

  it('says what to fix', () => {
    expect(routineRequestFromForm({ ...DEFAULT_ROUTINE_FORM, runKm: 'mucho' })).toMatchObject({ ok: false, error: expect.stringMatching(/km/) });
    expect(routineRequestFromForm({ ...DEFAULT_ROUTINE_FORM, easyPace: '6.15' })).toMatchObject({ ok: false, error: expect.stringMatching(/ritmo/) });
    expect(routineRequestFromForm({ ...DEFAULT_ROUTINE_FORM, notes: 'x'.repeat(301) })).toMatchObject({ ok: false });
  });
});

describe('routineFormFromParams', () => {
  it('prefills what is valid and keeps the default for the rest', () => {
    expect(routineFormFromParams({ goal: '10k', level: 'pro', daysPerWeek: '4', minutesPerSession: '50', currentRunKmPerWeek: '15', easyPace: '6:00/km', notes: 'rodilla' })).toEqual({
      ...DEFAULT_ROUTINE_FORM,
      goal: '10k',
      daysPerWeek: 4,
      minutesPerSession: 45,
      runKm: '15',
      easyPace: '6:00',
      notes: 'rodilla',
    });
  });

  it('caps the days at the largest option and ignores junk', () => {
    expect(routineFormFromParams({ daysPerWeek: 7, minutesPerSession: 'x', currentRunKmPerWeek: '-2' })).toEqual({ ...DEFAULT_ROUTINE_FORM, daysPerWeek: 6 });
    expect(routineFormFromParams({})).toEqual(DEFAULT_ROUTINE_FORM);
  });
});

describe('routineSuggestionParams', () => {
  it('turns a suggestion into route params that prefill the same form', () => {
    const params = routineSuggestionParams({ goal: 'half', daysPerWeek: 5, easyPace: '6:00/km', notes: 'sin saltos' }, 42);
    expect(params).toEqual({ generate: '42', goal: 'half', daysPerWeek: '5', easyPace: '6:00/km', notes: 'sin saltos' });
    expect(routineFormFromParams(params)).toEqual({ ...DEFAULT_ROUTINE_FORM, goal: 'half', daysPerWeek: 5, easyPace: '6:00', notes: 'sin saltos' });
  });
});
