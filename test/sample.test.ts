import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLE_CV_TEXT } from "../app/lib/sample-cv.ts";
import { stockFindings } from "../lib/score/code-criteria.ts";
import { scoreCv } from "../lib/score/score.ts";
import { lines, prepare } from "../lib/score/text.ts";
import { answer } from "./helpers.ts";

test("sample CV scores with a stubbed model: shape and total = sum", async () => {
  const r = await scoreCv(SAMPLE_CV_TEXT, { callModel: async () => answer({ keywords: "medio", achievements: "pocas" }) });
  assert.equal(r.criteria.length, 7);
  assert.equal(r.total, r.criteria.reduce((n, c) => n + c.points, 0));
  assert.ok(r.total >= 0 && r.total <= 100);
});

test("no console output holds any line of the CV", async () => {
  const seen: string[] = [];
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const real = names.map((n) => console[n]);
  names.forEach((n) => { console[n] = (...a: unknown[]) => { seen.push(a.map(String).join(" ")); }; });
  try {
    await scoreCv(SAMPLE_CV_TEXT, { callModel: async () => answer() });
  } finally {
    names.forEach((n, i) => { console[n] = real[i]; });
  }
  const cvLines = SAMPLE_CV_TEXT.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const out of seen) for (const l of cvLines) assert.ok(!out.includes(l), "a log line holds CV text");
});

test("sample CV: exactly one code-found stock phrase, the feminine form of 'orientado a resultados'", () => {
  const f = stockFindings(lines(prepare(SAMPLE_CV_TEXT)));
  assert.deepEqual(f.map((x) => x.id), ["es-020"]);
});

test("English sample CV: scores in English, one code-found stock phrase (results-driven), detected as en", async () => {
  const { SAMPLE_CV_TEXT_EN } = await import("../app/lib/sample-cv.ts");
  const { detectLang } = await import("../lib/score/lang.ts");
  assert.equal(detectLang(prepare(SAMPLE_CV_TEXT_EN)), "en");
  assert.deepEqual(stockFindings(lines(prepare(SAMPLE_CV_TEXT_EN)), "en").map((x) => x.id), ["en-005"]);
  const r = await scoreCv(SAMPLE_CV_TEXT_EN, { callModel: async () => answer() });
  assert.equal(r.lang, "en");
  assert.equal(r.criteria.length, 7);
});
