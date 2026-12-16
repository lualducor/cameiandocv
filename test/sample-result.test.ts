import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { SAMPLE_CV_TEXT } from "../app/lib/sample-cv.ts";
import { SAMPLE_RESULT } from "../app/lib/sample-result.ts";
import { codeCriteria } from "../lib/score/code-criteria.ts";
import { prepare } from "../lib/score/text.ts";

const rubric = parse(readFileSync(new URL("../rubric/cv-score.yaml", import.meta.url), "utf8")) as {
  criteria: { id: string; name: string; weight: number; levels: { points: number }[] }[];
};
const byId = new Map(SAMPLE_RESULT.criteria.map((c) => [c.id, c]));
const code = codeCriteria(prepare(SAMPLE_CV_TEXT)); // same input the route gives the code criteria

test("stored sample result: seven criteria with the rubric's ids, names and maxima; total = sum", () => {
  assert.deepEqual(
    SAMPLE_RESULT.criteria.map((c) => [c.id, c.name, c.max]),
    rubric.criteria.map((c) => [c.id, c.name, c.weight]),
  );
  assert.equal(SAMPLE_RESULT.total, SAMPLE_RESULT.criteria.reduce((n, c) => n + c.points, 0));
  assert.equal("error" in SAMPLE_RESULT, false);
  for (const c of SAMPLE_RESULT.criteria) {
    assert.ok(c.summary.length > 0, `${c.id} summary`);
    assert.ok(Array.isArray(c.fixes), `${c.id} fixes`);
  }
});

test("stored sample result: code criteria equal what the code computes for the sample CV today", () => {
  for (const id of ["ats_format", "sections", "length"] as const) assert.equal(byId.get(id)?.points, code[id].points, id);
  assert.ok(byId.get("length")?.summary.includes(`${code.words} palabras`));
  // specificity = code part (stock phrases) + one model level of the rubric
  const spec = rubric.criteria.find((c) => c.id === "specificity");
  const modelPart = (byId.get("specificity")?.points ?? NaN) - code.stock.points;
  assert.ok(spec?.levels.some((l) => l.points === modelPart), `specificity model part ${modelPart}`);
});

test("stored sample result: every wrong form quoted in the spelling fixes occurs in the sample CV", () => {
  const wrong = (byId.get("spelling")?.fixes ?? []).flatMap((f) => (f.includes(" → ") ? [f.split(" → ")[0].replace(/^«|»$/g, "")] : []));
  assert.ok(wrong.length > 0);
  for (const w of wrong) assert.ok(SAMPLE_CV_TEXT.includes(w), `not in the sample CV: ${w}`);
});

// the model's parts of the stored result cannot be recomputed in a unit test, so pin the text they were produced from
test("stored sample result: belongs to exactly this sample CV text", () => {
  assert.equal(
    createHash("sha256").update(SAMPLE_CV_TEXT, "utf8").digest("hex"),
    "cad26fb8fc6e02fed77b2870bbc9eb89ef8ac8edc2b23761863c649de45929bd",
    "The sample CV changed: regenerate app/lib/sample-result.ts from a live run, then update this hash.",
  );
});
