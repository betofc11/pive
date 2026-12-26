import { CHAT_TOOL_DECLARATIONS, CHAT_TOOL_NAMES, createChatTools, findKnownFood, normalizeUnit, TOOL_LIMITS, type ToolContext } from './tools';
import { buildDayState, planFitsForSlot } from '../ai/context/dayState';
import { buildMealFromFit } from '../shared/meals/planFit';
import type { FoodAnalysis } from '../shared/api';
import { emptyMemory } from '../shared/memory/memory';

const m = (calories: number, protein: number, carbs: number, fats: number) => ({ calories, protein, carbs, fats });

const chickenAndPotato = {
  title: 'Pollo con papa',
  ingredients: [
    { name: 'Pechuga de pollo', quantity: 120, unit: 'g', macros: m(200, 36, 0, 5) },
    { name: 'Papa cocida', quantity: 150, unit: 'g', macros: m(131, 3, 30, 0) },
  ],
};
const riceAndBeef = {
  title: 'Arroz con carne molida',
  ingredients: [
    { name: 'Arroz blanco cocido', quantity: 100, unit: 'g', macros: m(130, 3, 28, 0) },
    { name: 'Carne molida', quantity: 120, unit: 'g', macros: m(370, 32, 0, 24) },
  ],
};
const plan = {
  name: 'Plan',
  meals: [
    // The plan's breakfast (485 kcal · P 33) has more protein than the oats logged today (380 · P 22): lunch makes up for it
    {
      type: 'Desayuno',
      slot: 'breakfast',
      options: [
        {
          title: 'Huevos con queso',
          ingredients: [
            { name: 'Queso tierno', quantity: 40, unit: 'g', macros: m(120, 7, 1, 9) },
            { name: 'Huevo entero', quantity: 3, unit: 'unidad', macros: m(215, 19, 1, 14) },
            { name: 'Pan integral', quantity: 2, unit: 'rebanada', macros: m(150, 7, 26, 2) },
          ],
        },
      ],
    },
    { type: 'Almuerzo', slot: 'lunch', options: [chickenAndPotato, riceAndBeef] },
    { type: 'Cena', slot: 'dinner', options: [{ title: 'Pescado con arroz', macros: m(450, 35, 40, 12) }] },
  ],
};
const workoutPlan = {
  name: 'Híbrido',
  days: [
    { name: 'Pierna', exercises: [{ name: 'Sentadilla', muscleGroups: ['Cuádriceps', 'Glúteos'] }, { name: 'Curl femoral', muscleGroups: ['Femoral'] }] },
    { name: 'Empuje', exercises: [{ name: 'Press de banca', muscleGroups: ['Pecho'] }] },
  ],
};
const profile = { macroGoals: m(2000, 150, 200, 60), nutritionalPlan: plan, workoutPlan };

// 11:50 in Costa Rica (UTC-6) is 17:50 UTC
const nowMs = Date.UTC(2026, 10, 13, 17, 50);
const localDate = '2026-11-13';
const localTime = '11:50';
const breakfast = { id: 'a', name: 'Avena con banano', time: '2026-11-13T13:30:00.000Z', slot: 'breakfast', macros: m(380, 22, 50, 10) };

const tacos: FoodAnalysis = {
  name: 'Tacos al pastor',
  macros: m(600, 30, 50, 30),
  ingredients: [
    { name: 'Tortilla de maíz', quantity: 3, unit: 'unidad', macros: m(200, 5, 40, 3) },
    { name: 'Carne al pastor', quantity: 150, unit: 'g', macros: m(400, 25, 10, 27) },
  ],
  assumptions: ['Asumí 3 tacos'],
  mentionedSlot: 'lunch',
};

const setup = (overrides: Partial<ToolContext> = {}) => {
  let n = 0;
  const estimate = jest.fn(async () => tacos);
  const loadDayLog = jest.fn(async () => null as Record<string, unknown> | null);
  const loadWorkouts = jest.fn(async () => [] as Array<Record<string, unknown>>);
  const ctx: ToolContext = {
    localDate,
    localTime,
    nowMs,
    profile,
    today: buildDayState({ profile, log: { meals: [breakfast] }, localDate, localTime, nowMs }),
    memory: null,
    loadDayLog,
    loadWorkouts,
    estimate,
    newId: () => `p${++n}`,
    ...overrides,
  };
  return { ...createChatTools(ctx), ctx, estimate, loadDayLog, loadWorkouts };
};

const output = (result: { output: string } | { error: string }) => {
  if ('error' in result) throw new Error(`Expected output, got error: ${result.error}`);
  return result.output;
};
const error = (result: { output: string } | { error: string }) => {
  if ('output' in result) throw new Error(`Expected an error, got: ${result.output}`);
  return result.error;
};

it('declares every tool with a JSON Schema for its arguments', () => {
  expect(CHAT_TOOL_NAMES).toEqual(['getDaySummary', 'getPlanOptions', 'estimateMeal', 'proposePlanOption', 'proposeMealLog', 'getTraining', 'openRoutineGenerator']);
  for (const declaration of CHAT_TOOL_DECLARATIONS) {
    expect(declaration.description.length).toBeGreaterThan(20);
    expect(declaration.parametersJsonSchema).toMatchObject({ type: 'object' });
  }
});

describe('the catalog of known foods', () => {
  it('normalizes units', () => {
    expect(normalizeUnit(' Gramos ')).toBe('g');
    expect(normalizeUnit('unidades')).toBe('unidad');
    expect(normalizeUnit(undefined)).toBe('');
  });

  it("the plan's ingredient beats the complements table; an estimate beats both", async () => {
    const { state, execute } = setup();
    // Plan: 200 kcal per 120 g; the table says 165 per 100 g
    expect(findKnownFood(state.catalog, 'pechuga de pollo', 'g')?.macros.calories).toBe(200);
    // A plural and a partial name still find it; a unit it doesn't have doesn't
    expect(findKnownFood(state.catalog, 'Huevos', 'unidades')?.quantity).toBe(1);
    expect(findKnownFood(state.catalog, 'Arroz blanco cocido', 'taza')).toBeNull();
    // A shorter name finds the longer one, never the other way round
    expect(findKnownFood(state.catalog, 'queso', 'g')?.name).toBe('Queso tierno');
    expect(findKnownFood(state.catalog, 'Plátano maduro frito', 'g')).toBeNull();

    output(await execute('estimateMeal', { description: '3 tacos al pastor' }));
    expect(findKnownFood(state.catalog, 'tortilla de maíz', 'unidad')?.macros.calories).toBe(200);
  });
});

describe('proposeMealLog', () => {
  it('calculates the macros in code from the catalog, ignoring the ones the model sends', async () => {
    const { state, execute } = setup();
    const text = output(
      await execute('proposeMealLog', {
        name: 'Pollo con papa',
        slot: 'lunch',
        ingredients: [
          { name: 'Pechuga de pollo', quantity: 180, unit: 'g', macros: m(9999, 0, 0, 0) },
          { name: 'Papa cocida', quantity: 150, unit: 'gramos' },
          { name: 'huevo', quantity: 2, unit: 'unidades' },
        ],
        macros: m(1, 1, 1, 1),
      }),
    );
    const [proposal] = state.proposals;
    // 200 × 1.5 + 131 + 2 huevos of 50 g (143 per 100 g)
    expect(proposal.macros.calories).toBe(300 + 131 + 143);
    expect(proposal).toMatchObject({ id: 'p1', slot: 'lunch', name: 'Pollo con papa', status: 'pending' });
    expect(proposal.ingredients.map((i) => [i.name, i.quantity, i.unit])).toEqual([
      ['Pechuga de pollo', 180, 'g'],
      ['Papa cocida', 150, 'g'],
      ['huevo', 2, 'unidad'],
    ]);
    expect(text).toContain('no digas que ya quedó registrada');
  });

  it('an ingredient without known macros is an error that sends the model to estimateMeal', async () => {
    const { state, execute } = setup();
    const message = error(
      await execute('proposeMealLog', {
        name: 'Casado',
        slot: 'lunch',
        ingredients: [
          { name: 'Arroz blanco cocido', quantity: 1, unit: 'taza' },
          { name: 'Plátano maduro frito', quantity: 80, unit: 'g' },
          { name: 'Papa cocida', quantity: 100, unit: 'g' },
        ],
      }),
    );
    expect(message).toBe('No tengo los macros de: Arroz blanco cocido (taza), Plátano maduro frito (g). Estímalo primero con estimateMeal, o usa los ingredientes y unidades de su plan.');
    expect(state.proposals).toEqual([]);
  });

  it('validates the arguments and stops at 3 proposals', async () => {
    const { execute } = setup();
    expect(error(await execute('proposeMealLog', { name: 'x', slot: 'brunch', ingredients: [{ name: 'Papa cocida', quantity: 1, unit: 'g' }] }))).toMatch(/^slot debe/);
    expect(error(await execute('proposeMealLog', { name: 'x', slot: 'lunch', ingredients: [] }))).toBe('Faltan los ingredientes');
    expect(error(await execute('proposeMealLog', { name: 'x', slot: 'lunch', ingredients: [{ name: 'Papa cocida', quantity: -1, unit: 'g' }] }))).toMatch(/mayor que 0/);
    const valid = { name: 'Papa', slot: 'lunch', ingredients: [{ name: 'Papa cocida', quantity: 100, unit: 'g' }] };
    for (let i = 0; i < TOOL_LIMITS.proposals; i++) output(await execute('proposeMealLog', valid));
    expect(error(await execute('proposeMealLog', valid))).toBe('Ya hay 3 propuestas en este mensaje');
  });
});

describe('proposePlanOption', () => {
  it('builds the plan option with the chosen complement in code, as the context numbers them', async () => {
    const { execute, state, ctx } = setup();
    const { fits, options } = planFitsForSlot(ctx.today!, 'lunch', null);
    const fit = fits!.find((f) => f.verdict === 'add')!;
    expect(fit.complements.length).toBeGreaterThan(0);

    const text = output(await execute('proposePlanOption', { slot: 'lunch', option: fit.optionIndex + 1, complement: 1 }));
    const meal = buildMealFromFit(fit, options[fit.optionIndex], { complementIndex: 0 }, 'lunch');
    expect(state.proposals).toEqual([{ id: 'p1', slot: 'lunch', name: meal.name, macros: meal.macros, ingredients: meal.ingredients, status: 'pending' }]);
    expect(text).toMatch(/^Propuesta lista: /);
    expect(text).toContain(fit.complements[0].name);
  });

  it("takes the option by its number in the plan, whatever its place in the best-fit order", async () => {
    const { execute, state } = setup();
    output(await execute('proposePlanOption', { slot: 'lunch', option: 2 }));
    output(await execute('proposePlanOption', { slot: 'lunch', option: 1 }));
    expect(state.proposals.map((p) => p.name)).toEqual(['Arroz con carne molida', 'Pollo con papa']);
    expect(state.proposals[1].ingredients.map((i) => i.name)).toEqual(['Pechuga de pollo', 'Papa cocida']);
  });

  it('a slot without budget (already logged) or a user without goals gets the option as it is', async () => {
    const { execute, state } = setup();
    output(await execute('proposePlanOption', { slot: 'breakfast', option: 1 }));
    expect(state.proposals[0]).toMatchObject({ slot: 'breakfast', name: 'Huevos con queso', macros: m(485, 33, 28, 25) });

    const noGoals = setup({ today: null });
    output(await noGoals.execute('proposePlanOption', { slot: 'lunch', option: 1 }));
    expect(noGoals.state.proposals[0]).toMatchObject({ name: 'Pollo con papa', macros: m(331, 39, 30, 5) });
  });

  it('refuses what the context did not offer, so the card always matches the reply', async () => {
    const { execute, state, ctx } = setup();
    const { fits } = planFitsForSlot(ctx.today!, 'lunch', null);
    const fit = fits!.find((f) => f.verdict === 'add')!;
    const option = fit.optionIndex + 1;
    expect(error(await execute('proposePlanOption', { slot: 'lunch', option: 3 }))).toBe('Su plan tiene 2 opciones para almuerzo: la opción 3 no existe');
    expect(error(await execute('proposePlanOption', { slot: 'lunch', option, complement: 9 }))).toMatch(new RegExp(`^La opción ${option} no tiene el complemento 9`));
    expect(error(await execute('proposePlanOption', { slot: 'lunch', option, reduction: 1 }))).toMatch(new RegExp(`^La opción ${option} no tiene la reducción 1`));
    expect(error(await execute('proposePlanOption', { slot: 'breakfast', option: 1, complement: 1 }))).toMatch(/^La opción 1 no tiene el complemento 1/);
    expect(error(await execute('proposePlanOption', { slot: 'lunch' }))).toBe('Falta option');
    expect(error(await execute('proposePlanOption', { slot: 'lunch', option: 1.5 }))).toMatch(/^option debe ser un número entero/);
    expect(error(await execute('proposePlanOption', { slot: 'extra', option: 1 }))).toMatch(/^slot debe ser uno de/);
    expect(state.proposals).toEqual([]);
  });

  it('a slot the plan has no options for sends the model to proposeMealLog', async () => {
    const { execute } = setup();
    expect(error(await execute('proposePlanOption', { slot: 'afternoon_snack', option: 1 }))).toMatch(/no tiene opciones para merienda pm: usa proposeMealLog$/);
  });

  it('shares the limit of 3 proposals with proposeMealLog', async () => {
    const { execute } = setup();
    for (let i = 0; i < 3; i++) output(await execute('proposePlanOption', { slot: 'lunch', option: 1 }));
    expect(error(await execute('proposePlanOption', { slot: 'lunch', option: 1 }))).toMatch(/^Ya hay 3 propuestas/);
  });
});

describe('estimateMeal', () => {
  it("estimates, suggests the slot and shows the day as if it were logged; then the day's summary counts it", async () => {
    const { state, execute, estimate } = setup();
    const text = output(await execute('estimateMeal', { description: ' 3 tacos al pastor ' }));
    expect(estimate).toHaveBeenCalledWith('3 tacos al pastor');
    expect(text).toContain('ESTIMACIÓN: Tacos al pastor');
    expect(text).toContain('- Tortilla de maíz 3 unidad · 200 kcal');
    expect(text).toContain('SUPUESTOS: Asumí 3 tacos');
    expect(text).toContain('TIEMPO SUGERIDO: lunch (Almuerzo)');
    expect(text).toContain('SI LO REGISTRA, ASÍ QUEDA SU DÍA:');
    expect(text).toContain('Tacos al pastor · 600 kcal');
    expect(state.hypothetical).toEqual([{ name: 'Tacos al pastor', time: '11:50', macros: m(600, 30, 50, 30), slot: 'lunch' }]);

    const summary = output(await execute('getDaySummary', {}));
    expect(summary).toContain('Tacos al pastor');
    expect(summary).toContain('Incluye lo que estimaste en esta conversación y aún no registra');

    // With the tacos counted, lunch is covered: the plan's options have no budget left
    expect(output(await execute('getPlanOptions', { slot: 'lunch' }))).toContain('ya está registrado hoy');
  });

  it('calls the AI at most twice per message', async () => {
    const { execute, estimate } = setup();
    output(await execute('estimateMeal', { description: 'tacos' }));
    output(await execute('estimateMeal', { description: 'más tacos' }));
    expect(error(await execute('estimateMeal', { description: 'otros tacos' }))).toMatch(/^Ya estimaste suficientes/);
    expect(estimate).toHaveBeenCalledTimes(TOOL_LIMITS.estimates);
  });

  it('an estimate without ingredients asks for more detail and adds nothing', async () => {
    const { state, execute } = setup({ estimate: async () => ({ ...tacos, ingredients: [] }) });
    expect(output(await execute('estimateMeal', { description: 'algo' }))).toMatch(/^No pude estimar/);
    expect(state.hypothetical).toEqual([]);
  });
});

describe('getPlanOptions', () => {
  it("fits the plan's options to the slot's budget, with numbered complements", async () => {
    const { execute } = setup();
    const text = output(await execute('getPlanOptions', { slot: 'lunch' }));
    expect(text).toMatch(/^TU PLAN PARA EL ALMUERZO/);
    expect(text).toContain('Lo que quedó pendiente de sus comidas anteriores frente a su plan, para compensar en esta: +105 kcal · P +11');
    expect(text).toContain('TU PLAN PARA EL ALMUERZO (de mejor a peor ajuste; cada opción lleva su número en el plan):');
    expect(text).toContain('Pechuga de pollo 120 g + Papa cocida 150 g');
    expect(text).toMatch(/queso/i);
  });

  it('never suggests a food the memory rules out', async () => {
    const memory = emptyMemory();
    memory.facts['allergy.lacteos'] = {
      key: 'allergy.lacteos',
      category: 'allergy',
      text: 'Alérgico a los lácteos',
      foods: ['lacteos'],
      source: 'chat',
      createdAt: nowMs,
      updatedAt: nowMs,
      lastConfirmedAt: nowMs,
    };
    const { execute } = setup({ memory });
    const text = output(await execute('getPlanOptions', { slot: 'lunch' }));
    expect(text).toContain('TU PLAN PARA EL ALMUERZO');
    expect(text).not.toMatch(/queso|yogur|leche/i);
  });

  it('before eating anything, the next meal is the plan as it is: no complements, whatever the goals say', async () => {
    // 10:24, nothing logged: breakfast is next (the first real test recommended chicken here)
    const morning = { localTime: '10:24', nowMs: Date.UTC(2026, 10, 13, 16, 24) };
    const { execute } = setup({ ...morning, today: buildDayState({ profile, log: null, localDate, ...morning }) });
    const text = output(await execute('getPlanOptions', { slot: 'breakfast' }));
    expect(text).toContain('Va al día con su plan: recomiéndale una opción tal cual, sin agregarle nada.');
    expect(text).toContain('Encaja tal cual');
    expect(text).not.toContain('Complementos');
  });

  it('meals not logged are unconfirmed: Pive asks and makes up for nothing; once skipped, the next meal makes up (capped)', async () => {
    const evening = { localTime: '17:00', nowMs: Date.UTC(2026, 10, 13, 23, 0) };
    const unconfirmed = setup({ ...evening, today: buildDayState({ profile, log: null, localDate, ...evening }) });
    expect(output(await unconfirmed.execute('getDaySummary', {}))).toContain('SIN CONFIRMAR: desayuno, almuerzo.');
    expect(output(await unconfirmed.execute('getPlanOptions', { slot: 'dinner' }))).toContain('Va al día con su plan');

    const skippedLog = { meals: [], skippedSlots: ['breakfast', 'lunch'] };
    const skipped = setup({ ...evening, today: buildDayState({ profile, log: skippedLog, localDate, ...evening }) });
    const summary = output(await skipped.execute('getDaySummary', {}));
    expect(summary).toContain('- Desayuno · no lo comió (lo confirmó)');
    expect(summary).not.toContain('SIN CONFIRMAR');
    // Dinner (450 kcal · P 35 in the plan) takes at most half of it on top
    expect(output(await skipped.execute('getPlanOptions', { slot: 'dinner' }))).toContain('para compensar en esta: +225 kcal · P +18 · C +20 · G +6');
  });

  it('a later meal goes as it is: what is pending goes to the next one', async () => {
    const { execute } = setup();
    const text = output(await execute('getPlanOptions', { slot: 'dinner' }));
    expect(text).toContain('Lo que quede pendiente del día se compensa en la próxima comida: estas opciones van tal cual.');
    expect(text).not.toMatch(/Complementos|Reducciones/);
  });

  it('a slot already logged lists the options as they are; without goals there are no budgets', async () => {
    const { execute } = setup();
    const text = output(await execute('getPlanOptions', { slot: 'breakfast' }));
    expect(text).toBe(
      'Desayuno ya está registrado hoy, así que no tiene presupuesto. Sus opciones del plan, tal cual:\nOpción 1: Huevos con queso — Queso tierno 40 g + Huevo entero 3 unidad + Pan integral 2 rebanada',
    );

    const noGoals = setup({ today: null });
    expect(output(await noGoals.execute('getPlanOptions', { slot: 'lunch' }))).toMatch(/^El usuario aún no tiene metas/);
    expect(error(await noGoals.execute('getPlanOptions', { slot: 'extra' }))).toMatch(/^slot debe ser uno de/);
  });
});

describe('getDaySummary', () => {
  it('today comes from the context; another day from its log', async () => {
    const lunch = { id: 'b', name: 'Casado', time: '2026-11-12T18:30:00.000Z', slot: 'lunch', macros: m(700, 40, 80, 20) };
    const { execute, loadDayLog } = setup();
    loadDayLog.mockResolvedValueOnce({ meals: [lunch] }).mockResolvedValueOnce(null);

    const today = output(await execute('getDaySummary', {}));
    expect(today).toContain('COMIDAS DE HOY (viernes, ahora 11:50):');
    expect(today).toContain('07:30 Avena con banano');
    expect(loadDayLog).not.toHaveBeenCalled();

    const yesterday = output(await execute('getDaySummary', { date: '2026-11-12' }));
    expect(loadDayLog).toHaveBeenCalledWith('2026-11-12');
    expect(yesterday).toContain('COMIDAS DEL JUEVES 2026-11-12:');
    expect(yesterday).toContain('12:30 Casado');
    // Another day has nothing "missed"
    expect(yesterday).not.toMatch(/se lo saltó|pasó/i);

    expect(output(await execute('getDaySummary', { date: '2026-11-11' }))).toBe('El miércoles 2026-11-11 no tiene comidas registradas.');
  });

  it('only reads valid dates from the last 30 days', async () => {
    const { execute, loadDayLog } = setup();
    expect(error(await execute('getDaySummary', { date: '2026-11-14' }))).toBe('No hay datos de días futuros');
    expect(error(await execute('getDaySummary', { date: '2026-10-13' }))).toBe('Solo puedo ver los últimos 30 días');
    expect(error(await execute('getDaySummary', { date: '13/11/2026' }))).toBe('date debe ser YYYY-MM-DD');
    expect(loadDayLog).not.toHaveBeenCalled();
  });
});

it('getTraining: a hybrid plan, summaries and a manual run, which is not a day of the plan', async () => {
  const at = (iso: string) => Date.parse(iso);
  const hybrid = {
    name: '10k + fuerza',
    days: [
      { name: 'Fuerza A', blocks: [{ kind: 'strength', exercises: [{ name: 'Sentadilla', sets: '4', reps: '6', description: '', muscleGroups: ['Piernas'] }] }, { kind: 'mobility', durationMin: 10 }] },
      { name: 'Series', blocks: [{ kind: 'run', runType: 'intervals', intervals: { reps: 6, work: '400 m', rest: '90 s' }, zone: 4 }] },
      { name: 'Descanso', blocks: [] },
    ],
  };
  const { execute, loadWorkouts } = setup({ profile: { ...profile, workoutPlan: hybrid } });
  loadWorkouts.mockResolvedValue([
    { dayName: 'Fuerza A', startedAt: at('2026-11-13T11:00:00Z'), finishedAt: at('2026-11-13T12:00:00Z'), source: 'app', exercises: [{ done: true }], summary: { strengthDone: 1, strengthTotal: 1, mobilityMin: 10 } },
    { dayName: 'Carrera suave', startedAt: at('2026-11-13T12:30:00Z'), finishedAt: at('2026-11-13T12:30:00Z'), source: 'manual', exercises: [], summary: { strengthDone: 0, strengthTotal: 0, runKm: 6 } },
  ]);
  const lines = output(await execute('getTraining', {})).split('\n');
  expect(lines.slice(0, 4)).toEqual([
    'PLAN DE ENTRENO: 10k + fuerza (3 días)',
    '- Fuerza A · 1 ejercicios (Piernas) + movilidad 10 min',
    '- Series · carrera Intervalos · 6 × 400 m (90 s) · Z4',
    '- Descanso · descanso',
  ]);
  expect(lines[4]).toBe('ENTRENOS DE HOY: Fuerza A (terminó 06:00, 60 min, 1/1 ejercicios · 10 min movilidad); Carrera suave (registrada a mano, 06:30, 6 km)');
  expect(lines).toContain('SIGUIENTE DÍA DEL PLAN (después del último que hizo): Series');
});

it('getTraining: a run imported from Apple Health, which is not a day of the plan even with its name', async () => {
  const days = ['Fuerza A', 'Carrera', 'Fuerza B'].map((name) => ({ name, blocks: [{ kind: 'mobility', durationMin: 10 }] }));
  const { execute, loadWorkouts } = setup({ profile: { ...profile, workoutPlan: { name: 'Plan', days } } });
  loadWorkouts.mockResolvedValue([
    { dayName: 'Fuerza A', startedAt: Date.parse('2026-11-13T11:00:00Z'), finishedAt: Date.parse('2026-11-13T12:00:00Z'), source: 'app', exercises: [], summary: { strengthDone: 0, strengthTotal: 0, mobilityMin: 10 } },
    { dayName: 'Carrera', startedAt: Date.parse('2026-11-13T12:00:00Z'), finishedAt: Date.parse('2026-11-13T12:30:00Z'), source: 'healthkit', externalId: 'x', exercises: [], summary: { strengthDone: 0, strengthTotal: 0, runKm: 5.2, runMin: 30 } },
  ]);
  const text = output(await execute('getTraining', {}));
  expect(text).toContain('Carrera (de Apple Health, terminó 06:30, 30 min, 5.2 km)');
  expect(text).toContain('SIGUIENTE DÍA DEL PLAN (después del último que hizo): Carrera');
});

it("getTraining: the plan, today's and the last week's workouts, and the next day of the plan", async () => {
  const at = (iso: string) => Date.parse(iso);
  const { execute, loadWorkouts } = setup({ profile: { ...profile, activeWorkoutSession: { dayName: 'Empuje' } } });
  loadWorkouts.mockResolvedValue([
    { dayName: 'Empuje', startedAt: at('2026-11-10T23:00:00Z'), finishedAt: at('2026-11-11T00:00:00Z'), exercises: [{ done: true }] },
    { dayName: 'Pierna', startedAt: at('2026-11-13T12:00:00Z'), finishedAt: at('2026-11-13T13:05:00Z'), exercises: [{ done: true }, { done: false }] },
    { dayName: 'Roto', finishedAt: 'ayer' },
  ]);
  const text = output(await execute('getTraining', {}));
  expect(loadWorkouts).toHaveBeenCalledWith(nowMs - 7 * 86_400_000);
  expect(text.split('\n')).toEqual([
    'PLAN DE ENTRENO: Híbrido (2 días)',
    '- Pierna · 2 ejercicios (Cuádriceps, Glúteos, Femoral)',
    '- Empuje · 1 ejercicios (Pecho)',
    'ENTRENOS DE HOY: Pierna (terminó 07:05, 65 min, 1/2 ejercicios)',
    'ÚLTIMOS 7 DÍAS: 2 entrenos (Empuje el martes, Pierna el viernes)',
    'SIGUIENTE DÍA DEL PLAN (después del último que hizo): Empuje',
    'EN CURSO AHORA: Empuje',
  ]);
});

it('openRoutineGenerator keeps only the valid fields, and the last call wins', async () => {
  const { execute, state } = setup();
  output(await execute('openRoutineGenerator', { runGoal: 'ultra', daysPerWeek: 4 }));
  expect(state.routineSuggestion).toEqual({ daysPerWeek: 4 });

  const text = output(
    await execute('openRoutineGenerator', {
      strengthGoal: 'muscle',
      runGoal: '10k',
      daysPerWeek: 9,
      gymMinutes: 75,
      gymExperience: 'under_1y',
      runVolume: '10_25',
      easyPace: '6:30',
      notes: '  rodilla  ',
    }),
  );
  expect(state.routineSuggestion).toEqual({
    strengthGoal: 'muscle',
    runGoal: '10k',
    gymMinutes: 75,
    gymExperience: 'under_1y',
    runVolume: '10_25',
    easyPace: '6:30/km',
    notes: 'rodilla',
  });
  expect(text).toBe(
    'Generador listo (gimnasio: ganar músculo, carrera: prepararse para un 10k, 75 min de gimnasio): la app le muestra el botón "Abrir el generador". Ahí revisa el formulario y genera la rutina; no digas que ya está hecha.',
  );
});

it('openRoutineGenerator drops the gym fields without a gym goal, and reads the first form', async () => {
  const { execute, state } = setup();
  output(await execute('openRoutineGenerator', { runGoal: 'half', gymMinutes: 60, gymExperience: 'new', runVolume: 'up_to_10' }));
  expect(state.routineSuggestion).toEqual({ runGoal: 'half', runVolume: 'up_to_10' });

  output(await execute('openRoutineGenerator', { goal: 'mixed', level: 'beginner', minutesPerSession: 45, currentRunKmPerWeek: 12 }));
  expect(state.routineSuggestion).toEqual({ strengthGoal: 'strength', runGoal: 'fitness', gymExperience: 'new', gymMinutes: 45, runVolume: '10_25' });
});

describe('execute', () => {
  it('an unknown tool or a thrown error becomes an error for the model', async () => {
    const { execute } = setup({
      estimate: async () => {
        throw new Error('Gemini no respondió');
      },
    });
    expect(error(await execute('deleteEverything', {}))).toBe('No existe la herramienta deleteEverything');
    expect(error(await execute('estimateMeal', { description: 'tacos' }))).toBe('Gemini no respondió');
    expect(error(await execute('estimateMeal', undefined))).toBe('Falta description');
  });

  it('stops after 8 calls in one message', async () => {
    const { execute, state } = setup();
    for (let i = 0; i < TOOL_LIMITS.calls; i++) output(await execute('getDaySummary', {}));
    expect(error(await execute('getDaySummary', {}))).toBe('Ya usaste suficientes herramientas: responde con lo que tienes');
    expect(state.calls).toBe(TOOL_LIMITS.calls);
  });
});
