import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
// One test per value chosen for this entry.
import assert from "node:assert/strict";
import test from "node:test";
import { hasExcludedData, hasOddCharacters, isReverseOrder, length, maxPages, sections, stockFindings, wordCount } from "../lib/score/code-criteria.ts";
import * as K from "../lib/score/constants.ts";
import { EVALUATE_SCHEMA, callModel } from "../lib/score/model.ts";
import { toolReply, withBedrock } from "./helpers.ts";
import { POST } from "../app/api/score/route.ts";
import { pickLevel } from "../lib/score/score.ts";
import { experienceYears, headingOf, hasOpenEnd, lines, termKey, yearsOf } from "../lib/score/text.ts";

test("STOP_WORDS content", () => {
  assert.deepEqual([...K.STOP_WORDS], ("el la los las un una unos unas de del al a en y e o u que con por para su sus lo " +
    "the an of and or in on to for with").split(" "));
  for (const w of ["no", "sin", "ni", "solo", "más", "menos", "hasta", "casi", "nunca"]) assert.ok(!K.STOP_WORDS.includes(w), w);
});

test("termKey: folds case and accents, strips plurals only above four characters", () => {
  assert.deepEqual(termKey("Experiencias de Habilidades, C++ y Python."), ["experiencia", "habilidad", "c++", "python"]);
  assert.deepEqual(termKey("Los sus"), []);
  assert.deepEqual(termKey("más casas"), ["mas", "casa"]);
});

test("heading-line rule: trailing colon, at most 6 words, alias match", () => {
  assert.equal(headingOf("Experiencia laboral:"), "experience");
  assert.equal(headingOf("ESTUDIOS"), "education");
  assert.equal(headingOf("Experiencia laboral en la empresa de mi familia desde hace años"), null);
  assert.equal(headingOf("Habilidades de comunicación"), null);
  assert.equal(headingOf("---"), null);
});

test("year range 1950..2099 and open ends", () => {
  assert.deepEqual(yearsOf("1949 1950 1999 2000 2099 2100"), [1950, 1999, 2000, 2099]);
  assert.deepEqual(yearsOf("2021-2023 y 20215"), [2021, 2023]);
  for (const w of ["actual", "actualidad", "Presente", "a la fecha", "HOY", "current", "present", "now"]) assert.ok(hasOpenEnd(`2020 - ${w}`), w);
  assert.ok(!hasOpenEnd("actualmente"));
  for (const t of ["2019 - currently", "2019 to date", "2019 a la fecha", "Jan 2019 – Present", "2019 hasta hoy", "2019 until today", "2019 al presente", "2019 — actualidad"]) assert.ok(hasOpenEnd(t), t);
  for (const t of ["I now lead a team", "Present results to the board", "Maintained current systems", "Diseñé el sistema que hoy usan cinco equipos", "Mejoré el modelo actual", "Currently working at X", "2016 - 2021 current systems", "2019 present results"]) assert.ok(!hasOpenEnd(t), t);
});

test("experienceYears: null without section or year; an open end counts as the current year, never the latest year written", () => {
  assert.equal(experienceYears(lines("Habilidades\n2020"), 2026), null);
  assert.equal(experienceYears(lines("Experiencia\nSin fechas"), 2026), null);
  for (const w of ["present", "actual", "actualidad", "current", "now", "a la fecha", "currently", "to date"]) {
    assert.equal(experienceYears(lines(`Experiencia\n2015 - ${w}\nFormación\n2019`), 2026), 11, w);
    assert.equal(experienceYears(lines(`Experiencia\n2015 - ${w}`), 2030), 15, `${w} follows the injected clock`);
  }
  assert.equal(experienceYears(lines("Experiencia\n2015 - 2020"), 2026), 5); // closed range: the clock is not used
  for (const w of ["I now lead a team.", "Present results to the board weekly.", "Maintained current systems.", "Diseñé el sistema que hoy usan cinco equipos.", "Mejoré el modelo actual de reportes."]) {
    assert.equal(experienceYears(lines(`Experience\n2016 - 2021\n${w}`), 2026), 5, w);
  }
  assert.equal(experienceYears(lines("Experience\n2019 - currently"), 2026), 7);
  assert.equal(experienceYears(lines("Experience\n2019 to date"), 2026), 7);
});

test("odd-character ranges", () => {
  assert.ok(hasOddCharacters("a � b"));
  assert.ok(hasOddCharacters("a  b"));
  assert.ok(hasOddCharacters("★ Perfil"));
  assert.ok(hasOddCharacters("Java ✓ SQL"));
  assert.ok(hasOddCharacters("x \u{1F4E7} y"));
  assert.ok(hasOddCharacters("■ item"));
  assert.ok(!hasOddCharacters("Python★ y SQL"));
  assert.ok(!hasOddCharacters("• uno\n- dos\n* tres\n· cuatro"));
});

test("not_reverse_order rule", () => {
  const order = (t: string) => isReverseOrder(lines(`Experiencia\n${t}`), 2026);
  assert.ok(order("Cargo A 2020 - actual\nCargo B 2015 - 2020\nCargo C 2012"));
  assert.ok(!order("Cargo A 2012\nCargo B 2015 - 2020"));
  assert.ok(order("Cargo A 2015 - 2020"));
  assert.ok(order("Cargo A 2020\nsin año\nCargo B 2020"));
  assert.ok(!order("Cargo A 2010 - 2012\nCargo B 2012 - actual\nFormación\n2022"));
});

test("excluded_data patterns are found, and deduct once however many lines match", () => {
  assert.ok(hasExcludedData(["Estado civil: soltero"]));
  assert.ok(hasExcludedData(["Calle 45 # 12-30"]));
  assert.ok(hasExcludedData(["Edad: 30", "Nacido el 5 de mayo", "Fecha de nacimiento: x"]));
  assert.ok(!hasExcludedData(["Calle principal de la empresa"]));
  const r = sections(lines("Perfil\nEstado civil: soltero\nEdad: 30\nCalle 45 # 12-30"));
  assert.equal(r.deductions.filter((k) => k === "excluded_data").length, 1);
});

test("length tiers are inclusive and word count is whitespace tokens", () => {
  assert.equal(maxPages(3), 1);
  assert.equal(maxPages(4), 2);
  assert.equal(maxPages(10), 2);
  assert.equal(maxPages(11), 3);
  assert.equal(maxPages(null), 1);
  assert.equal(wordCount("a  b\n\tc d-e"), 4);
  const words = (n: number) => Array(n).fill("x").join(" ");
  assert.deepEqual(length(words(149), 5).deductions, ["too_short"]);
  assert.deepEqual(length(words(150), 5).deductions, []);
  assert.deepEqual(length(words(450), 5).deductions, []);
  assert.deepEqual(length(words(451), 3).deductions, ["one_page_over"]);
  assert.deepEqual(length(words(901), 3).deductions, ["two_pages_over"]);
  assert.deepEqual(length(words(901), 10).deductions, ["one_page_over"]);
  assert.deepEqual(length(words(1801), 3).deductions, ["two_pages_over"]);
});

test("stock phrases: one finding per (rule, line), each deducts 2 down to 0", () => {
  const f = stockFindings(["Soy una persona proactiva. Sí: soy una persona proactiva", "", "Apasionado por los datos", "Sinergia y amplia experiencia"]);
  assert.deepEqual(f.map((x) => `${x.id}@${x.line}`), ["es-001@0", "es-021@2", "es-022@3", "es-028@3"]);
  assert.equal(stockFindings(["trabajo bien   bajo PRESIÓN"]).length, 1);
  assert.equal(stockFindings(["trabajo muy bien bajo presión"]).length, 0);
});

test("constants: max_tokens, timeout, limit, runs", () => {
  assert.equal(K.MAX_TOKENS, 3000);
  assert.equal(K.TIMEOUT_MS, 20000);
  assert.equal(K.MAX_CHARS, 30000);
  assert.equal(K.MODEL_RUNS, 3);
  assert.equal(K.MAX_FINDINGS_PER_CRITERION, 12);
  assert.equal(K.WORDS_PER_PAGE, 450);
  assert.deepEqual(EVALUATE_SCHEMA.required, ["criteria", "spelling"]);
});

test("the request carries maxTokens and an abort signal for the timeout", async () => {
  let seen: { input: ConverseCommandInput; signal?: AbortSignal } | undefined;
  await withBedrock(async (input, o) => { seen = { input, signal: o?.abortSignal }; return toolReply({}); }, () => assert.rejects(callModel("texto")));
  assert.equal(seen?.input.inferenceConfig?.maxTokens, 3000);
  assert.ok(seen?.signal instanceof AbortSignal);
});

test("30 000 character limit: 30 000 passes the check, 30 001 gets 413", async () => {
  let n = 0; // distinct visitor key per request: the default limit is 3 per hour
  const req = (t: string) => new Request("http://x/api/score", { method: "POST", body: t, headers: { "x-forwarded-for": `chosen-${n++}` } });
  assert.equal((await POST(req("a".repeat(30001)))).status, 413);
  const down = async () => { throw Object.assign(new Error("down"), { name: "CredentialsProviderError" }); }; // never reach the network
  assert.equal((await withBedrock(down, () => POST(req("de la el en y los las del que con por ".repeat(1000).slice(0, 30000))))).status, 502);
});

test("middle-level tie rule", () => {
  assert.equal(pickLevel("keywords", ["alto", "alto", "bajo"]), "alto");
  assert.equal(pickLevel("keywords", ["alto", "medio", "bajo"]), "medio");
  assert.equal(pickLevel("keywords", ["nulo", "alto", "bajo"]), "bajo");
  assert.equal(pickLevel("specificity", ["generico", "concreto", "mixto"]), "mixto");
});

test("stock phrases match both genders: a final o/a/os/as is the same word", () => {
  assert.equal(stockFindings(["Soy una persona proactivo"]).length, 1); // list holds the feminine "proactiva"
  assert.equal(stockFindings(["Me considero apasionada por los datos"]).length, 1);
  assert.equal(stockFindings(["Soy una persona orientada a resultados"]).length, 1);
  assert.equal(stockFindings(["Perfiles orientados a resultados"]).length, 1);
  assert.equal(stockFindings(["Soy una buena comunicadora"]).length, 1); // buena -> buen, comunicadora -> comunicador
  assert.equal(stockFindings(["trabajo bien bajo calma"]).length, 0);
});

test("stock phrases need the whole phrase: a lone word of es-026 is not enough", () => {
  assert.equal(stockFindings(["Objetivo profesional"]).length, 0);
  assert.equal(stockFindings(["Mi objetivo es crecer"]).length, 0);
  assert.equal(stockFindings(["con el objetivo de mejorar"]).length, 1);
});
