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
}

export interface ToolLoopResult {
  text: string;
  /** Model calls made (tool rounds plus the final answer) */
  calls: number;
  /** The tools called, in order */
  toolCalls: string[];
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

  for (let round = 0; ; round++) {
    const allowTools = round < maxRounds;
    const turn = await input.generate(contents, allowTools);
    if (!allowTools || turn.functionCalls.length === 0) {
      return { text: turn.text.trim(), calls: round + 1, toolCalls };
    }

    contents.push(turn.content ?? { role: "model", parts: turn.functionCalls.map((functionCall) => ({ functionCall })) });
    // In order: an estimate the model asked for before a proposal is in the catalog when the proposal runs
    const responses: Part[] = [];
    for (const call of turn.functionCalls) {
      toolCalls.push(call.name ?? "?");
      const result = await input.execute(call.name, call.args);
      responses.push({ functionResponse: { ...(call.id ? { id: call.id } : {}), name: call.name, response: result } });
    }
    contents.push({ role: "user", parts: responses });
  }
}
