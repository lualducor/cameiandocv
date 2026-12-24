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
  "marks in a row": "<<1>>".repeat(N / 5),
  "open marks": "<<".repeat(N / 2),
  "close marks": ">>".repeat(N / 2),
  "open comments": "<!--".repeat(N / 4),
  "dots then a letter": `${".".repeat(N - 1)}a`,
  "open end words": "2019 - a la ".repeat(N / 12),
  "year then spaces": `2019${" ".repeat(N - 5)}x`,
  "id label then spaces": `cédula${" ".repeat(N - 16)}[TELÉFONO]`,
  "id labels": "c.c. [TELÉFONO] ".repeat(N / 16),
  "cut addresses": "a@b\n".repeat(N / 4),
  "cut names": "a.b\n".repeat(N / 4),
  "long names": `${"a.".repeat(20)}\n`.repeat(N / 41),
  "cut digits": "300 000\n".repeat(N / 8),
  "digit lines": "3\n".repeat(N / 2),
  "digits and blanks": "3 \n \n ".repeat(N / 6),
  "line ends": "\n".repeat(N),
  "wide letters": "a ".repeat(N / 2),
  "wide address": "a @ ".repeat(N / 4),
  "cut handles": `a\n@${"b.".repeat(3)}\n`.repeat(N / 9),
  "course words": "taller certificado workshop ".repeat(N / 27),
  "cut years": "2019 -\n".repeat(N / 7),
  "marks before numbers": "a · 5 a b c ".repeat(N / 12),
  "marks then words": `x · 5 ${"a ".repeat(N / 2 - 4)}`,
  "street numbers": ", 5 a b c".repeat(N / 9),
};

test("comments that never close stay fast at the size of the largest body", () => {
  const t = performance.now();
  prepare("<!--".repeat(50_000));
  const ms = performance.now() - t;
  assert.ok(ms < 250, `${ms.toFixed(0)} ms`);
});

for (const [name, text] of Object.entries(shapes)) {
  test(`redaction and code criteria stay fast on 30 000 characters: ${name}`, () => {
    const t = performance.now();
    codeCriteria(prepare(text));
    const ms = performance.now() - t;
    assert.ok(ms < 250, `${ms.toFixed(0)} ms`);
  });
}
