import type { Part } from "@google/genai";
import { aiEndpoint } from "../http";
import { recordUsage } from "../usage";
import { consumeOrReject } from "../limits";
import { generateContentWithRetry, MODELS, requireAi } from "../ai/gemini";
import { WORKOUT_PLAN_SCHEMA } from "../ai/schemas";
import { normalizeWorkoutPlan, WORKOUT_PLAN_INSTRUCTION } from "../ai/tasks/workoutPlan";

interface WorkoutFile {
  base64Data?: string;
  mimeType?: string;
  text?: string;
}

// Workout plan from one or more photos, PDFs or text files (heavy model).
// Exercise names go through canonicalExerciseName and muscle groups are limited to MUSCLE_GROUPS. No youtubeUrl.
export const analizarPlanEntrenamiento = aiEndpoint("analizarPlanEntrenamiento", "Error analyzing workout plan", async ({ req, res, uid }) => {
  const { files, localDate } = req.body ?? {};
  if (!files || !Array.isArray(files)) {
    res.status(400).json({ error: "Missing or invalid parameter: files" });
    return;
  }

  const ai = requireAi(res);
  if (!ai) return;
  // Counts toward the daily analyses of the plan (limits.ts) before the model is called
  if (!(await consumeOrReject(res, uid, "analysis", localDate))) return;

  const parts: Part[] = [];
  (files as WorkoutFile[]).forEach((file) => {
    if (file.text) {
      parts.push({ text: `Texto de la rutina: ${file.text}` });
    } else if (file.base64Data && file.mimeType) {
      parts.push({ inlineData: { data: file.base64Data, mimeType: file.mimeType } });
    }
  });

  const response = await generateContentWithRetry(ai, {
    model: MODELS.heavy,
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction: WORKOUT_PLAN_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: WORKOUT_PLAN_SCHEMA,
    },
  });
  await recordUsage(uid, "workoutPlan", response.usageMetadata, MODELS.heavy, localDate);

  res.status(200).json(normalizeWorkoutPlan(JSON.parse(response.text || "{}")));
});
