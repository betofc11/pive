// The chat's tools (diseno §6.2): what the model can ask for while it answers. Pure: the data comes loaded (or
// through the loaders in ToolContext), so the root Jest tests them with sample data. The uid never goes through
// here: the endpoint loads everything from the token's user.
//
// To add a tool: write its entry in TOOLS (name, description, JSON Schema of its arguments and `run`), and say in
// CHAT_TASK (ai/tasks/chat.ts) when to use it. `run` returns the text the model reads; throwing gives it the error.
import { formatDayContext, formatMacrosShort, formatSlotPlan } from "../ai/context/day";
import { buildDayState, type DayMeal, type DayState, describeIngredients, planFitsForSlot, withMeals } from "../ai/context/dayState";
import { GYM_EXPERIENCES, RUN_GOALS, RUN_VOLUMES, STRENGTH_GOALS, type FoodAnalysis, type MealProposal, type RoutineSuggestion } from "../shared/api";
import { parseRoutineSuggestion, RUN_GOAL_LABELS, STRENGTH_GOAL_LABELS } from "../ai/tasks/routine";
import { dateKeyToUtcMs, isDateKey, isoToLocalClock, weekdayLabel } from "../shared/dates";
import { type IngredientWithMacros, mealMacrosFromIngredients, rescaleIngredient } from "../shared/ingredients";
import { isMacros, type Macros, roundMacros, scaleMacros } from "../shared/macros";
import { COMPLEMENTS } from "../shared/meals/complements";
import { optionMacros, type PlanLike, planCategoriesForSlot } from "../shared/meals/plan";
import { buildMealFromFit, choosePlanFit, foodTokens } from "../shared/meals/planFit";
import { isMealSlot, isPlannedSlot, MEAL_SLOT_LABELS, MEAL_SLOTS, type MealSlot, PLANNED_SLOTS, suggestMealSlot } from "../shared/meals/slots";
import type { CoachMemory } from "../shared/memory/memory";
import { describeRunTarget, formatWorkoutSummary, normalizeWorkoutDays, type WorkoutDayV2, type WorkoutSummary } from "../shared/workouts/types";

/** Everything the tools can read for one chat message */
export interface ToolContext {
  localDate: string;
  localTime: string;
  nowMs: number;
  profile: Record<string, unknown> | undefined;
  /** Today, from today's log; null if the user has no macro goals */
  today: DayState | null;
  /** Null if it's off */
  memory: CoachMemory | null;
  /** users/{uid}/dailyLogs/{date}, or null if that day has no log */
  loadDayLog(date: string): Promise<Record<string, unknown> | null>;
  /** users/{uid}/workoutHistory finished since `sinceMs` */
  loadWorkouts(sinceMs: number): Promise<Array<Record<string, unknown>>>;
  /** The food estimator (the AI), with the user's country; it records its own usage */
  estimate(description: string): Promise<FoodAnalysis>;
  newId(): string;
}

/** A food whose macros are known for a quantity: the plan's, the complements table's, or an estimate's */
interface KnownFood {
  name: string;
  quantity: number;
  unit: string;
  macros: Macros;
  /** Names it answers to (the complements' aliases) */
  terms: string[];
}

/** What the tools build up during one message */
export interface ToolState {
  /** Estimated meals not logged yet: the budgets count them from then on */
  hypothetical: DayMeal[];
  /** Foods with known macros: proposeMealLog only takes these */
  catalog: KnownFood[];
  proposals: MealProposal[];
  /** openRoutineGenerator's form, if it was called (the last call wins): it goes with the reply */
  routineSuggestion: RoutineSuggestion | null;
  estimates: number;
  calls: number;
}

export const TOOL_LIMITS = {
  /** Tool calls per message (all tools) */
  calls: 8,
  /** estimateMeal calls the AI: at most this many per message */
  estimates: 2,
  proposals: 3,
  /** How far back getDaySummary and getTraining look */
  maxDaysBack: 30,
} as const;

export type ToolResult = { output: string } | { error: string };

type JsonSchema = Record<string, unknown>;

interface ChatTool {
  description: string;
  parameters: JsonSchema;
  run(args: Record<string, unknown>, ctx: ToolContext, state: ToolState): Promise<string> | string;
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers

/** Lowercase, no accents, single spaces */
const normalizeName = (s: string) => foodTokens(s).join(" ");

const UNIT_ALIASES: Record<string, string> = {
  gr: "g",
  grs: "g",
  gramo: "g",
  gramos: "g",
  mililitro: "ml",
  mililitros: "ml",
  unidades: "unidad",
  pieza: "unidad",
  piezas: "unidad",
  tazas: "taza",
  cucharadas: "cucharada",
  cucharaditas: "cucharadita",
  rebanadas: "rebanada",
  porciones: "porcion",
  porción: "porcion",
};
export const normalizeUnit = (unit: unknown) => {
  const u = typeof unit === "string" ? unit.trim().toLowerCase() : "";
  return UNIT_ALIASES[u] ?? u;
};

const addToCatalog = (state: ToolState, food: IngredientWithMacros, terms: string[] = []) => {
  if (!food || typeof food.name !== "string" || !food.name.trim() || !(food.quantity > 0) || !isMacros(food.macros)) return;
  state.catalog.push({ name: food.name.trim(), quantity: food.quantity, unit: normalizeUnit(food.unit), macros: food.macros, terms: [food.name, ...terms] });
};

/**
 * The complements table (by grams and by piece), then the plan's ingredients (every option of every meal): later
 * entries win in findKnownFood, so the user's plan beats the table and an estimate beats both.
 */
export function seedCatalog(state: ToolState, plan: PlanLike | null | undefined) {
  for (const c of COMPLEMENTS) {
    const terms = [c.name, ...c.aliases];
    addToCatalog(state, { name: c.name, quantity: 100, unit: c.unit ?? "g", macros: c.per100g }, terms);
    if (c.piece) addToCatalog(state, { name: c.name, quantity: 1, unit: "unidad", macros: scaleMacros(c.per100g, c.piece.grams / 100) }, terms);
  }
  for (const category of plan?.meals ?? []) {
    for (const option of category.options ?? []) for (const ingredient of option.ingredients ?? []) addToCatalog(state, ingredient as IngredientWithMacros);
  }
}

/**
 * The known food for a name and unit: the latest exact name first (see seedCatalog), then the latest known name
 * with every word of the one asked for ("queso" → "queso tierno"). Never the other way round: "plátano maduro
 * frito" is not "plátano maduro cocido", so it needs an estimate. Same unit only: grams can't become cups without
 * a density.
 */
export function findKnownFood(catalog: KnownFood[], name: string, unit: string): KnownFood | null {
  const wanted = foodTokens(name);
  if (wanted.length === 0) return null;
  const wantedName = wanted.join(" ");
  const sameUnit = catalog.filter((f) => f.unit === normalizeUnit(unit));
  const newestFirst = [...sameUnit].reverse();
  const covers = (term: string) => {
    const words = foodTokens(term);
    return wanted.every((w) => words.includes(w));
  };
  return (
    newestFirst.find((f) => f.terms.some((t) => normalizeName(t) === wantedName)) ??
    newestFirst.find((f) => f.terms.some(covers)) ??
    null
  );
}

const slotLabel = (slot: MealSlot) => `${slot} (${MEAL_SLOT_LABELS[slot]})`;

/** A date the tools may read: valid, not after today, at most maxDaysBack ago. Missing → today */
function readableDate(value: unknown, today: string): string {
  if (value === undefined || value === null || value === "") return today;
  if (!isDateKey(value)) throw new Error("date debe ser YYYY-MM-DD");
  const days = ((dateKeyToUtcMs(today) ?? 0) - (dateKeyToUtcMs(value) ?? 0)) / 86_400_000;
  if (days < 0) throw new Error("No hay datos de días futuros");
  if (days > TOOL_LIMITS.maxDaysBack) throw new Error(`Solo puedo ver los últimos ${TOOL_LIMITS.maxDaysBack} días`);
  return value;
}

const NO_GOALS = "El usuario aún no tiene metas de macros: no hay presupuestos que calcular. Si pregunta por números, dile que complete su perfil.";

const currentDay = (ctx: ToolContext, state: ToolState) => (ctx.today ? withMeals(ctx.today, state.hypothetical) : null);

// ---------------------------------------------------------------------------------------------------------------
// The tools

const getDaySummary: ChatTool = {
  description:
    "Las comidas de un día por tiempo, con lo consumido, los presupuestos de los tiempos pendientes y el restante del día. Sin date: hoy (útil si ya estimaste algo en esta conversación).",
  parameters: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD. Sin date, hoy." } } },
  async run(args, ctx, state) {
    const date = readableDate(args.date, ctx.localDate);
    if (date === ctx.localDate) {
      const day = currentDay(ctx, state);
      if (!day) return NO_GOALS;
      const text = formatDayContext({ weekday: weekdayLabel(date) ?? "", now: ctx.localTime, statuses: day.statuses, dayMeals: day.dayMeals });
      return state.hypothetical.length > 0 ? `${text}\n(Incluye lo que estimaste en esta conversación y aún no registra.)` : text;
    }
    const log = await ctx.loadDayLog(date);
    const day = buildDayState({ profile: ctx.profile, log, localDate: ctx.localDate, localTime: ctx.localTime, nowMs: ctx.nowMs, isToday: false });
    if (!day) return NO_GOALS;
    if (day.dayMeals.length === 0) return `El ${weekdayLabel(date)} ${date} no tiene comidas registradas.`;
    return formatDayContext({
      weekday: weekdayLabel(date) ?? "",
      now: ctx.localTime,
      statuses: day.statuses,
      dayMeals: day.dayMeals,
      title: `COMIDAS DEL ${(weekdayLabel(date) ?? "").toUpperCase()} ${date}:`,
    });
  },
};

const getPlanOptions: ChatTool = {
  description:
    "Las opciones del plan nutricional para un tiempo de comida. Si es la próxima comida, con lo que quedó pendiente de las anteriores frente a su plan, como complementos o reducciones numerados y sus cantidades.",
  parameters: {
    type: "object",
    properties: { slot: { type: "string", enum: [...PLANNED_SLOTS], description: "El tiempo de comida" } },
    required: ["slot"],
  },
  run(args, ctx, state) {
    if (!isPlannedSlot(args.slot)) throw new Error(`slot debe ser uno de: ${PLANNED_SLOTS.join(", ")}`);
    const day = currentDay(ctx, state);
    if (!day) return NO_GOALS;
    const { fits, options, carried } = planFitsForSlot(day, args.slot, ctx.memory);
    const ingredientsByOption = Object.fromEntries(options.map((o, i) => [i, describeIngredients(o)]));
    if (options.length === 0) return formatSlotPlan(args.slot, null).join("\n");

    const status = day.statuses.slots.find((s) => s.slot === args.slot);
    if (!fits) {
      const why = status?.state === "logged" ? "ya está registrado hoy" : status ? "ya pasó su horario" : "no está en sus tiempos de hoy";
      const lines = [`${MEAL_SLOT_LABELS[args.slot]} ${why}, así que no tiene presupuesto. Sus opciones del plan, tal cual:`];
      options.forEach((o, i) => {
        const m = o.macros && isMacros(o.macros) ? ` → ${formatMacrosShort(roundMacros(o.macros))}` : "";
        lines.push(`Opción ${i + 1}: ${o.title}${ingredientsByOption[i] ? ` — ${ingredientsByOption[i]}` : ""}${m}`);
      });
      return lines.join("\n");
    }
    if (day.statuses.next === args.slot) return formatSlotPlan(args.slot, fits, ingredientsByOption, carried).join("\n");
    const [header, ...rest] = formatSlotPlan(args.slot, fits, ingredientsByOption);
    return [header, "Lo que quede pendiente del día se compensa en la próxima comida: estas opciones van tal cual.", ...rest].join("\n");
  },
};

const estimateMeal: ChatTool = {
  description:
    "Estima una comida que el usuario describe: ingredientes con cantidades y macros, supuestos y el tiempo sugerido, y cómo quedaría su día si la registra. No registra nada.",
  parameters: {
    type: "object",
    properties: { description: { type: "string", description: "Lo que comió o va a comer, con las cantidades que dijo" } },
    required: ["description"],
  },
  async run(args, ctx, state) {
    const description = typeof args.description === "string" ? args.description.trim().slice(0, 1000) : "";
    if (!description) throw new Error("Falta description");
    if (state.estimates >= TOOL_LIMITS.estimates) throw new Error("Ya estimaste suficientes comidas en este mensaje: usa las estimaciones que tienes");
    state.estimates += 1;

    const analysis = await ctx.estimate(description);
    const ingredients = analysis.ingredients.filter((i) => isMacros(i.macros));
    if (ingredients.length === 0) return "No pude estimar esa comida. Pídele al usuario más detalle (qué era y cuánto).";
    for (const ingredient of ingredients) addToCatalog(state, ingredient);
    const macros = roundMacros(analysis.macros);

    const lines = [`ESTIMACIÓN: ${analysis.name}`];
    for (const i of ingredients) lines.push(`- ${i.name} ${i.quantity} ${i.unit} · ${formatMacrosShort(roundMacros(i.macros as Macros))}`);
    lines.push(`TOTAL: ${formatMacrosShort(macros)}`);
    if (analysis.assumptions.length > 0) lines.push(`SUPUESTOS: ${analysis.assumptions.join("; ")}`);

    const day = currentDay(ctx, state);
    if (!day) {
      lines.push(NO_GOALS);
      return lines.join("\n");
    }
    const { slot } = suggestMealSlot({
      time: ctx.localTime,
      isToday: true,
      calories: macros.calories,
      structure: day.structure,
      goals: day.goals,
      dayMeals: day.dayMeals,
      mentionedSlot: analysis.mentionedSlot,
    });
    lines.push(`TIEMPO SUGERIDO: ${slotLabel(slot)}`);

    const meal: DayMeal = { name: analysis.name, time: ctx.localTime, macros, slot };
    state.hypothetical.push(meal);
    const after = withMeals(day, [meal]);
    lines.push(
      "",
      formatDayContext({
        weekday: weekdayLabel(ctx.localDate) ?? "",
        now: ctx.localTime,
        statuses: after.statuses,
        dayMeals: after.dayMeals,
        title: "SI LO REGISTRA, ASÍ QUEDA SU DÍA:",
      }),
    );
    return lines.join("\n");
  },
};

const proposeMealLog: ChatTool = {
  description:
    "Deja lista una comida que no es una opción de su plan para que el usuario la registre con un botón: lo que estimaste con estimateMeal, o una combinación de alimentos de su plan o de los complementos. Solo con esos ingredientes y cantidades: los macros los calcula el código. Para una opción de su plan, usa proposePlanOption. No registra nada.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "Nombre corto de la comida" },
      slot: { type: "string", enum: [...MEAL_SLOTS], description: "El tiempo de comida" },
      ingredients: {
        type: "array",
        items: {
          type: "object",
          properties: { name: { type: "string" }, quantity: { type: "number" }, unit: { type: "string" } },
          required: ["name", "quantity", "unit"],
        },
      },
    },
    required: ["name", "slot", "ingredients"],
  },
  run(args, ctx, state) {
    if (state.proposals.length >= TOOL_LIMITS.proposals) throw new Error(`Ya hay ${TOOL_LIMITS.proposals} propuestas en este mensaje`);
    const name = typeof args.name === "string" ? args.name.trim().slice(0, 80) : "";
    if (!name) throw new Error("Falta name");
    if (!isMealSlot(args.slot)) throw new Error(`slot debe ser uno de: ${MEAL_SLOTS.join(", ")}`);
    const raw = Array.isArray(args.ingredients) ? args.ingredients.slice(0, 20) : [];
    if (raw.length === 0) throw new Error("Faltan los ingredientes");

    // Only name, quantity and unit are read: macros the model sends are ignored, the code calculates them
    const ingredients: IngredientWithMacros[] = [];
    const unknown: string[] = [];
    for (const item of raw) {
      const i = (item ?? {}) as Record<string, unknown>;
      const ingredientName = typeof i.name === "string" ? i.name.trim() : "";
      const quantity = typeof i.quantity === "number" && Number.isFinite(i.quantity) ? i.quantity : 0;
      if (!ingredientName || quantity <= 0) throw new Error("Cada ingrediente necesita name y quantity mayor que 0");
      const unit = normalizeUnit(i.unit);
      const known = findKnownFood(state.catalog, ingredientName, unit);
      if (!known) {
        unknown.push(`${ingredientName} (${unit || "sin unidad"})`);
        continue;
      }
      const scaled = rescaleIngredient({ name: known.name, quantity: known.quantity, unit: known.unit, macros: known.macros }, quantity);
      ingredients.push({ name: ingredientName, quantity, unit, macros: roundMacros(scaled.macros as Macros) });
    }
    if (unknown.length > 0) {
      throw new Error(`No tengo los macros de: ${unknown.join(", ")}. Estímalo primero con estimateMeal, o usa los ingredientes y unidades de su plan.`);
    }
    const macros = mealMacrosFromIngredients(ingredients);
    if (!macros) throw new Error("No pude calcular los macros");

    const proposal: MealProposal = { id: ctx.newId(), slot: args.slot, name, macros: roundMacros(macros), ingredients, status: "pending" };
    state.proposals.push(proposal);
    return `Propuesta lista: ${name} · ${formatMacrosShort(proposal.macros)} · ${slotLabel(args.slot)}. El usuario la registra con el botón: no digas que ya quedó registrada.`;
  },
};

/** An ingredient as a proposal keeps it: only defined fields (Firestore refuses undefined) */
const proposalIngredient = (i: IngredientWithMacros): IngredientWithMacros => ({
  name: String(i.name ?? "").trim(),
  quantity: typeof i.quantity === "number" ? i.quantity : 0,
  unit: String(i.unit ?? ""),
  ...(isMacros(i.macros) ? { macros: roundMacros(i.macros) } : {}),
});

/** A whole number from the model, or undefined if it sent none (null counts as none) */
const optionalNumber = (value: unknown, field: string): number | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw new Error(`${field} debe ser un número entero desde 1`);
  return value;
};

const proposePlanOption: ChatTool = {
  description:
    "Deja lista una opción de su plan para que el usuario la registre con un botón, con el complemento o la reducción que recomiendas. Usa los números tal como vienen en el contexto o en getPlanOptions: el código arma la comida y calcula los macros. No registra nada.",
  parameters: {
    type: "object",
    properties: {
      slot: { type: "string", enum: [...PLANNED_SLOTS], description: "El tiempo de comida" },
      option: { type: "integer", description: "El número de la opción en su plan (Opción 3 → 3)" },
      complement: { type: "integer", description: "El número del complemento de esa opción que recomiendas, si le agregas uno" },
      reduction: { type: "integer", description: "El número de la reducción de esa opción que recomiendas, si reduces una porción" },
    },
    required: ["slot", "option"],
  },
  run(args, ctx, state) {
    if (state.proposals.length >= TOOL_LIMITS.proposals) throw new Error(`Ya hay ${TOOL_LIMITS.proposals} propuestas en este mensaje`);
    if (!isPlannedSlot(args.slot)) throw new Error(`slot debe ser uno de: ${PLANNED_SLOTS.join(", ")}`);
    const slot = args.slot;
    const optionNumber = optionalNumber(args.option, "option");
    if (optionNumber === undefined) throw new Error("Falta option");
    const complementNumber = optionalNumber(args.complement, "complement");
    const reductionNumber = optionalNumber(args.reduction, "reduction");

    const day = currentDay(ctx, state);
    const { fits, options } = day
      ? planFitsForSlot(day, slot, ctx.memory)
      : { fits: null, options: planCategoriesForSlot(ctx.profile?.nutritionalPlan as PlanLike | undefined, slot)[0]?.category.options ?? [] };
    const label = MEAL_SLOT_LABELS[slot].toLowerCase();
    if (options.length === 0) throw new Error(`Su plan no tiene opciones para ${label}: usa proposeMealLog`);
    const option = options[optionNumber - 1];
    if (!option) throw new Error(`Su plan tiene ${options.length} opciones para ${label}: la opción ${optionNumber} no existe`);

    // The adjustment has to be one the context offered for this option: the card must match what the reply says
    const choice = choosePlanFit(fits, { option: optionNumber, complement: complementNumber, reduction: reductionNumber });
    if (complementNumber !== undefined && choice?.complementIndex == null) {
      throw new Error(`La opción ${optionNumber} no tiene el complemento ${complementNumber}: usa uno de los que vienen debajo de ella, o ninguno`);
    }
    if (reductionNumber !== undefined && choice?.reductionIndex == null) {
      throw new Error(`La opción ${optionNumber} no tiene la reducción ${reductionNumber}: usa una de las que vienen debajo de ella, o ninguna`);
    }

    const meal = choice
      ? buildMealFromFit(choice.fit, option, choice, slot)
      : { name: option.title, ingredients: option.ingredients ?? [], macros: optionMacros(option), slot };
    if (!meal.macros || !isMacros(meal.macros)) throw new Error("Esa opción no tiene macros: proponla con proposeMealLog y sus ingredientes");

    const proposal: MealProposal = {
      id: ctx.newId(),
      slot,
      name: meal.name.trim().slice(0, 80) || option.title,
      macros: roundMacros(meal.macros),
      ingredients: meal.ingredients.map(proposalIngredient),
      status: "pending",
    };
    state.proposals.push(proposal);
    const parts = proposal.ingredients.map((i) => `${i.name} ${i.quantity} ${i.unit}`.trim()).join(" + ");
    return `Propuesta lista: ${proposal.name} (${parts}) · ${formatMacrosShort(proposal.macros)} · ${slotLabel(slot)}. El usuario la registra con el botón: no digas que ya quedó registrada.`;
  },
};

const DAY_MS = 86_400_000;

/** "2 ejercicios (Pecho, Brazos) + carrera Suave · 40 min · Z2 + movilidad 10 min" */
function describePlanDay(day: WorkoutDayV2): string {
  const parts = day.blocks.map((block) => {
    if (block.kind === "run") return `carrera ${describeRunTarget(block)}`;
    if (block.kind === "mobility") return `movilidad ${block.durationMin} min`;
    const groups = [...new Set(block.exercises.flatMap((e) => e.muscleGroups ?? []))].slice(0, 4);
    return `${block.exercises.length} ejercicios${groups.length ? ` (${groups.join(", ")})` : ""}`;
  });
  return parts.length ? parts.join(" + ") : "descanso";
}

const getTraining: ChatTool = {
  description:
    "Su plan de entrenamiento (fuerza, carrera y movilidad), lo que entrenó o corrió ese día y en los últimos 7 días, y qué día del plan le toca.",
  parameters: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD. Sin date, hoy." } } },
  async run(args, ctx) {
    const date = readableDate(args.date, ctx.localDate);
    const offset = ctx.today?.offset ?? 0;
    const offsetMs = offset * 60_000;
    const dayStart = (dateKeyToUtcMs(date) ?? 0) - offsetMs;
    const since = Math.min(dayStart, ctx.nowMs - 7 * DAY_MS);
    const workouts = (await ctx.loadWorkouts(since))
      .map((w) => ({
        dayName: typeof w.dayName === "string" ? w.dayName : "Entreno",
        startedAt: typeof w.startedAt === "number" ? w.startedAt : 0,
        finishedAt: typeof w.finishedAt === "number" ? w.finishedAt : 0,
        source: w.source,
        exercises: Array.isArray(w.exercises) ? (w.exercises as Array<Record<string, unknown>>) : [],
        // Since phase 4; older workouts count their exercises
        summary: w.summary && typeof w.summary === "object" ? (w.summary as WorkoutSummary) : null,
      }))
      .filter((w) => w.finishedAt > 0)
      .sort((a, b) => a.finishedAt - b.finishedAt);

    const describe = (w: (typeof workouts)[number]) => {
      const done = w.summary
        ? formatWorkoutSummary(w.summary)
        : `${w.exercises.filter((e) => e?.done).length}/${w.exercises.length} ejercicios`;
      const minutes = w.startedAt > 0 && w.finishedAt > w.startedAt ? Math.max(1, Math.round((w.finishedAt - w.startedAt) / 60_000)) : null;
      const at = isoToLocalClock(new Date(w.finishedAt).toISOString(), offset);
      const details = [w.source === "manual" ? `registrada a mano, ${at}` : w.source === "healthkit" ? `de Apple Health, terminó ${at}` : `terminó ${at}`, minutes ? `${minutes} min` : "", done].filter(Boolean);
      return `${w.dayName} (${details.join(", ")})`;
    };

    const lines: string[] = [];
    const plan = (ctx.profile?.workoutPlan ?? null) as { name?: unknown; days?: unknown } | null;
    // Days saved before phase 4 have `exercises`: they read as one strength block
    const days = normalizeWorkoutDays(plan?.days);
    if (days.length === 0) {
      lines.push("No tiene plan de entrenamiento guardado.");
    } else {
      lines.push(`PLAN DE ENTRENO: ${typeof plan?.name === "string" ? plan.name : "Plan"} (${days.length} días)`);
      for (const day of days) lines.push(`- ${day.name} · ${describePlanDay(day)}`);
    }

    const ofDay = workouts.filter((w) => w.finishedAt >= dayStart && w.finishedAt < dayStart + DAY_MS);
    const label = date === ctx.localDate ? "HOY" : `EL ${(weekdayLabel(date) ?? "").toUpperCase()} ${date}`;
    lines.push(`ENTRENOS DE ${label}: ${ofDay.length ? ofDay.map(describe).join("; ") : "ninguno"}`);

    const lastWeek = workouts.filter((w) => w.finishedAt >= ctx.nowMs - 7 * DAY_MS);
    const localDay = (ms: number) => weekdayLabel(new Date(ms + offsetMs).toISOString().slice(0, 10));
    lines.push(`ÚLTIMOS 7 DÍAS: ${lastWeek.length} entrenos${lastWeek.length ? ` (${lastWeek.map((w) => `${w.dayName} el ${localDay(w.finishedAt)}`).join(", ")})` : ""}`);

    // A manual or imported activity isn't a day of the plan
    const last = workouts.filter((w) => w.source !== "manual" && w.source !== "healthkit").at(-1);
    const lastIndex = last ? days.findIndex((d) => d.name === last.dayName) : -1;
    if (lastIndex >= 0) lines.push(`SIGUIENTE DÍA DEL PLAN (después del último que hizo): ${days[(lastIndex + 1) % days.length].name}`);

    const active = ctx.profile?.activeWorkoutSession as { dayName?: unknown } | null | undefined;
    if (active && typeof active.dayName === "string") lines.push(`EN CURSO AHORA: ${active.dayName}`);
    return lines.join("\n");
  },
};

const openRoutineGenerator: ChatTool = {
  description:
    "Deja listo el generador de rutinas de la app, prellenado con lo que sabes de lo que quiere: el usuario lo abre con un botón, revisa y genera. Pasa solo lo que te dijo o sabes.",
  parameters: {
    type: "object",
    properties: {
      strengthGoal: { type: "string", enum: [...STRENGTH_GOALS], description: "Lo que busca en el gimnasio: muscle (ganar músculo), strength (ganar fuerza), fat_loss (bajar grasa), maintain (mantenerse). Omítelo si no hace gimnasio" },
      runGoal: { type: "string", enum: [...RUN_GOALS], description: "Lo que busca corriendo: start (empezar desde cero), fitness (condición, sin carrera), 5k, 10k, half (21k), marathon (42k). Una sola carrera. Omítelo si no corre" },
      daysPerWeek: { type: "integer", description: "2 a 7, gimnasio y carrera juntos" },
      gymMinutes: { type: "integer", description: "Minutos por sesión de gimnasio, 20 a 180 (solo con strengthGoal). La carrera no lleva tiempo" },
      gymExperience: { type: "string", enum: [...GYM_EXPERIENCES], description: "Cuánto lleva en el gimnasio: new, under_1y, 1_3y, over_3y" },
      runVolume: { type: "string", enum: [...RUN_VOLUMES], description: "Cuánto corre hoy por semana: none, up_to_10 (hasta 10 km), 10_25, over_25" },
      easyPace: { type: "string", description: "Su ritmo suave, como \"6:15/km\"" },
      notes: { type: "string", description: "Lo que el generador debe tener en cuenta, en pocas palabras (máximo 300 caracteres)" },
    },
  },
  run(args, _ctx, state) {
    const suggestion = parseRoutineSuggestion(args);
    state.routineSuggestion = suggestion;
    const parts = [
      suggestion.strengthGoal ? `gimnasio: ${STRENGTH_GOAL_LABELS[suggestion.strengthGoal].toLowerCase()}` : "",
      suggestion.runGoal ? `carrera: ${RUN_GOAL_LABELS[suggestion.runGoal].toLowerCase()}` : "",
      suggestion.daysPerWeek ? `${suggestion.daysPerWeek} días` : "",
      suggestion.gymMinutes ? `${suggestion.gymMinutes} min de gimnasio` : "",
    ].filter(Boolean);
    return `Generador listo${parts.length ? ` (${parts.join(", ")})` : ""}: la app le muestra el botón "Abrir el generador". Ahí revisa el formulario y genera la rutina; no digas que ya está hecha.`;
  },
};

const TOOLS: Record<string, ChatTool> = {
  getDaySummary,
  getPlanOptions,
  estimateMeal,
  proposePlanOption,
  proposeMealLog,
  getTraining,
  openRoutineGenerator,
};

/** For Gemini's config: tools: [{ functionDeclarations: CHAT_TOOL_DECLARATIONS }] */
export const CHAT_TOOL_DECLARATIONS = Object.entries(TOOLS).map(([name, tool]) => ({
  name,
  description: tool.description,
  parametersJsonSchema: tool.parameters,
}));

export const CHAT_TOOL_NAMES = Object.keys(TOOLS);

/** The tools of one chat message, with their state: the proposals they made and the foods they know */
export function createChatTools(ctx: ToolContext) {
  const state: ToolState = { hypothetical: [], catalog: [], proposals: [], routineSuggestion: null, estimates: 0, calls: 0 };
  seedCatalog(state, ctx.profile?.nutritionalPlan as PlanLike | undefined);

  return {
    state,
    async execute(name: string | undefined, args: Record<string, unknown> | undefined): Promise<ToolResult> {
      const tool = name ? TOOLS[name] : undefined;
      if (!tool) return { error: `No existe la herramienta ${name}` };
      if (state.calls >= TOOL_LIMITS.calls) return { error: "Ya usaste suficientes herramientas: responde con lo que tienes" };
      state.calls += 1;
      try {
        return { output: await tool.run(args ?? {}, ctx, state) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
  };
}
