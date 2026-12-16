import type { ModelAnswer } from "../lib/score/model.ts";

export function answer(over: Partial<Record<keyof ModelAnswer, string>> = {}): ModelAnswer {
  const levels = { keywords: "alto", achievements: "la_mayoria", spelling: "sin_errores", specificity: "concreto", ...over };
  const e = (id: keyof ModelAnswer) => ({ level: levels[id], summary: "Resumen del texto.", quotes: [] as string[] });
  const count = { sin_errores: 0, pocos: 2, varios: 5, muchos: 9 }[levels.spelling] ?? 0; // a count inside each level's range
  const errors = Array.from({ length: count }, (_, i) => ({ quote: `error${i}`, correction: `ok${i}` }));
  return { keywords: e("keywords"), achievements: e("achievements"), spelling: { ...e("spelling"), errors }, specificity: e("specificity") };
}
