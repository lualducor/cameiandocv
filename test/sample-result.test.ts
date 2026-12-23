import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { SAMPLE_RESULT, SAMPLE_RESULT_EN } from "../app/lib/sample-result.ts";
import { codeCriteria } from "../lib/score/code-criteria.ts";
import { criterionText } from "../lib/score/rubric.ts";
import { prepare } from "../lib/score/text.ts";

const rubric = parse(readFileSync(new URL("../rubric/cv-score.yaml", import.meta.url), "utf8")) as {
  criteria: { id: string; name: string; weight: number; levels: { points: number }[] }[];
};
const SAMPLES = {
  es: { cv: SAMPLE_CV_TEXT, result: SAMPLE_RESULT, words: "palabras", sha: "fedbd74517c4143152d7f6d460bed785560ab4b89a60c9093dca9af108f0ea48" },
  en: { cv: SAMPLE_CV_TEXT_EN, result: SAMPLE_RESULT_EN, words: "words", sha: "092a7c02d3a10052ab44d2af8e88022ae60c8d5edbe32d44cd0536034f993200" },
} as const;

for (const lang of ["es", "en"] as const) {
  const { cv, result, words, sha } = SAMPLES[lang];
  const byId = new Map(result.criteria.map((c) => [c.id, c]));
  const code = codeCriteria(prepare(cv), lang, 2026); // same input the route gives the code criteria

  test(`stored sample result (${lang}): lang, seven criteria with the rubric's ids, names and maxima; total = sum`, () => {
    assert.equal(result.lang, lang);
    assert.deepEqual(
      result.criteria.map((c) => [c.id, c.name, c.max]),
      rubric.criteria.map((c) => [c.id, lang === "es" ? c.name : criterionText(c.id, "en").name, c.weight]),
    );
    assert.equal(result.total, result.criteria.reduce((n, c) => n + c.points, 0));
    assert.equal("error" in result, false);
    for (const c of result.criteria) {
      assert.ok(c.summary.length > 0, `${c.id} summary`);
      assert.ok(Array.isArray(c.fixes), `${c.id} fixes`);
    }
  });

  test(`stored sample result (${lang}): code criteria equal what the code computes for the sample CV today`, () => {
    for (const id of ["ats_format", "sections", "length"] as const) assert.equal(byId.get(id)?.points, code[id].points, id);
    assert.ok(byId.get("length")?.summary.includes(`${code.words} ${words}`));
    // specificity = code part (stock phrases) + one model level of the rubric
    const spec = rubric.criteria.find((c) => c.id === "specificity");
    const modelPart = (byId.get("specificity")?.points ?? NaN) - code.stock.points;
    assert.ok(spec?.levels.some((l) => l.points === modelPart), `specificity model part ${modelPart}`);
  });

  test(`stored sample result (${lang}): every wrong form quoted in the spelling fixes occurs in the sample CV`, () => {
    const wrong = (byId.get("spelling")?.fixes ?? []).flatMap((f) => (f.includes(" → ") ? [f.split(" → ")[0].replace(/^«|»$/g, "")] : []));
    assert.ok(wrong.length > 0);
    for (const w of wrong) assert.ok(cv.includes(w), `not in the sample CV: ${w}`);
  });

  // the model's parts of the stored result cannot be recomputed in a unit test, so pin the text they were produced from
  test(`stored sample result (${lang}): belongs to exactly this sample CV text`, () => {
    assert.equal(
      createHash("sha256").update(cv, "utf8").digest("hex"),
      sha,
      "The sample CV changed: regenerate app/lib/sample-result.ts from a live run, then update this hash.",
    );
  });
}
