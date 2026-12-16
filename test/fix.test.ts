import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLE_RESULT } from "../app/lib/sample-result.ts";
import { parseFix, wordDiff } from "../app/lib/fix.ts";

test("diff: one wrong word becomes a struck word and a fixed word between shared words", () => {
  assert.deepEqual(parseFix("«Practicante de analisis de datos» → «Practicante de análisis de datos»"), {
    kind: "diff",
    parts: [{ t: "Practicante de", k: "same" }, { t: "analisis", k: "del" }, { t: "análisis", k: "ins" }, { t: "de datos", k: "same" }],
  });
});

test("diff: equal before and after is hidden", () => {
  assert.equal(parseFix("«- Responsable de limpiar bases de datos» → «- Responsable de limpiar bases de datos»"), null);
});

test("diff: an insertion has no struck run, a deletion has no fixed run", () => {
  assert.deepEqual(wordDiff("a c", "a b c").map((p) => p.k), ["same", "ins", "same"]);
  assert.deepEqual(wordDiff("a b c", "a c").map((p) => p.k), ["same", "del", "same"]);
});

test("quote: note and sentence are split at the first «", () => {
  assert.deepEqual(parseFix("Di dónde, con qué o cuánto en: «Participé en reuniones de seguimiento con el equipo.»."), {
    kind: "quote", note: "Di dónde, con qué o cuánto", sentence: "Participé en reuniones de seguimiento con el equipo.",
  });
});

test("quote: the connector before the quote is dropped from the note", () => {
  const n = (f: string) => (parseFix(f) as { note: string }).note;
  assert.equal(n("Agrega el resultado, con una cifra o alcance, a: «x»."), "Agrega el resultado, con una cifra o alcance");
  assert.equal(n("Corrige el error en: «x»."), "Corrige el error");
});

test("plain: a line with no «» pair stays as it is, and a quote-only sentence in the middle of a line is plain", () => {
  assert.deepEqual(parseFix("Agrega un correo electrónico en la parte de arriba."), { kind: "plain", text: "Agrega un correo electrónico en la parte de arriba." });
  assert.equal(parseFix("Cambia la frase «orientado a resultados» por algo concreto que hiciste.")?.kind, "plain");
});

test("stored sample result: 17 fixes, none hidden (a fix whose before and after are equal would be) and none lost", () => {
  const all = SAMPLE_RESULT.criteria.flatMap((c) => c.fixes);
  assert.equal(all.length - all.filter((f) => parseFix(f) === null).length, 17);
  assert.equal(all.filter((f) => parseFix(f) === null).length, 0);
});
