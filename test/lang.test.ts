import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { POST } from "../app/api/score/route.ts";
import { codeCriteria, hasExcludedData, stockFindings } from "../lib/score/code-criteria.ts";
import { CV_LANGS, detectLang } from "../lib/score/lang.ts";
import { buildMessages, knownErrors, validateEvaluate, verifiedErrors } from "../lib/score/model.ts";
import { criterionText, RUBRIC } from "../lib/score/rubric.ts";
import { scoreCv } from "../lib/score/score.ts";
import { headingOf, lines, prepare } from "../lib/score/text.ts";
import { answer, withBedrock } from "./helpers.ts";

const read = (f: string) => readFileSync(new URL(`../fixtures/${f}.txt`, import.meta.url), "utf8");

const PT = `Sou analista de dados com cinco anos de experiência em vendas e atendimento ao cliente. Trabalhei na área comercial, onde fui responsável pela gestão dos relatórios mensais, pela atualização das bases e pela comunicação com os clientes. Tenho formação em administração e conhecimentos de Excel, SQL e Power BI. Também participei da organização de eventos e da formação de novos colaboradores, com muito empenho e dedicação para a equipe.`;
const MIXED = `${read("cv-5").split("\n").slice(0, 12).join("\n")}\n${read("en-5").split("\n").slice(0, 12).join("\n")}`;
const SHORT_EN = "Software engineer. Python and SQL.";
const FR = "Je suis analyste de données avec cinq ans d'expérience dans le commerce de détail. J'ai construit des tableaux de bord pour les équipes de vente et j'ai formé des collègues à la qualité des données. Je cherche un poste dans une entreprise qui valorise le travail en équipe et la rigueur, avec des responsabilités claires.";

// table: input -> expected language (null = the route refuses it with the language card)
const TABLE: [string, string, "es" | "en" | null][] = [
  ["Spanish fixture cv-1 (weakest, 65 words)", read("cv-1"), "es"],
  ["Spanish fixture cv-5 (strongest)", read("cv-5"), "es"],
  ["English fixture en-1 (weakest, 69 words)", read("en-1"), "en"],
  ["English fixture en-5 (strongest)", read("en-5"), "en"],
  ["English fixture en-2 (1,212 words)", read("en-2"), "en"],
  ["Spanish CV with English tool names", `${read("cv-5")}\nPython, SQL, Power BI, Tableau, Kubernetes, GitHub, Docker, Terraform, Airflow.`, "es"],
  ["half Spanish, half English", MIXED, null],
  ["Portuguese", PT, null],
  ["French", FR, null],
  ["very short English", SHORT_EN, null],
  ["very short Spanish", "Ingeniero de software. Python y SQL.", null],
  ["only a name and a number", "Person Example 3000", null],
];
for (const [name, text, want] of TABLE) test(`language detection: ${name} -> ${want}`, () => assert.equal(detectLang(prepare(text)), want));

test("language detection: no model call, and only es or en are ever answered", () => {
  assert.deepEqual([...CV_LANGS], ["es", "en"]);
  for (const [, text] of TABLE) assert.ok([null, "es", "en"].includes(detectLang(prepare(text))));
});

const post = (body: string, n: number) => POST(new Request("http://x/api/score", { method: "POST", body, headers: { "x-forwarded-for": `lang-${n}` } }));

test("route: a text in no supported language gets 422 with a clear error, and no model call", async () => {
  let calls = 0;
  await withBedrock(async () => { calls++; throw new Error("down"); }, async () => {
    for (const [i, text] of [PT, FR, MIXED].entries()) {
      const r = await post(text, i);
      assert.equal(r.status, 422);
      const body = await r.json();
      assert.equal(body.code, "unsupported_language");
      assert.match(body.error, /Spanish or English/);
    }
  });
  assert.equal(calls, 0);
});

test("route: an English CV is scored in English and the result carries lang en; a Spanish one lang es", async () => {
  const good = JSON.stringify({
    criteria: [
      { criterion: "keywords", level: "alto", summary: "Uses data terms.", quotes: [] },
      { criterion: "achievements", level: "la_mayoria", summary: "Most lines carry numbers.", quotes: [] },
      { criterion: "specificity", level: "concreto", summary: "Concrete lines.", quotes: [] },
    ],
    spelling: { summary: "No errors.", errors: [] },
  });
  const seen: string[] = [];
  const reply = { $metadata: { httpStatusCode: 200 }, stopReason: "tool_use", usage: { inputTokens: 1, outputTokens: 1 }, output: { message: { role: "assistant", content: [{ toolUse: { name: "evaluate_cv", input: JSON.parse(good) } }] } } };
  const en = await withBedrock(async (input) => { seen.push(String(input.system?.[0]?.text)); return reply; }, () => post(read("en-5"), 100));
  const body = await en.json();
  assert.equal(en.status, 200);
  assert.equal(body.lang, "en");
  assert.equal(body.total, 100);
  assert.ok(seen.every((s) => s.includes("You are a CV evaluator")));
  const es = await withBedrock(async () => reply, () => post(read("cv-5"), 101));
  assert.equal((await es.json()).lang, "es");
});

test("English prompt: English instructions, English level descriptions, same level keys as the Spanish one", () => {
  const [sys] = buildMessages(prepare(read("en-5")), "n", "en");
  assert.match(sys.content, /You are a CV evaluator/);
  assert.match(sys.content, /at most 60 characters/);
  assert.doesNotMatch(sys.content, /Eres un evaluador/);
  const [syse] = buildMessages(prepare(read("cv-5")), "n");
  assert.match(syse.content, /Eres un evaluador/);
  for (const c of RUBRIC.criteria) {
    const t = criterionText(c.id, "en");
    assert.deepEqual(t.levels.map((l) => [l.key, l.points]), c.levels.map((l) => [l.key, l.points]), c.id);
    assert.ok(t.levels.every((l) => l.description && !/[áéíóúñ]/i.test(l.description)), c.id);
    assert.ok(t.name && t.description);
  }
});

test("English CV: criteria, fixes and summaries are written in English; Spanish accent rules are not applied", async () => {
  const text = read("en-2");
  const a = answer({ keywords: "medio", achievements: "pocas", spelling: "pocos", specificity: "mixto" });
  a.keywords.quotes = ["Was responsible for the managment of customer service in the sales area, using a spreadsheet together with accounting."];
  const r = await scoreCv(text, { callModel: async () => a });
  assert.equal(r.lang, "en");
  const all = r.criteria.flatMap((c) => [c.name, c.summary, ...c.fixes]).join("\n");
  assert.doesNotMatch(all, /Agrega|Quita|Tiene|hoja de vida|Encontramos/);
  assert.match(all, /Remove personal data|Add an|Cut the CV to 1 page|Put this term inside a sentence/);
  assert.deepEqual(r.criteria.map((c) => c.name), ["Keywords", "Format readable by selection systems", "Achievements", "Own wording", "Sections", "Spelling and grammar", "Length"]);
  const spelling = r.criteria.find((c) => c.id === "spelling")!;
  assert.ok(spelling.fixes.some((f) => f === "«managment» → «management»"), "a word from the fixed English list is counted by code");
});

test("English spelling: the fixed misspelling list counts by code, once each; the accent list and the sé/qué filter do not apply", () => {
  assert.deepEqual(knownErrors("We recieved it. Recieved again. Definately seperate.", "en").map((e) => e.quote), ["recieved", "Definately", "seperate"]);
  assert.equal(knownErrors("Recibí la mercancia", "en").length, 0);
  assert.equal(knownErrors("Recibí la mercancia").length, 1);
  assert.equal(knownErrors("the management of the environment, separate and received", "en").length, 0);
  const text = "I know what I do and que se is here.";
  const list = [{ quote: "que", correction: "qué" }];
  assert.equal(verifiedErrors(list, text, "es").length, 0); // Spanish filter: valid with and without accent
  assert.equal(verifiedErrors(list, text, "en").length, 1); // English: no such rule
});

test("English summary fallback uses the English level description; digits not in the CV still replace the summary", () => {
  const raw = {
    criteria: [
      { criterion: "keywords", level: "alto", summary: "It cites 99 tools.", quotes: [] },
      { criterion: "achievements", level: "la_mayoria", summary: "Fine.", quotes: [] },
      { criterion: "specificity", level: "concreto", summary: "Fine.", quotes: [] },
    ],
    spelling: { summary: "No errors.", errors: [] },
  };
  const out = validateEvaluate(raw, "A CV with no such number at all", "en");
  assert.equal(out.keywords.summary, "Names almost all the expected terms, inside sentences that back them up.");
});

test("English sections: English headings count, and English personal data is flagged", () => {
  assert.equal(headingOf("Work Experience"), "experience");
  assert.equal(headingOf("Professional Summary"), "summary");
  assert.equal(headingOf("Education"), "education");
  assert.equal(headingOf("Technical Skills:"), "skills");
  assert.equal(headingOf("Experiencia laboral"), "experience");
  for (const l of ["Marital status: single", "Age: 34", "Date of birth: 3 May 1990", "DOB: 03/05/1990", "Born in Leeds", "Lives at 221 Baker Street", "Flat: Apt 4B", "32 years old", "221B Baker Street, London", "14 Elm Street Apt 3", "Emily Carter | 14 Elm Street | Boston", "Address: 14 High Street", "[CORREO] · 12 Baker Street, London · [TELÉFONO]", "[CORREO] • 12 Baker Street, London", "Jane Doe - 12 Baker Street", "14 Elm Road, Suite 200"]) {
    assert.ok(hasExcludedData([l], "en"), l);
  }
  for (const l of ["Managed 12 engineers", "Site Manager - 12 mile coastal road, Example Ltd", "Engineer – 3 lane ring road", "Resurfaced roads - 14 km coastal road", "Single-page application", "Built a single source of truth", "Led a team of 40 across three regions", "Managed 5 high street stores", "Opened 3 branches on Oak Street", "Adobe Creative Suite 6", "Analyst - 5 projects on road safety", "Runner · 5 high street stores", "• 12 projects on road safety", "Shops - 3 branches on Oak Street, London", "- Ran 12 street campaigns", "AutoCAD, 3D modelling of road networks", "3D design for road works", "Skills: 3D rendering, 2D plans of street lighting"]) assert.ok(!hasExcludedData([l], "en"), l);
  assert.ok(!hasExcludedData(["Estado civil: soltero"], "en"));
  assert.ok(hasExcludedData(["Estado civil: soltero"], "es"));
});

test("English stock phrases: whole phrase only, once per line", () => {
  const f = stockFindings(["I am a team player and a Hard Worker.", "Results-driven, self-motivated go-getter", "Works well under pressure. Proven track record!", "player of the team", "Synergy"], "en");
  assert.deepEqual(f.map((x) => `${x.id}@${x.line}`), ["en-001@0", "en-002@0", "en-005@1", "en-006@1", "en-008@1", "en-003@2", "en-010@2", "en-015@4"]);
  assert.equal(stockFindings(["Hard and fast work by a team"], "en").length, 0);
  assert.equal(stockFindings(["Soy una persona proactiva"], "en").length, 0); // Spanish phrases are Spanish-only
});

test("phones: US, UK and international numbers are removed before the model, like Colombian ones", () => {
  for (const p of ["(415) 555-0132", "415-555-0132", "415 555 0132", "+1 415 555 0132", "+44 20 7946 0958", "+34 612 345 678", "Phone: 555 0132", "Mobile: +44 7700 900123"]) {
    const out = prepare(`Contact ${p} thanks`);
    assert.ok(out.includes("[TELÉFONO]"), p);
    assert.ok(!/\d{3}/.test(out), `${p} -> ${out}`);
  }
  for (const nope of ["Cut costs from 2019 - 2022", "Grew revenue to 1,200,000 in 2021", "Served 20000 users in 2020"]) assert.ok(!prepare(nope).includes("[TELÉFONO]"), nope);
  assert.deepEqual(codeCriteria(prepare(read("en-5")), "en").ats_format.deductions, []);
});

test("English dates: Present is an open end, years are read from month-year lines", () => {
  const all = lines("Work Experience\nSenior Engineer, Jan 2019 - Present\nEngineer, Mar 2015 - Dec 2018");
  assert.equal(codeCriteria(all.join("\n"), "en", 2026).experienceYears, 11);
});

// Terse CVs: bullets of nouns and verbs, few function words (the detector once refused them with 422).
const TERSE_EN = `Jordan Example
Data Analyst, Lisbon
- Built weekly sales dashboards in Power BI, cut report time 40%
- Led migration of 12 reports from Excel to SQL
- Managed 3 interns, trained team on Python
- Automated monthly invoicing checks, saved 6 hours weekly
Education
- BSc Statistics, Example University, 2019
Skills: SQL, Python, Excel, Tableau. Languages: English, Portuguese`;
const TERSE_ES = `Camila Ejemplo
Analista de datos, Bogotá
- Construí tableros semanales de ventas en Power BI, reduje el tiempo de reporte 40%
- Lideré la migración de 12 reportes de Excel a SQL
- Coordiné 3 practicantes, capacité al equipo en Python
- Automaticé la revisión mensual de facturas, ahorré 6 horas semanales
Educación
- Profesional en Estadística, Universidad Ejemplo, 2019
Habilidades: SQL, Python, Excel, Tableau. Idiomas: español, inglés`;
const TERSE_DE = `Jonas Beispiel
Datenanalyst, Berlin
- Wöchentliche Vertriebsberichte in Power BI erstellt, Berichtszeit um 40 Prozent gesenkt
- Migration von 12 Berichten von Excel nach SQL geleitet
- Drei Praktikanten betreut, Team in Python geschult
- Monatliche Rechnungsprüfung automatisiert, sechs Stunden pro Woche gespart
Ausbildung
- Bachelor Statistik, Universität Beispiel, 2019
Kenntnisse: SQL, Python, Excel, Tableau. Sprachen: Deutsch, Englisch`;

test("language detection: a terse English CV passes, a terse Spanish CV passes, a terse German one is still refused", () => {
  assert.equal(detectLang(prepare(TERSE_EN)), "en");
  assert.equal(detectLang(prepare(TERSE_ES)), "es");
  assert.equal(detectLang(prepare(TERSE_DE)), null);
});
