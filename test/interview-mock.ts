import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { toolReply } from "./helpers.ts";

export const ANSWERS_EN = [
  "I enjoy working with data and I like turning numbers into clear weekly reports for a team.",
  "SQL is my strongest skill; I used it to clean the sales tables during my internship.",
  "At my internship the weekly sales report took two days to build. My task was to make it faster. I wrote SQL queries and a pivot table that build it by themselves. The report now takes two hours.",
  "My biggest gap is dashboards; I am learning Power BI with a free course on weekends.",
  "I would ask my teammate for an example, read the documentation, and try it on a small copy of the data first.",
];
export const GOOD_EN: Record<number, string> = {
  1: "Why does this junior analyst role fit your background and what you want to do next?",
  2: "Which requirement of this role is your strongest, and where in your CV can we see it?",
  3: "Tell me about a time you made a slow process faster: the situation, your task, what you did and the result.",
  4: "What is the biggest gap between your CV and this posting, and how are you closing it?",
  5: "In your first weeks, a teammate gives you a task you have never done. What would you do?",
};
export const GOOD_ES: Record<number, string> = {
  1: "¿Por qué este cargo de analista junior encaja con tu experiencia y con lo que quieres hacer después?",
  2: "¿Cuál requisito de este cargo es tu mayor fortaleza y dónde se ve en tu hoja de vida?",
  3: "Cuéntame de una vez en que hiciste más rápido un proceso lento: la situación, tu tarea, lo que hiciste y el resultado.",
  4: "¿Cuál es la mayor brecha entre tu hoja de vida y esta oferta, y cómo la estás cerrando?",
  5: "En tus primeras semanas, un compañero te da una tarea que nunca has hecho. ¿Qué harías?",
};

export interface Seen { kind: "questions" | "feedback"; system: string; user: string; maxTokens?: number; ns: number[] }
type Opts = {
  questions?: (call: number, ns: number[]) => unknown; // call = 1-based count of question calls
  feedback?: (user: string) => unknown;
  fail?: (kind: "questions" | "feedback", call: number) => Error | null;
  stop?: string; // stopReason of the feedback reply
  good?: Record<number, string>;
};

/** The Bedrock stand-in of the interview tests: counts every call (a real call never happens) and answers what a careful model would. */
export function interviewSend(opts: Opts = {}) {
  const seen: Seen[] = [];
  const good = opts.good ?? GOOD_EN;
  const send = async (input: ConverseCommandInput) => {
    const system = input.system?.[0] && "text" in input.system[0] ? (input.system[0].text as string) : "";
    const first = input.messages?.[0]?.content?.[0];
    const user = first && "text" in first ? (first.text as string) : "";
    const kind = system.includes("mock interview questions") ? "questions" : "feedback";
    const ns = (system.match(/numbered ([\d, ]+), one per number/)?.[1] ?? "").split(",").map((x) => Number(x.trim())).filter(Boolean);
    seen.push({ kind, system, user, maxTokens: input.inferenceConfig?.maxTokens, ns });
    const call = seen.filter((s) => s.kind === kind).length;
    const err = opts.fail?.(kind, call);
    if (err) throw err;
    if (kind === "questions") return toolReply(opts.questions ? opts.questions(call, ns) : { questions: ns.map((n) => ({ n, question: good[n] })) });
    return toolReply(opts.feedback ? opts.feedback(user) : feedbackFor(ANSWERS_EN), opts.stop ?? "tool_use");
  };
  return { send, seen };
}

/** Feedback whose quotes are spans of `answers`. */
export function feedbackFor(answers: string[], star: Record<string, string | null> = {}) {
  return {
    items: answers.map((a, i) => ({
      n: i + 1,
      quote: a.split(/[.;]/)[0].trim(),
      strength: "You answered with a concrete detail.",
      improve: "Add a number or a result.",
      ...(i === 2 && { star: { situation: "At my internship the weekly sales report took two days to build", task: "My task was to make it faster", action: "I wrote SQL queries and a pivot table", result: "The report now takes two hours", ...star } }),
    })),
  };
}
