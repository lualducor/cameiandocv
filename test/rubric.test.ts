import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { RUBRIC } from "../lib/score/rubric.ts";

test("published YAML deep-equals the TS rubric", () => {
  const yaml = parse(readFileSync(new URL("../rubric/cv-score.yaml", import.meta.url), "utf8"));
  assert.deepStrictEqual(yaml, RUBRIC);
});

test("weights sum to 100 and each criterion max equals its weight", () => {
  assert.equal(RUBRIC.criteria.reduce((n, c) => n + c.weight, 0), 100);
  for (const c of RUBRIC.criteria) {
    const top = Math.max(0, ...c.levels.map((l) => l.points));
    assert.equal(c.code_points + top, c.weight, c.id);
  }
});
