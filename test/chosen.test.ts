import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
// One test per value chosen for this entry.
import assert from "node:assert/strict";
import test from "node:test";
import { atsFormat, hasExcludedData, hasOddCharacters, isReverseOrder, length, maxPages, sections, stockFindings, wordCount } from "../lib/score/code-criteria.ts";
import * as K from "../lib/score/constants.ts";
import { EVALUATE_SCHEMA, callModel } from "../lib/score/model.ts";
import { toolReply, withBedrock } from "./helpers.ts";
import { POST } from "../app/api/score/route.ts";
import { pickLevel } from "../lib/score/score.ts";
import { experienceYears, headingOf, hasOpenEnd, lines, prepare, termKey, yearsOf } from "../lib/score/text.ts";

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
  for (const t of ["2012 a la actualidad", "2012 hasta la actualidad", "2012 - la actualidad", "2012 - hasta la fecha", "Ene 2012 hasta la fecha", "2012 - Actualmente", "2012 hasta el presente", "Desde 2012", "Analista, Empresa X, desde enero de 2012", "Analista (desde 2012)", "Analyst | Since 2012"]) assert.ok(hasOpenEnd(t), t);
  for (const t of ["Desde 2012 hasta 2015", "desde 2012 a 2015", "Aumenté las ventas un 20% desde 2019", "Desde 2019 lideré el área", "2019 la actualidad del sector", "2019 a la fechadora"]) assert.ok(!hasOpenEnd(t), t);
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

test("experienceYears: 'a la actualidad' is an open end; a number after the current year is not a date", () => {
  for (const d of ["2012 a la actualidad", "2012 hasta la fecha", "2012 - Actualmente", "Desde 2012"]) assert.equal(experienceYears(lines(`Experiencia\nAnalista\n${d}`), 2026), 14, d);
  assert.equal(experienceYears(lines("Experiencia\nCajera, 2022 - 2024\nAtendí 2050 clientes"), 2026), 2);
  assert.equal(experienceYears(lines("Experiencia\nCajera, 2012\nVendedora, 2018"), 2026), 6); // single years still count
});

test("experienceYears: a sub-heading inside a job does not hide the older jobs", () => {
  const years = (t: string) => experienceYears(lines(`Experiencia\nJefa\n2023 - Actualidad\n${t}`), 2026);
  for (const h of ["Proyectos:", "Certificaciones", "Cursos:", "Premios:", "Logros:", "Reconocimientos", "Publicaciones", "Referencias laborales", "Habilidades:", "Competencias:", "Resumen:", "Idiomas:",
    "Projects:", "Certifications", "Achievements:", "Awards", "Technical Skills:", "Summary:", "Languages", "References:"]) {
    assert.equal(years(`${h}\nPortal de pagos\nAnalista\n2014 - 2022`), 12, h);
  }
  assert.equal(years("Proyectos:\nPortal de pagos\nCajera, 2014"), 12); // a job with a single year
  assert.equal(years("Habilidades\nOffice 2010, Windows 2000\nCertificaciones\nSENA, 2015"), 3); // the years of a skill are not jobs
  for (const h of ["Certifications", "Courses", "Achievements", "Additional Information", "Cursos y certificaciones", "Logros"]) { // a certificate or a course is not a job, a range after it is
    assert.equal(years(`${h}\nTEFL Certificate, 2005`), 3, h);
    assert.equal(years(`${h}\nDiplomado en ventas, 2001 - 2003\nCurso de caja\n1999`), 3, h);
    assert.equal(years(`${h}\nTEFL Certificate, 2005\nCajera, 2010 - 2014`), 16, h);
  }
  assert.equal(years("Proyectos\nPortal\nFormación\nUniversidad, 2008 - 2012"), 3);
  assert.ok(isReverseOrder(lines("Experiencia\nJefa, 2018 - 2022\nCertificaciones\nAWS, 2023 - 2026"), 2026));
});

test("experienceYears: a workplace or a job title with a course word is a job, a course is not", () => {
  const years = (t: string) => experienceYears(lines(`Experiencia\nCajera, 2019 - 2022\n${t}`), 2026);
  for (const t of ["Logros:\nMecánico\nTaller Automotriz Ficticio\n2008 - 2020", "Proyectos:\nMecánico\nTaller Automotriz Ficticio\n2008 - 2020", "Achievements:\nCertified Nursing Assistant, Sample Clinic, 2008 - 2020",
    "Achievements:\nWorkshop Supervisor, 2008 - 2020", "Logros:\nDocente\nSeminario Mayor Ficticio\n2008 - 2020", "Logros:\nElectricista certificado, 2008"]) assert.equal(years(t), 14, t);
  for (const t of ["Diplomado, 2001 - 2003", "Certificado de alturas\n2005 - 2006", "Taller de ventas, 2005", "Seminario de ventas, 2005", "Workshop on sales, 2005"]) assert.equal(years(`Logros:\n${t}`), 3, t);
});

test("odd-character ranges", () => {
  assert.ok(hasOddCharacters("a � b"));
  assert.ok(hasOddCharacters("a  b"));
  assert.ok(hasOddCharacters("★ Perfil"));
  assert.ok(hasOddCharacters("Java ✓ SQL"));
  assert.ok(hasOddCharacters("x \u{1F4E7} y"));
  assert.ok(hasOddCharacters("■ item"));
  assert.ok(!hasOddCharacters("Python★ y SQL"));
  for (const bullet of "●○▪◦") assert.ok(!hasOddCharacters(`${bullet} item`), bullet); // the bullets of Google Docs and Word
  assert.ok(!hasOddCharacters("• uno\n- dos\n* tres\n· cuatro"));
});

test("not_reverse_order rule", () => {
  const order = (t: string) => isReverseOrder(lines(`Experiencia\n${t}`), 2026);
  assert.ok(order("Cargo A 2020 - actual\nCargo B 2015 - 2020\nCargo C 2012"));
  assert.ok(!order("Cargo A 2010 - 2012\nCargo B 2015 - 2020"));
  assert.ok(order("Cargo A 2015 - 2020"));
  assert.ok(order("Cargo A 2020\nsin año\nCargo B 2020"));
  assert.ok(!order("Cargo A 2010 - 2012\nCargo B 2012 - actual\nFormación\n2022"));
  for (const d of ["enero 2010 a marzo 2012|abril 2012 a mayo 2015", "01/2010 - 03/2012|04/2012 - 05/2015", "Jan 2010 to Mar 2012|Apr 2012 – Present", "2010/2012|2012/2015", "enero de 2010 hasta diciembre de 2012|2013 a la actualidad"]) {
    const [older, newer] = d.split("|");
    assert.ok(!order(`Cargo A\n${older}\nCargo B\n${newer}`), d);
    assert.ok(order(`Cargo B\n${newer}\nCargo A\n${older}`), d);
  }
});

test("not_reverse_order: only the dates of a job count, not every year in the experience", () => {
  const order = (t: string) => isReverseOrder(lines(`Experiencia\nCargo A, 2020 - 2023\n${t}`), 2026);
  assert.ok(order("Cargo B, 2015 - 2020\n- Auditorías ISO 9001:2025"));
  assert.ok(order("- Abrí una tienda en 2018\n- Abrí otra en 2019\n- Premio en 2024"));
  assert.ok(order("Atendí 2050 clientes"));
  assert.ok(order("Cargo B, 2015 - 2018, norma ISO 14001:2025"));
  assert.ok(isReverseOrder(lines("Experiencia\nCargo A\nInicio: enero de 2020\nFin: marzo de 2023"), 2026));
  for (const h of ["Certificaciones", "Cursos", "Proyectos", "Referencias laborales", "Voluntariado", "Projects", "Volunteer Experience", "Awards"]) {
    assert.ok(order(`Cargo B, 2015 - 2020\n${h}\nAWS Practitioner, 2024 - 2026`), h);
  }
});

test("no_phone: the number of an identity card is masked but is not a phone", () => {
  const phone = (t: string) => !atsFormat(prepare(`ana@example.com\n${t}`)).deductions.includes("no_phone");
  for (const t of ["C.C. 1020345678", "CC: 1020345678", "Cédula 1020345678", "Cédula de ciudadanía No. 1020345678", "cedula de ciudadania\n1020345678", "Cédula de extranjería: 1020345678", "Documento de identidad: 1020345678", "Identificación No. 1020345678"]) {
    assert.ok(prepare(t).includes(K.TAG_PHONE), t); // still masked
    assert.ok(!phone(t), t);
    assert.ok(phone(`${t}\nCel: 300 000 0001`), t);
    assert.ok(phone(`300 000 0001\n${t}`), t);
  }
  assert.ok(phone("1020345678"));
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
