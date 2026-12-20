import { Schema, Type } from "@google/genai";
import { INGREDIENT_UNITS } from "../shared/ingredients";
import { MEAL_SLOTS, PLANNED_SLOTS } from "../shared/meals/slots";
import { MEMORY_CATEGORIES } from "../shared/memory/memory";
import { MUSCLE_GROUPS } from "../shared/workouts/exercises";
import { RUN_TYPES } from "../shared/workouts/types";

// Response schemas for Gemini's structured output. The code still validates and normalizes every response
// (ai/tasks/*): a schema guides the model, it doesn't guarantee the values.

const enumOf = (values: readonly string[], extra: Partial<Schema> = {}): Schema => ({
  type: Type.STRING,
  format: "enum",
  enum: [...values],
  ...extra,
});

/** The daily advice: the text, and which plan option, complement and reduction it recommends (numbered from 1) */
export const ADVICE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    text: { type: Type.STRING, description: "El consejo, en máximo 2 frases" },
    optionIndex: {
      type: Type.INTEGER,
      nullable: true,
      description: "Número de la opción del plan que recomiendas, tal como aparece en el contexto (Opción 3 → 3). null si no recomiendas una opción del plan.",
    },
    complementIndex: {
      type: Type.INTEGER,
      nullable: true,
      description: "Número del complemento de esa opción que recomiendas (1, 2, 3). null si no agregas ninguno.",
    },
    reductionIndex: {
      type: Type.INTEGER,
      nullable: true,
      description: "Número de la reducción de esa opción que recomiendas (1, 2, 3). null si no reduces ninguna porción.",
    },
  },
  required: ["text", "optionIndex", "complementIndex", "reductionIndex"],
  propertyOrdering: ["text", "optionIndex", "complementIndex", "reductionIndex"],
};

export const MACROS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    calories: { type: Type.NUMBER, description: "kcal, entero" },
    protein: { type: Type.NUMBER, description: "gramos, entero" },
    carbs: { type: Type.NUMBER, description: "gramos, entero" },
    fats: { type: Type.NUMBER, description: "gramos, entero" },
  },
  required: ["calories", "protein", "carbs", "fats"],
  propertyOrdering: ["calories", "protein", "carbs", "fats"],
};

/** An ingredient with its own macros, for `quantity` of it */
const ingredientSchema = (unit: Schema): Schema => ({
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: "En español, diciendo si es crudo o cocido cuando importa" },
    quantity: { type: Type.NUMBER },
    unit,
    macros: { ...MACROS_SCHEMA, description: "Macros de esa cantidad del ingrediente" },
  },
  required: ["name", "quantity", "unit", "macros"],
  propertyOrdering: ["name", "quantity", "unit", "macros"],
});

export const FOOD_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: "Nombre corto del plato, en español" },
    ingredients: { type: Type.ARRAY, items: ingredientSchema(enumOf(INGREDIENT_UNITS)) },
    assumptions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Supuestos que hiciste y el usuario puede corregir, en frases cortas. Vacío si no hiciste ninguno.",
    },
    mentionedSlot: enumOf(MEAL_SLOTS, {
      nullable: true,
      description: "Solo si el usuario dice explícitamente qué comida es. Si no lo dice, null.",
    }),
  },
  required: ["name", "ingredients", "assumptions", "mentionedSlot"],
  propertyOrdering: ["name", "ingredients", "assumptions", "mentionedSlot"],
};

export const INGREDIENTS_MACROS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    // The user's own units, which can be anything ("oz", "rebanadas"): no enum here
    ingredients: { type: Type.ARRAY, items: ingredientSchema({ type: Type.STRING }) },
  },
  required: ["ingredients"],
};

export const NUTRITION_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    calories: { type: Type.NUMBER },
    protein: { type: Type.NUMBER },
    carbs: { type: Type.NUMBER },
    fats: { type: Type.NUMBER },
    advice: { type: Type.STRING },
    restrictions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Alergias, intolerancias y alimentos que el plan prohíbe o pide evitar, tal como los dice el plan. Vacío si no hay.",
    },
    exchanges: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "Nombre del grupo de intercambio, ej. Proteínas, Harinas, Frutas, Leche, Grasas, etc." },
          qty: { type: Type.STRING, description: "Cantidad diaria recomendada, ej. '12', '7', 'Libres', '2+'" },
        },
        required: ["name", "qty"],
      },
      description: "Lista de porciones o grupos de intercambio diarios recomendados en el plan (si están de alguna forma presentes).",
    },
    equivalences: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          group: { type: Type.STRING, description: "Grupo de intercambio, igual que en exchanges" },
          food: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          unit: { type: Type.STRING },
        },
        required: ["group", "food", "quantity", "unit"],
      },
      description: "Tabla de equivalencias del plan: cuánto de cada alimento cuenta como una porción de su grupo. Solo si el plan la trae.",
    },
    meals: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, description: "Nombre del tiempo de comida tal como lo dice el plan, ej. Desayuno, Media mañana, Almuerzo, Cena" },
          slot: enumOf(PLANNED_SLOTS, {
            description:
              "Tiempo normalizado: breakfast = desayuno, morning_snack = merienda o snack de media mañana, lunch = almuerzo o comida, afternoon_snack = merienda de la tarde, dinner = cena o snack nocturno",
          }),
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: "Título de la opción, ej. Avena con frutas" },
                macros: MACROS_SCHEMA,
                ingredients: { type: Type.ARRAY, items: ingredientSchema({ type: Type.STRING }) },
              },
              required: ["title", "macros", "ingredients"],
            },
          },
        },
        required: ["type", "slot", "options"],
      },
    },
  },
  required: ["name", "calories", "protein", "carbs", "fats", "restrictions", "meals"],
};

export const BODY_COMPOSITION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    weight: { type: Type.NUMBER, description: "kg" },
    bodyFat: { type: Type.NUMBER, description: "% de 0 a 100" },
    muscleMass: { type: Type.NUMBER, description: "kg" },
    measuredAt: { type: Type.STRING, nullable: true, description: "Fecha de la medición en formato YYYY-MM-DD, o null si el reporte no la trae" },
  },
  required: ["weight", "measuredAt"],
};

const EXERCISE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: "Nombre del ejercicio en español" },
    sets: { type: Type.STRING, description: "Series" },
    reps: { type: Type.STRING, description: "Repeticiones o tiempo (\"8-12\", \"30 s\")" },
    description: { type: Type.STRING, description: "Breve descripción de técnica" },
    muscleGroups: { type: Type.ARRAY, items: enumOf(MUSCLE_GROUPS) },
  },
  required: ["name", "sets", "reps", "description", "muscleGroups"],
};

/** One block of a day. Flat, since a schema can't express the union: the fields of each kind, the rest null */
const WORKOUT_BLOCK_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: enumOf(["strength", "run", "mobility"], { description: "strength: ejercicios de fuerza; run: carrera; mobility: movilidad o estiramientos" }),
    exercises: { type: Type.ARRAY, nullable: true, items: EXERCISE_SCHEMA, description: "Solo en strength" },
    runType: enumOf(RUN_TYPES, { nullable: true, description: "Solo en run. easy: suave; tempo; intervals: intervalos o series; long: largo" }),
    durationMin: { type: Type.NUMBER, nullable: true, description: "Minutos (run y mobility)" },
    distanceKm: { type: Type.NUMBER, nullable: true, description: "Solo en run" },
    targetPace: { type: Type.STRING, nullable: true, description: "Solo en run, como \"5:30/km\"" },
    zone: { type: Type.INTEGER, nullable: true, description: "Solo en run: zona de frecuencia cardiaca 1-5" },
    intervals: {
      type: Type.OBJECT,
      nullable: true,
      description: "Solo en run de intervalos",
      properties: {
        reps: { type: Type.INTEGER },
        work: { type: Type.STRING, description: "\"400 m\" o \"3 min\"" },
        rest: { type: Type.STRING, description: "\"90 s\" o \"2 min trotando\"" },
      },
      required: ["reps", "work", "rest"],
    },
    notes: { type: Type.STRING, nullable: true, description: "Indicación breve (calentamiento, terreno, qué estirar)" },
  },
  required: ["kind"],
};

const WORKOUT_DAYS_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: "Ej. Día 1: Fuerza + carrera suave" },
      blocks: { type: Type.ARRAY, items: WORKOUT_BLOCK_SCHEMA, description: "En el orden en que se hacen. Vacío en un día de descanso" },
    },
    required: ["name", "blocks"],
  },
};

/** A workout plan extracted from files (analizarPlanEntrenamiento) */
export const WORKOUT_PLAN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    days: WORKOUT_DAYS_SCHEMA,
  },
  required: ["name", "days"],
};

/** A generated week (generarPlanEntrenamiento) */
export const ROUTINE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING, description: "Nombre corto de la rutina, ej. \"10k + fuerza · 4 días\"" },
    days: WORKOUT_DAYS_SCHEMA,
    rationale: { type: Type.STRING, description: "Por qué la semana se ve así, en 2 o 3 frases, tratando de tú" },
  },
  required: ["name", "days", "rationale"],
};

/** Memory consolidation: what to create, update, confirm or delete. Flat, since a schema can't express the union */
export const MEMORY_OPS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    operations: {
      type: Type.ARRAY,
      description: "Vacío si no hay nada duradero que guardar (es lo normal)",
      items: {
        type: Type.OBJECT,
        properties: {
          op: enumOf(["create", "update", "delete", "confirm"]),
          key: { type: Type.STRING, description: "categoría.tema, ej. food.pan_cuadrado" },
          category: enumOf(MEMORY_CATEGORIES, { nullable: true, description: "La categoría de la clave. null en delete y confirm" }),
          text: { type: Type.STRING, nullable: true, description: "El hecho en tercera persona, máximo 120 caracteres. null en delete y confirm" },
          foods: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Alimentos que menciona, en minúsculas y sin acentos" },
          stance: enumOf(["avoid", "prefer"], { nullable: true }),
          expiresAt: { type: Type.STRING, nullable: true, description: "YYYY-MM-DD si es temporal; si no, null" },
          evidence: { type: Type.STRING, description: "Cita textual del mensaje del usuario" },
        },
        required: ["op", "key", "category", "text", "foods", "stance", "expiresAt", "evidence"],
        propertyOrdering: ["op", "key", "category", "text", "foods", "stance", "expiresAt", "evidence"],
      },
    },
  },
  required: ["operations"],
};
