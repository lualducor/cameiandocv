import assert from "node:assert/strict";
import test from "node:test";
import { codeCriteria } from "../lib/score/code-criteria.ts";
import { prepare } from "../lib/score/text.ts";

const N = 30_000;
const shapes: Record<string, string> = {
  letters: "a".repeat(N),
  "letter dot": "a.".repeat(N / 2),
  "at then letters": `a@${"b".repeat(N - 2)}`,
  "at repeated": "a@".repeat(N / 2),
  digits: "3".repeat(N),
  "digit space": "3 ".repeat(N / 2),
  "plus 57": "+57 ".repeat(N / 4),
  "labels": "tel ".repeat(N / 4),
  dashes: "-".repeat(N),
  "open tags": "<a".repeat(N / 2),
};

for (const [name, text] of Object.entries(shapes)) {
  test(`redaction and code criteria stay fast on 30 000 characters: ${name}`, () => {
    const t = performance.now();
    codeCriteria(prepare(text));
    const ms = performance.now() - t;
    assert.ok(ms < 250, `${ms.toFixed(0)} ms`);
  });
}
