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
  "uk phone shape": "07700 ".repeat(N / 6),
  "paren groups": "(1) ".repeat(N / 4),
  "label then digits": "Mobile: 1 ".repeat(N / 10),
  "label then long run": `Phone ${"1 ".repeat(N / 2)}`,
  "digits and dots": "1.".repeat(N / 2),
  "digit hyphen": "1-".repeat(N / 2),
  "digit paren": "(1".repeat(N / 2),
  "new labels": "call m: t: ph ".repeat(N / 14),
  "label call then digits": "call 1 ".repeat(N / 7),
  "money dots": "1.200.".repeat(N / 6),
  "year ranges": "2019 - ".repeat(N / 7),
  "year then open end": "2019 a ".repeat(N / 7),
  dashes: "-".repeat(N),
  "open tags": "<a".repeat(N / 2),
  "nested marks": "<<".repeat(N / 4) + ">>".repeat(N / 4),
  "nested marks with text": "<<1".repeat(N / 6) + "2>>".repeat(N / 6),
  "open marks": "<<".repeat(N / 2),
  "closing marks": ">>".repeat(N / 2),
  "marks in a row": "<<1>>".repeat(N / 5),
};

for (const [name, text] of Object.entries(shapes)) {
  test(`redaction and code criteria stay fast on 30 000 characters: ${name}`, () => {
    const t = performance.now();
    codeCriteria(prepare(text));
    const ms = performance.now() - t;
    assert.ok(ms < 250, `${ms.toFixed(0)} ms`);
  });
}
