// The tool loop of a chat message (diseno §6.2): the model may ask for tools for up to `maxRounds` rounds; after
// that it has to answer without them. Pure: the model call comes injected, so the root Jest tests the loop with a
// fake model. Only types from the SDK.
import type { Content, FunctionCall, Part } from "@google/genai";
import type { ToolResult } from "./tools";

export const MAX_TOOL_ROUNDS = 3;

export interface ModelTurn {
  text: string;
  functionCalls: FunctionCall[];
  /** The model's content as it came (with its thought signatures, which Gemini needs back) */
  content?: Content;
  /** Why the model stopped (STOP, MAX_TOKENS…), for the logs */
  finishReason?: string;
}

export interface ToolLoopResult {
  text: string;
  /** Model calls made (tool rounds plus the final answer) */
  calls: number;
  /** The tools called, in order */
  toolCalls: string[];
  /** The tools that failed, with the error the model read */
  toolErrors: Array<{ name: string; error: string }>;
  /** Each model call's finish reason, in order ("?" if it gave none) */
  finishReasons: string[];
}

export async function runToolLoop(input: {
  contents: Content[];
  maxRounds?: number;
  /** One model call; with `allowTools` false it must answer in text */
  generate(contents: Content[], allowTools: boolean): Promise<ModelTurn>;
  execute(name: string | undefined, args: Record<string, unknown> | undefined): Promise<ToolResult>;
}): Promise<ToolLoopResult> {
  const maxRounds = input.maxRounds ?? MAX_TOOL_ROUNDS;
  const contents = [...input.contents];
  const toolCalls: string[] = [];
  const toolErrors: ToolLoopResult["toolErrors"] = [];
  const finishReasons: string[] = [];
  // Text the model wrote next to its tool calls: the answer if the last call gives none
  let earlierText = "";

  for (let round = 0; ; round++) {
    const allowTools = round < maxRounds;
    const turn = await input.generate(contents, allowTools);
    finishReasons.push(turn.finishReason ?? "?");
    if (!allowTools || turn.functionCalls.length === 0) {
      return { text: turn.text.trim() || earlierText, calls: round + 1, toolCalls, toolErrors, finishReasons };
    }
    if (turn.text.trim()) earlierText = turn.text.trim();

    contents.push(turn.content ?? { role: "model", parts: turn.functionCalls.map((functionCall) => ({ functionCall })) });
    // In order: an estimate the model asked for before a proposal is in the catalog when the proposal runs
    const responses: Part[] = [];
    for (const call of turn.functionCalls) {
      toolCalls.push(call.name ?? "?");
      const result = await input.execute(call.name, call.args);
      if ("error" in result) toolErrors.push({ name: call.name ?? "?", error: result.error });
      responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: result } });
    }
    contents.push({ role: "user", parts: responses });
  }
}
