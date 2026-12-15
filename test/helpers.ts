import type { ModelAnswer } from "../lib/score/model.ts";

export function answer(over: Partial<Record<keyof ModelAnswer, string>> = {}): ModelAnswer {
  const levels = { keywords: "alto", achievements: "la_mayoria", spelling: "sin_errores", specificity: "concreto", ...over };
  const e = (id: keyof ModelAnswer) => ({ level: levels[id], summary: "Resumen del texto.", quotes: [] as string[] });
  return { keywords: e("keywords"), achievements: e("achievements"), spelling: e("spelling"), specificity: e("specificity") };
}
