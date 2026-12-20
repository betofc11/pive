import { randomUUID } from "node:crypto";
import { FunctionCallingConfigMode, ThinkingLevel } from "@google/genai";
import * as logger from "firebase-functions/logger";
import { aiEndpoint } from "../http";
import { db } from "../firestore";
import { recordUsage } from "../usage";
import { consumeOrReject, getTier, PLAN_LIMITS } from "../limits";
import { generateContentWithRetry, MODELS, requireAi } from "../ai/gemini";
import { estimateFood } from "../ai/estimateFood";
import { buildDayState, formatUserContext } from "../ai/context/dayState";
import { prepareDayAdvice } from "../ai/tasks/advice";
import {
  buildSummaryContents,
  CHAT_INSTRUCTION,
  CHAT_MAX_OUTPUT_TOKENS,
  cleanReply,
  SUMMARY_INSTRUCTION,
  SUMMARY_MAX_OUTPUT_TOKENS,
} from "../ai/tasks/chat";
import { memoryDoc, loadActiveMemory } from "../memory/store";
import { runToolLoop } from "../chat/loop";
import { buildChatContents, canReuseSession, historyForModel, initialMessages, parseCoachSession, planSummary, validateChatRequest } from "../chat/session";
import { consolidateSessionRef, loadLatestSession, loadSession, sessionsCollection, type StoredSession } from "../chat/store";
import { CHAT_TOOL_DECLARATIONS, createChatTools } from "../chat/tools";
import type { ChatMessage, ChatResponse, CoachSession } from "../shared/api";
import { parseCoachMemory } from "../shared/memory/memory";

const NO_GOALS_CONTEXT = "El usuario aún no tiene metas de macros: no hay presupuestos. Si pregunta por números, dile que complete su perfil.";

// Chat with Pive (diseno §6). Request: ChatRequest. Response: ChatResponse. 429 { code: 'limit_reached' } past the
// plan's daily messages. The model reads the user's data only through the context and the tools, all loaded here
// from the token's uid; it never writes to the log (proposals are confirmed in the app).
export const chatPive = aiEndpoint(
  "chatPive",
  "Error in the chat",
  async ({ req, res, uid }) => {
    const parsed = validateChatRequest(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const { message, localDate, localTime, quickAction, sessionId: requestedId } = parsed.value;

    const ai = requireAi(res);
    if (!ai) return;
    const tier = await getTier(uid);
    const quota = await consumeOrReject(res, uid, "chat", localDate, tier);
    if (!quota) return;
    const limits = PLAN_LIMITS[tier];
    const model = MODELS[limits.chatModel];
    const nowMs = Date.now();

    const [userSnap, logSnap, requested, latest] = await Promise.all([
      db.doc(`users/${uid}`).get(),
      db.doc(`users/${uid}/dailyLogs/${localDate}`).get(),
      requestedId ? loadSession(uid, requestedId) : Promise.resolve(null),
      loadLatestSession(uid),
    ]);
    const profile = userSnap.data();
    const log = logSnap.exists ? (logSnap.data() ?? null) : null;

    // 1. The session: today's while it's been active in the last 6 h; otherwise a new one
    const reused: StoredSession | null = [requested, latest].find((s) => s !== null && canReuseSession(s.session, localDate, nowMs)) ?? null;
    let ref = reused?.ref;
    let session: CoachSession;
    let showMemoryNotice = false;
    if (reused) {
      session = reused.session;
    } else {
      // Backup of the scheduled consolidation: the previous session goes into the memory before this one reads it
      if (latest && latest.session.consolidated === false) {
        await consolidateSessionRef(latest.ref, tier).catch((error) => console.warn("chatPive: backup consolidation failed:", error));
      }
      const memoryState = parseCoachMemory((await memoryDoc(uid).get()).data());
      showMemoryNotice = memoryState.enabled && memoryState.noticeSeenAt === undefined;
      ref = sessionsCollection(uid).doc();
      session = {
        localDate,
        startedAt: nowMs,
        lastMessageAt: nowMs,
        messages: initialMessages({ aiAdvice: log?.aiAdvice, showMemoryNotice, now: nowMs, newId: randomUUID }),
        proposals: [],
        consolidated: false,
      };
    }
    const sessionRef = ref!;

    // 2. Memory (null if off) and the day, calculated in code as in the advice
    const memory = await loadActiveMemory(uid, nowMs, limits.memoryFacts);
    const today = buildDayState({ profile, log, localDate, localTime, nowMs });
    const prep = prepareDayAdvice({ profile, log, localDate, localTime, nowMs, memory });
    const userContext = formatUserContext({ profile, memory, nowMs });
    const context = prep?.contents ?? [userContext, NO_GOALS_CONTEXT].filter(Boolean).join("\n\n");

    // 3. Long sessions: the oldest turns go into a summary (a light call, counted as chat usage)
    let summaryChanged = false;
    const toSummarize = planSummary(session);
    if (toSummarize) {
      try {
        const response = await generateContentWithRetry(ai, {
          model: MODELS.light,
          contents: buildSummaryContents(session.summary, toSummarize.messages),
          config: { systemInstruction: SUMMARY_INSTRUCTION, maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS },
        });
        await recordUsage(uid, "chat", response.usageMetadata, MODELS.light, localDate);
        const summary = response.text?.trim();
        if (summary) {
          session = { ...session, summary, summarizedUpTo: toSummarize.upTo };
          summaryChanged = true;
        }
      } catch (error) {
        // Without a summary the model sees more history: slower, but it still answers
        console.warn("chatPive: summary failed:", error);
      }
    }

    // 4. The model, with its tools (up to 3 rounds, then it has to answer)
    const country = (profile?.location as { country?: unknown } | undefined)?.country;
    const tools = createChatTools({
      localDate,
      localTime,
      nowMs,
      profile,
      today,
      memory,
      newId: randomUUID,
      loadDayLog: async (date) => (await db.doc(`users/${uid}/dailyLogs/${date}`).get()).data() ?? null,
      loadWorkouts: async (sinceMs) =>
        (await db.collection(`users/${uid}/workoutHistory`).where("finishedAt", ">=", sinceMs).orderBy("finishedAt").limit(50).get()).docs.map((d) =>
          d.data(),
        ),
      estimate: async (description) => {
        const result = await estimateFood(ai, { description, country: typeof country === "string" ? country : undefined });
        await recordUsage(uid, "chat", result.usageMetadata, result.model, localDate);
        return result.analysis;
      },
    });

    const loop = await runToolLoop({
      contents: buildChatContents({ context, summary: session.summary, history: historyForModel(session), message, quickAction }),
      execute: tools.execute,
      generate: async (contents, allowTools) => {
        const response = await generateContentWithRetry(ai, {
          model,
          contents,
          config: {
            systemInstruction: CHAT_INSTRUCTION,
            tools: [{ functionDeclarations: CHAT_TOOL_DECLARATIONS }],
            toolConfig: { functionCallingConfig: { mode: allowTools ? FunctionCallingConfigMode.AUTO : FunctionCallingConfigMode.NONE } },
            maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        await recordUsage(uid, "chat", response.usageMetadata, model, localDate);
        const candidate = response.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];
        return {
          text: parts.map((p) => (p.text && !p.thought ? p.text : "")).join(""),
          functionCalls: response.functionCalls ?? [],
          content: candidate?.content,
          finishReason: candidate?.finishReason,
        };
      },
    });
    // What the model did, without the conversation: enough to tell why a reply came without its card
    logger.info("chatPive turn", {
      model,
      quickAction: quickAction ?? null,
      calls: loop.calls,
      finishReasons: loop.finishReasons,
      toolCalls: loop.toolCalls,
      toolErrors: loop.toolErrors,
      proposals: tools.state.proposals.length,
      routineSuggestion: tools.state.routineSuggestion !== null,
    });

    // 5. Save the turn. Append-only, in a transaction: a message sent meanwhile from another device isn't lost
    const userMessage: ChatMessage = { id: randomUUID(), role: "user", text: message, createdAt: nowMs };
    const proposals = tools.state.proposals;
    const reply: ChatMessage = {
      id: randomUUID(),
      role: "assistant",
      text: cleanReply(loop.text),
      createdAt: Date.now(),
      ...(proposals.length > 0 ? { proposalIds: proposals.map((p) => p.id) } : {}),
      ...(tools.state.routineSuggestion ? { routineSuggestion: tools.state.routineSuggestion } : {}),
    };
    await db.runTransaction(async (tx) => {
      const stored = parseCoachSession((await tx.get(sessionRef)).data()) ?? session;
      const summary = summaryChanged ? session : stored;
      tx.set(sessionRef, {
        localDate: stored.localDate,
        startedAt: stored.startedAt,
        lastMessageAt: reply.createdAt,
        messages: [...stored.messages, userMessage, reply],
        proposals: [...stored.proposals, ...proposals],
        // New messages are consolidated again (only the ones after consolidatedUpTo)
        consolidated: false,
        consolidatedUpTo: stored.consolidatedUpTo ?? 0,
        ...(summary.summary && summary.summarizedUpTo !== undefined ? { summary: summary.summary, summarizedUpTo: summary.summarizedUpTo } : {}),
      });
    });
    // Only once the notice is saved in a session: if the model failed, the next message shows it again
    if (showMemoryNotice) await memoryDoc(uid).set({ noticeSeenAt: nowMs }, { merge: true });

    const result: ChatResponse = { sessionId: sessionRef.id, reply, proposals, remainingToday: quota.remaining };
    res.status(200).json(result);
  },
  // Up to 4 model calls, an estimate and maybe a summary and a consolidation
  { timeoutSeconds: 120 },
);
