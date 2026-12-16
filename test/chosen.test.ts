// One test per value chosen for this entry.
import assert from "node:assert/strict";
import test from "node:test";
import { hasExcludedData, hasOddCharacters, isReverseOrder, length, maxPages, sections, stockFindings, wordCount } from "../lib/score/code-criteria.ts";
import * as K from "../lib/score/constants.ts";
import { EVALUATE_SCHEMA, callModel } from "../lib/score/model.ts";
import { POST } from "../app/api/score/route.ts";
import { pickLevel } from "../lib/score/score.ts";
import { experienceYears, headingOf, hasOpenEnd, latestYear, lines, termKey, yearsOf } from "../lib/score/text.ts";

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
  for (const w of ["actual", "Presente", "a la fecha", "HOY", "current", "present"]) assert.ok(hasOpenEnd(`2020 - ${w}`), w);
  assert.ok(!hasOpenEnd("actualmente"));
  assert.equal(latestYear(["2010", "x 2019", "2015 - presente"]), 2019);
});

test("experienceYears: null without section or year; open end counts as the latest year written", () => {
  assert.equal(experienceYears(lines("Habilidades\n2020")), null);
  assert.equal(experienceYears(lines("Experiencia\nSin fechas")), null);
  assert.equal(experienceYears(lines("Experiencia\n2015 - actual\nFormación\n2030")), 15);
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
  const order = (t: string) => isReverseOrder(lines(`Experiencia\n${t}`));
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

test("the request carries max_tokens and an abort signal for the timeout", async () => {
  const real = globalThis.fetch;
  const key = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test-key";
  let init: RequestInit | undefined;
  globalThis.fetch = (async (_u: unknown, i?: RequestInit) => {
    init = i;
    return new Response("{}", { status: 500 });
  }) as typeof fetch;
  try {
    await assert.rejects(callModel("texto"));
    assert.equal(JSON.parse(String(init?.body)).max_tokens, 3000);
    assert.ok(init?.signal instanceof AbortSignal);
  } finally {
    globalThis.fetch = real;
    if (key === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = key;
  }
});

test("30 000 character limit: 30 000 passes the check, 30 001 gets 413", async () => {
  let n = 0; // distinct visitor key per request: the default limit is 1 per hour
  const req = (t: string) => new Request("http://x/api/score", { method: "POST", body: t, headers: { "x-forwarded-for": `chosen-${n++}` } });
  const key = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY; // never reach the network
  try {
    assert.equal((await POST(req("a".repeat(30001)))).status, 413);
    assert.equal((await POST(req("a".repeat(30000)))).status, 503);
  } finally {
    if (key !== undefined) process.env.OPENROUTER_API_KEY = key;
  }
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
