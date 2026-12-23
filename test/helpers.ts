import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { resetDaily } from "../lib/score/daily-cap.ts";
import { resetUsed } from "../lib/interview/interview.ts";
import type { ModelAnswer } from "../lib/score/model.ts";
process.env.SCORE_RETRY_DELAY_MS = "1"; // retries and vote stagger run instantly in unit tests
process.env.SCORE_STAGGER_MS = "0";

export function answer(over: Partial<Record<keyof ModelAnswer, string>> = {}): ModelAnswer {
  const levels = { keywords: "alto", achievements: "la_mayoria", spelling: "sin_errores", specificity: "concreto", ...over };
  const e = (id: keyof ModelAnswer) => ({ level: levels[id], summary: "Resumen del texto.", quotes: [] as string[] });
  const count = { sin_errores: 0, pocos: 2, varios: 5, muchos: 9 }[levels.spelling] ?? 0; // a count inside each level's range
  const errors = Array.from({ length: count }, (_, i) => ({ quote: `error${i}`, correction: `ok${i}` }));
  return { keywords: e("keywords"), achievements: e("achievements"), spelling: { ...e("spelling"), errors }, specificity: e("specificity") };
}

/** An error answer of Bedrock, as the SDK throws it. */
export const httpError = (name: string, httpStatusCode: number) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode } });

type Send = (input: ConverseCommandInput, options?: { abortSignal?: AbortSignal }) => Promise<unknown>;

/** Replaces the Bedrock client's send for the duration of `run`: no network in unit tests. */
export async function withBedrock<T>(impl: Send, run: () => Promise<T>): Promise<T> {
  resetDaily(); // each test starts on a fresh day count and no used interview
  resetUsed();
  const proto = BedrockRuntimeClient.prototype as unknown as { send: unknown };
  const real = proto.send;
  proto.send = function (command: { input: ConverseCommandInput }, options?: { abortSignal?: AbortSignal }) { return impl(command.input, options); };
  try {
    return await run();
  } finally {
    proto.send = real;
  }
}

/** A Converse response whose only block is the tool call with `input`. */
export const toolReply = (input: unknown, stopReason = "tool_use") => ({
  $metadata: { httpStatusCode: 200 },
  stopReason,
  usage: { inputTokens: 1, outputTokens: 1 },
  output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t1", name: "evaluate_cv", input } }] } },
});
