import assert from "node:assert/strict";
import test from "node:test";
import { garbled, checkQuestion } from "../lib/interview/check.ts";
import { NOTE_NO_RESULT, NOTE_UNASSESSED } from "../lib/interview/constants.ts";
import { buildFeedback } from "../lib/interview/interview.ts";
import { converse, resetSends } from "../lib/score/model.ts";
import { withBedrock, toolReply } from "./helpers.ts";

// Invented answers in the shape of the gate's failing outputs (round 1 repair).
const A3 = "At my first job the monthly stock count had many mistakes. I had to find the cause. I wrote a script and I tested it against three past months.";
const A3_ES = "En mi primer empleo el conteo mensual tenía muchos errores. Mi tarea era hallar la causa. Escribí un script y lo probé con tres meses anteriores.";
const others = ["I like data work.", "SQL is my main skill.", A3, "My gap is dashboards.", "I would ask and read the docs."];
const raw = (star: Record<string, string | null>, strength = "Clear.", improve = "Add detail.") => [1, 2, 3, 4, 5].map((n) => ({
  n, quote: others[n - 1].split(".")[0], strength, improve,
  ...(n === 3 && { star: { situation: "the monthly stock count had many mistakes", task: "I had to find the cause", action: "I wrote a script", result: null, ...star } }),
}));

const star = (r: ReturnType<typeof raw>, ans: string, lang: "en" | "es" = "en") => {
  const a = [...others]; a[2] = ans; r[2].quote = ans.split(".")[0];
  return buildFeedback(r, a, lang)[2];
};
test("F1: a quote of the answer is shown as said, never judged: 'I improved the deploy script' stays a quote", () => {
  const ans = "At my job deploys failed often. I had to fix it. I improved the deploy script.";
  const f = star(raw({ situation: "deploys failed often", task: "I had to fix it", action: "I wrote a script", result: "I improved the deploy script" }), ans);
  assert.equal(f.star!.action, null); // not in the answer
  assert.equal(f.star!.result, null); // no action quote to come after
  const g = star(raw({ situation: "deploys failed often", task: "I had to fix it", action: "I had to fix it", result: "I improved the deploy script" }), ans);
  assert.equal(g.star!.action, null); // overlaps the task
  const h = star(raw({ situation: "deploys failed often", task: "I had to fix it", action: "I improved the deploy script", result: null }), ans);
  assert.equal(h.star!.action, "I improved the deploy script");
  assert.equal(h.star!.result, null);
  assert.equal(h.improve, NOTE_NO_RESULT.en);
});
test("F1: the gate's answer: the result quote must follow the action quote and not overlap it", () => {
  const ok = star(raw({ result: "and I tested it against three past months" }), A3);
  assert.equal(ok.star!.action, "I wrote a script"); // shown as said; whether it is a result is the visitor's to read
  assert.equal(ok.star!.result, "and I tested it against three past months");
  const inside = star(raw({ action: "I wrote a script and I tested it", result: "I tested it against three past months" }), A3);
  assert.equal(inside.star!.result, null);
  const es = star(raw({ situation: "el conteo mensual tenía muchos errores", task: "Mi tarea era hallar la causa", action: "Escribí un script", result: "lo probé con tres meses anteriores" }), A3_ES, "es");
  assert.equal(es.star!.result, "lo probé con tres meses anteriores");
});
test("F1: a result quote placed before the action is not found", () => {
  const ans = "The errors dropped from 30 to 4 each month. Before that I wrote a script.";
  const f = star(raw({ situation: null, task: null, action: "I wrote a script", result: "The errors dropped from 30 to 4 each month" }), ans);
  assert.equal(f.star!.action, "I wrote a script");
  assert.equal(f.star!.result, null);
  assert.equal(f.improve, NOTE_NO_RESULT.en);
});
test("F2: a STAR strength or improve that names a part or a result becomes the template", () => {
  for (const w of ["great impact", "Strong results.", "You gave a clear outcome", "Buen logro", "Muy buen resultado", "Se nota el impacto", "You achieved a lot", "Lo que logró es claro"]) {
    const f = star(raw({ result: null }, w, w), A3);
    assert.equal(f.strength, "Your answer covers situation, task and action.", w);
    assert.equal(f.improve, NOTE_NO_RESULT.en, w);
  }
  const f = star(raw({ action: "I wrote a script", result: "I tested it against three past months" }, "Clear and in order.", "great impact"), A3);
  assert.equal(f.strength, "Clear and in order.");
  assert.equal(f.improve, NOTE_UNASSESSED.en);
});
test("G4: part names are not claims: a strength that names the situation and actions survives", () => {
  const f = star(raw({ result: null }, "You described the situation and your actions clearly.", "Cuentas bien la situación y la tarea."), A3);
  assert.equal(f.strength, "You described the situation and your actions clearly.");
  assert.equal(f.improve, NOTE_NO_RESULT.en); // no result quote: the template still wins
  const g = star(raw({ action: "I wrote a script", result: "I tested it against three past months" }, "Clear.", "Cuentas bien la situación y la tarea."), A3);
  assert.equal(g.improve, "Cuentas bien la situación y la tarea.");
});
test("F2: null, none and empty text become the fixed template in the CV language", () => {
  for (const bad of ["null", "None", "", " n/a "]) {
    const f = buildFeedback(raw({}, bad, bad), others, "es")[0];
    assert.equal(f.strength, NOTE_UNASSESSED.es);
    assert.equal(f.improve, NOTE_UNASSESSED.es);
  }
});
test("F3: the garbled Spanish question is refused, normal ones pass", () => {
  const bad = "Cuén situación desafiante enfrentaste al liderar tu equipo y cuál fue el resultado al resolverla?";
  assert.equal(garbled(bad, "es"), true);
  assert.equal(checkQuestion(bad, "fit", "es"), "garbled");
  assert.equal(garbled("¿Qué situación desafiante enfrentaste al liderar tu equipo?", "es"), false);
  assert.equal(garbled("Why does this role fit your goals, and what are your strengths?", "en"), false);
  assert.equal(garbled("Whyyy does this rolle fit?", "en"), true);
});
test("F3: good questions with dashes, quotes and # pass; non-Latin letters are refused", () => {
  for (const q of ["How would you use SQL and Python (pandas) to clean a 2-million-row sales table — step by step?",
    "Your CV lists ETL work at Acme Co. — what's the strongest skill you'd bring here?", "How have you applied C++ or C# in production systems?",
    "Which tools do you use – and which one do you know best?", "What does “teamwork” mean to you in this role?", "What’s your ‘best’ skill?",
    "How do you handle issue #42 when the team is blocked?"]) assert.equal(garbled(q, "en"), false, q);
  for (const q of ["¿Qué significa para ti «trabajo en equipo» en este rol?", "¿Cómo combinarías Excel — y SQL — en un reporte?", "¿Qué opinas de “Scrum” y de C#?"]) assert.equal(garbled(q, "es"), false, q);
  assert.equal(garbled("What would you do with your 目标 and plans here?", "en"), true);
  assert.equal(garbled("Why do you want the Дата role at this company?", "en"), true);
  assert.equal(garbled("Cuál es tu plan para la señalización?", "es"), true); // "?" without "¿" in Spanish
});
test("hard model call limit: 25 parallel requests, limit 5, exactly 5 sends", async () => {
  process.env.MODEL_CALL_LIMIT = "5";
  resetSends();
  let sent = 0;
  const quiet = [console.info, console.error];
  console.info = console.error = () => {};
  try {
    const res = await withBedrock(async () => { sent++; await new Promise((r) => setTimeout(r, 5)); return toolReply({ ok: 1 }); },
      () => Promise.allSettled(Array.from({ length: 25 }, () => converse("s", "u", {}, (x) => x, "en", Date.now() + 5000))));
    assert.equal(sent, 5);
    assert.equal(res.filter((r) => r.status === "fulfilled").length, 5);
  } finally {
    [console.info, console.error] = quiet as [typeof console.info, typeof console.error];
    delete process.env.MODEL_CALL_LIMIT;
    resetSends();
  }
});
