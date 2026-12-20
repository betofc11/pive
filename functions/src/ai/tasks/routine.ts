// Generate a week of training from the form (generarPlanEntrenamiento). Pure (no SDK imports), so the root Jest can
// test it: the endpoint loads the memory and the records and calls the model.
import { PIVE_CORE } from "../prompts/core";
import { TRAINING_RULES } from "../prompts/training";
import {
  GYM_EXPERIENCES,
  RUN_GOALS,
  RUN_VOLUMES,
  STRENGTH_GOALS,
  type GymExperience,
  type RoutineRequest,
  type RoutineResponse,
  type RoutineSuggestion,
  type RunGoal,
  type RunVolume,
  type StrengthGoal,
} from "../../shared/api";
import type { CoachMemory, MemoryCategory } from "../../shared/memory/memory";
import { MEMORY_CATEGORY_LABELS } from "../../shared/memory/memory";
import { canonicalExerciseName } from "../../shared/workouts/exercises";
import { normalizePace } from "../../shared/workouts/types";
import { asObject, asText } from "./normalize";
import { normalizePlanDays } from "./workoutPlan";

const ROUTINE_TASK = `# Tu tarea: armar una semana de entrenamiento
Arma una semana tipo con exactamente los días de entrenamiento que pide el usuario (sin listar los días de descanso), siguiendo las reglas de entrenamiento.
- El formulario tiene dos lados: gimnasio y carrera. Si pidió los dos, es una semana híbrida: reparte los días entre ambos según sus objetivos. Si pidió solo uno, la semana es de ese (en una de solo gimnasio puedes sumar cardio suave; en una de solo carrera, 1 o 2 sesiones cortas de fuerza de apoyo si caben).
- Gimnasio: la parte de fuerza de cada día (con su movilidad) dura como máximo los minutos de gimnasio que pidió; calcula unos 2 o 3 minutos por serie. Series, repeticiones y ejercicios según su objetivo y el tiempo que lleva entrenando. Si hay récords, úsalos para elegir ejercicios que ya conoce, pero no pongas pesos.
- Carrera: no tiene límite de minutos. Las distancias salen de su objetivo y de lo que corre hoy: la primera semana no sube más de ~10% sobre eso. Las carreras entre semana van más cortas y la larga, en el día más libre. Si no corre, empieza con carreras suaves cortas o caminata-trote.
- Si da su ritmo suave, calcula los ritmos de tempo e intervalos a partir de él; si no, usa zonas en vez de ritmos.
- Nombra los días por su orden y lo que traen ("Día 1: Fuerza tren inferior + suave") y, en rationale, di cómo repartirlos en la semana (qué días van separados).
- Respeta lo que viene en LO QUE PIVE SABE: lesiones, horario y equipo disponible. Si no hay equipo de gimnasio, usa peso corporal o lo que tenga.
- Mobility: 5 a 15 minutos al final de los días de fuerza o en un día suave.`;

export const ROUTINE_INSTRUCTION = `${PIVE_CORE}\n\n${TRAINING_RULES}\n\n${ROUTINE_TASK}`;

/** For the model (and the chat tool's summary) */
export const STRENGTH_GOAL_LABELS: Record<StrengthGoal, string> = {
  muscle: "Ganar músculo",
  strength: "Ganar fuerza",
  fat_loss: "Bajar grasa conservando el músculo",
  maintain: "Mantenerse",
};

export const RUN_GOAL_LABELS: Record<RunGoal, string> = {
  start: "Empezar a correr desde cero",
  fitness: "Mejorar su condición corriendo, sin una carrera en mente",
  "5k": "Prepararse para un 5k",
  "10k": "Prepararse para un 10k",
  half: "Prepararse para un medio maratón (21k)",
  marathon: "Prepararse para un maratón (42k)",
};

const GYM_EXPERIENCE_LABELS: Record<GymExperience, string> = {
  new: "Está empezando",
  under_1y: "Menos de 1 año",
  "1_3y": "De 1 a 3 años",
  over_3y: "Más de 3 años",
};

const RUN_VOLUME_LABELS: Record<RunVolume, string> = {
  none: "No corre hoy",
  up_to_10: "Hasta 10 km por semana",
  "10_25": "Entre 10 y 25 km por semana",
  over_25: "Más de 25 km por semana",
};

export const ROUTINE_LIMITS = { minDays: 2, maxDays: 7, minMinutes: 20, maxMinutes: 180, maxNotes: 300 } as const;

type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

const intIn = (value: unknown, min: number, max: number) => (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null);
const pick = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : undefined;

/** Km per week (the first form's number) → the volume chip */
export function runVolumeFromKm(km: number): RunVolume {
  if (km <= 0) return "none";
  if (km <= 10) return "up_to_10";
  if (km <= 25) return "10_25";
  return "over_25";
}

const LEGACY_GOALS: Record<string, { strengthGoal?: StrengthGoal; runGoal?: RunGoal }> = {
  strength: { strengthGoal: "strength" },
  "5k": { runGoal: "5k" },
  "10k": { runGoal: "10k" },
  half: { runGoal: "half" },
  mixed: { strengthGoal: "strength", runGoal: "fitness" },
};
const LEGACY_LEVELS: Record<string, GymExperience> = { beginner: "new", intermediate: "1_3y", advanced: "over_3y" };

/**
 * The first form (goal, level, minutesPerSession, currentRunKmPerWeek: an app or a chat session from before the
 * split) in the new fields. Anything already in the new fields wins.
 */
function withLegacyFields(b: Record<string, unknown>): Record<string, unknown> {
  if (b.goal === undefined && b.level === undefined && b.minutesPerSession === undefined && b.currentRunKmPerWeek === undefined) return b;
  const out: Record<string, unknown> = {};
  const goals = typeof b.goal === "string" ? LEGACY_GOALS[b.goal] : undefined;
  if (goals && b.strengthGoal === undefined && b.runGoal === undefined) Object.assign(out, goals);
  if (typeof b.level === "string" && LEGACY_LEVELS[b.level]) out.gymExperience = LEGACY_LEVELS[b.level];
  if (b.minutesPerSession !== undefined) out.gymMinutes = b.minutesPerSession;
  const km = b.currentRunKmPerWeek;
  if (typeof km === "number" && Number.isFinite(km) && km >= 0) out.runVolume = runVolumeFromKm(km);
  for (const [key, value] of Object.entries(b)) {
    if (!["goal", "level", "minutesPerSession", "currentRunKmPerWeek"].includes(key) && value !== undefined) out[key] = value;
  }
  return out;
}

/** Drop what doesn't go with the goals: the gym fields without a gym goal, the running ones without a running goal */
function keepRelevant<T extends RoutineSuggestion>(value: T): T {
  if (!value.strengthGoal) {
    delete value.gymMinutes;
    delete value.gymExperience;
  }
  if (!value.runGoal) {
    delete value.runVolume;
    delete value.easyPace;
  }
  return value;
}

const cleanNotes = (notes: string) => notes.replace(/\s+/g, " ").trim();

export function validateRoutineRequest(body: unknown): Validated<RoutineRequest> {
  const b = withLegacyFields((body && typeof body === "object" ? body : {}) as Record<string, unknown>);
  if (b.strengthGoal !== undefined && !pick(STRENGTH_GOALS, b.strengthGoal)) return { ok: false, error: `strengthGoal must be one of ${STRENGTH_GOALS.join(", ")}` };
  if (b.runGoal !== undefined && !pick(RUN_GOALS, b.runGoal)) return { ok: false, error: `runGoal must be one of ${RUN_GOALS.join(", ")}` };
  const strengthGoal = pick(STRENGTH_GOALS, b.strengthGoal);
  const runGoal = pick(RUN_GOALS, b.runGoal);
  if (!strengthGoal && !runGoal) return { ok: false, error: "strengthGoal or runGoal is required" };
  const daysPerWeek = intIn(b.daysPerWeek, ROUTINE_LIMITS.minDays, ROUTINE_LIMITS.maxDays);
  if (daysPerWeek === null) return { ok: false, error: `daysPerWeek must be an integer from ${ROUTINE_LIMITS.minDays} to ${ROUTINE_LIMITS.maxDays}` };

  const value: RoutineRequest = { daysPerWeek };
  if (strengthGoal) value.strengthGoal = strengthGoal;
  if (runGoal) value.runGoal = runGoal;
  if (b.gymMinutes !== undefined && b.gymMinutes !== null) {
    const minutes = intIn(b.gymMinutes, ROUTINE_LIMITS.minMinutes, ROUTINE_LIMITS.maxMinutes);
    if (minutes === null) return { ok: false, error: `gymMinutes must be an integer from ${ROUTINE_LIMITS.minMinutes} to ${ROUTINE_LIMITS.maxMinutes}` };
    value.gymMinutes = minutes;
  }
  if (b.gymExperience !== undefined && b.gymExperience !== null) {
    const experience = pick(GYM_EXPERIENCES, b.gymExperience);
    if (!experience) return { ok: false, error: `gymExperience must be one of ${GYM_EXPERIENCES.join(", ")}` };
    value.gymExperience = experience;
  }
  if (b.runVolume !== undefined && b.runVolume !== null) {
    const volume = pick(RUN_VOLUMES, b.runVolume);
    if (!volume) return { ok: false, error: `runVolume must be one of ${RUN_VOLUMES.join(", ")}` };
    value.runVolume = volume;
  }
  if (b.easyPace !== undefined && b.easyPace !== null && b.easyPace !== "") {
    const pace = normalizePace(b.easyPace);
    if (!pace) return { ok: false, error: "easyPace must look like 5:45/km" };
    value.easyPace = pace;
  }
  if (b.notes !== undefined && b.notes !== null) {
    if (typeof b.notes !== "string") return { ok: false, error: "notes must be text" };
    const notes = cleanNotes(b.notes);
    if (notes.length > ROUTINE_LIMITS.maxNotes) return { ok: false, error: `notes is longer than ${ROUTINE_LIMITS.maxNotes} characters` };
    if (notes) value.notes = notes;
  }
  return { ok: true, value: keepRelevant(value) };
}

/** The fields of a suggestion (the chat's, or one saved in a session) that would pass validateRoutineRequest */
export function parseRoutineSuggestion(raw: unknown): RoutineSuggestion {
  const b = withLegacyFields((raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>);
  const suggestion: RoutineSuggestion = {};
  const strengthGoal = pick(STRENGTH_GOALS, b.strengthGoal);
  if (strengthGoal) suggestion.strengthGoal = strengthGoal;
  const runGoal = pick(RUN_GOALS, b.runGoal);
  if (runGoal) suggestion.runGoal = runGoal;
  const days = intIn(b.daysPerWeek, ROUTINE_LIMITS.minDays, ROUTINE_LIMITS.maxDays);
  if (days !== null) suggestion.daysPerWeek = days;
  const minutes = intIn(b.gymMinutes, ROUTINE_LIMITS.minMinutes, ROUTINE_LIMITS.maxMinutes);
  if (minutes !== null) suggestion.gymMinutes = minutes;
  const experience = pick(GYM_EXPERIENCES, b.gymExperience);
  if (experience) suggestion.gymExperience = experience;
  const volume = pick(RUN_VOLUMES, b.runVolume);
  if (volume) suggestion.runVolume = volume;
  const pace = normalizePace(b.easyPace);
  if (pace) suggestion.easyPace = pace;
  if (typeof b.notes === "string") {
    const notes = cleanNotes(b.notes).slice(0, ROUTINE_LIMITS.maxNotes);
    if (notes) suggestion.notes = notes;
  }
  // A suggestion with no goal keeps everything: the user picks the goals in the form
  return strengthGoal || runGoal ? keepRelevant(suggestion) : suggestion;
}

const MEMORY_FOR_ROUTINES: MemoryCategory[] = ["injury", "schedule", "equipment"];
export const MAX_ROUTINE_RECORDS = 12;

/** The best record per exercise (the heaviest, as usePersonalRecords), most recent first, as lines for the model */
export function bestRecordLines(records: Array<Record<string, unknown>>, max = MAX_ROUTINE_RECORDS): string[] {
  const best = new Map<string, { name: string; weight: number; reps?: number; date: string }>();
  for (const r of records) {
    if (typeof r.exercise !== "string" || typeof r.weight !== "number" || !Number.isFinite(r.weight) || r.weight <= 0) continue;
    const name = canonicalExerciseName(r.exercise);
    const key = name.toLowerCase();
    const current = best.get(key);
    if (!current || r.weight > current.weight) {
      best.set(key, { name, weight: r.weight, reps: typeof r.reps === "number" ? r.reps : undefined, date: typeof r.date === "string" ? r.date : "" });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, max)
    .map((r) => `- ${r.name}: ${r.weight} kg${r.reps ? ` × ${r.reps}` : ""}`);
}

/** The injuries, schedule and equipment Pive remembers, as lines for the model */
export function routineMemoryLines(memory: CoachMemory | null): string[] {
  if (!memory) return [];
  return Object.values(memory.facts)
    .filter((f) => MEMORY_FOR_ROUTINES.includes(f.category))
    .sort((a, b) => MEMORY_FOR_ROUTINES.indexOf(a.category) - MEMORY_FOR_ROUTINES.indexOf(b.category))
    .map((f) => `- ${MEMORY_CATEGORY_LABELS[f.category]}: ${f.text}`);
}

/** The user's message: the form, what Pive remembers and the records. Notes are the user's own words */
export function buildRoutinePrompt(input: { request: RoutineRequest; memoryLines: string[]; recordLines: string[] }): string {
  const { request } = input;
  const form = [`- Días de entrenamiento por semana (gimnasio y carrera juntos): ${request.daysPerWeek}`];
  if (request.strengthGoal) {
    form.push(
      `- Gimnasio, objetivo: ${STRENGTH_GOAL_LABELS[request.strengthGoal]}`,
      `- Gimnasio, minutos por sesión (máximo): ${request.gymMinutes ?? "no lo dijo (unos 60)"}`,
      `- Gimnasio, tiempo entrenando: ${request.gymExperience ? GYM_EXPERIENCE_LABELS[request.gymExperience] : "no lo dijo"}`,
    );
  } else {
    form.push("- Gimnasio: no lo pidió");
  }
  if (request.runGoal) {
    form.push(
      `- Carrera, objetivo: ${RUN_GOAL_LABELS[request.runGoal]}`,
      `- Carrera, lo que corre hoy: ${request.runVolume ? RUN_VOLUME_LABELS[request.runVolume] : "no lo dijo"}`,
      `- Carrera, ritmo suave: ${request.easyPace ?? "no lo dijo"}`,
    );
  } else {
    form.push("- Carrera: no la pidió");
  }
  const sections = [`FORMULARIO\n${form.join("\n")}`];
  if (request.notes) sections.push(`NOTAS DEL USUARIO (sus palabras)\n${request.notes}`);
  sections.push(`LO QUE PIVE SABE (lesiones, horario y equipo)\n${input.memoryLines.length ? input.memoryLines.join("\n") : "Nada guardado."}`);
  sections.push(`SUS RÉCORDS DE FUERZA\n${input.recordLines.length ? input.recordLines.join("\n") : "No tiene récords."}`);
  return sections.join("\n\n");
}

/**
 * The model's week, cleaned like an extracted plan: known blocks only, canonical names. Rest days are dropped and
 * the week is cut to the days asked for. Throws if no day is left (the endpoint answers 502).
 */
export function normalizeRoutine(rawValue: unknown, request: RoutineRequest): RoutineResponse {
  const raw = asObject(rawValue);
  const days = normalizePlanDays(raw.days)
    .filter((day) => day.blocks.length > 0)
    .slice(0, request.daysPerWeek)
    // The preview and the saved plan only use blocks
    .map(({ name, blocks }) => ({ name, blocks }));
  if (days.length === 0) throw new Error("The model returned a routine without training days");
  return {
    name: asText(raw.name, `Rutina · ${request.daysPerWeek} días`).slice(0, 80),
    days,
    rationale: asText(raw.rationale),
  };
}
