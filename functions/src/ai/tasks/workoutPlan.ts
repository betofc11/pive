// Extract a workout plan. Pure (no SDK imports), so the root Jest can test it.
import { TRAINING_RULES } from "../prompts/training";
import type { WorkoutPlanAnalysis, WorkoutPlanDay, WorkoutPlanExercise } from "../../shared/api";
import { canonicalExerciseName, isMuscleGroup } from "../../shared/workouts/exercises";
import { normalizeWorkoutDays, type WorkoutBlock, type WorkoutExercise } from "../../shared/workouts/types";
import { asObject, asText } from "./normalize";

const WORKOUT_PLAN_TASK = `# Tu tarea: extraer una rutina de entrenamiento
Analiza esta rutina de entrenamiento (puede ser una o varias fotos, capturas de pantalla, archivos de texto o PDFs).
Extrae la rutina dividida en días, y cada día en bloques, en el orden en que se hacen:
- strength: los ejercicios de fuerza, con el nombre, las series (sets), las repeticiones (reps), una breve descripción de la técnica en español (máximo 1 frase) y los grupos musculares que trabaja.
- run: una carrera, con su tipo (easy: suave o rodaje; tempo; intervals: series o intervalos; long: largo), y lo que diga la rutina de duración, distancia, ritmo, zona e intervalos (repeticiones, trabajo y descanso).
- mobility: movilidad, estiramientos o yoga, con sus minutos (si no los dice, estima 10).
- Si algún día no tiene un nombre claro, genera un nombre descriptivo en español (ej: "Día 1: Push", "Día 2: Carrera suave", "Día 3: Piernas").
- No inventes lo que la rutina no dice: deja en null los datos de carrera que no aparecen.
- Un día de descanso que la rutina lista va con sus bloques vacíos.`;

export const WORKOUT_PLAN_INSTRUCTION = `${TRAINING_RULES}\n\n${WORKOUT_PLAN_TASK}`;

const toPlanExercise = (exercise: WorkoutExercise): WorkoutPlanExercise | null => {
  const name = canonicalExerciseName(exercise.name);
  if (!name) return null;
  return {
    name,
    sets: exercise.sets,
    reps: exercise.reps,
    description: exercise.description,
    muscleGroups: [...new Set((exercise.muscleGroups ?? []).filter(isMuscleGroup))],
  };
};

/**
 * The days the model wrote, with blocks: unknown blocks dropped, canonical exercise names, muscle groups from the
 * list and no youtubeUrl. A day the model wrote in the old format (`exercises`) becomes one strength block. Each day
 * also carries its strength exercises as `exercises`, for apps before phase 4.
 */
export function normalizePlanDays(days: unknown): WorkoutPlanDay[] {
  return normalizeWorkoutDays(days).map((day) => {
    const blocks = day.blocks
      .map((block): WorkoutBlock | null => {
        if (block.kind !== "strength") return block;
        const exercises = block.exercises.map(toPlanExercise).filter((e): e is WorkoutPlanExercise => e !== null);
        return exercises.length > 0 ? { kind: "strength", exercises } : null;
      })
      .filter((b): b is WorkoutBlock => b !== null);
    const exercises = blocks.flatMap((b) => (b.kind === "strength" ? (b.exercises as WorkoutPlanExercise[]) : []));
    // A day without blocks is kept: it can be a rest day the plan lists on purpose
    return { name: day.name, blocks, exercises };
  });
}

export function normalizeWorkoutPlan(rawValue: unknown): WorkoutPlanAnalysis {
  const raw = asObject(rawValue);
  return { name: asText(raw.name, "Mi rutina"), days: normalizePlanDays(raw.days) };
}
