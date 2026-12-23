import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { codeCriteria } from "../lib/score/code-criteria.ts";
import { detectLang } from "../lib/score/lang.ts";
import { scoreCv } from "../lib/score/score.ts";
import { buildMessages } from "../lib/score/model.ts";
import { headingOf, prepare } from "../lib/score/text.ts";
import { answer } from "./helpers.ts";

const read = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), "utf8");
const expected = { ...JSON.parse(read("expected.json")), ...JSON.parse(read("expected-en.json")) };
const NAMES = ["cv-1", "cv-2", "cv-3", "cv-4", "cv-5", "cv-6", "cv-7", "en-1", "en-2", "en-3", "en-4", "en-5"];

for (const name of NAMES) {
  const lang = detectLang(prepare(read(`${name}.txt`)))!;
  test(`${name} is detected as ${name.startsWith("en") ? "en" : "es"}`, () => assert.equal(lang, name.startsWith("en") ? "en" : "es"));
  test(`${name} code results equal expected`, () => {
    const c = codeCriteria(prepare(read(`${name}.txt`)), lang, 2026); // the clock is fixed so the expected values do not age
    assert.deepStrictEqual(
      {
        words: c.words, pages: c.pages, experienceYears: c.experienceYears,
        deductions: {
          ats_format: c.ats_format.deductions, sections: c.sections.deductions, length: c.length.deductions,
          stock_phrase_findings: c.stock.findings.length,
        },
        code_points: { ats_format: c.ats_format.points, sections: c.sections.points, length: c.length.points, specificity_code: c.stock.points },
      },
      expected[name],
    );
  });

  test(`${name}: marks around headings or as one stray pair cost no points and no words`, () => {
    const all = read(`${name}.txt`).split(/\r?\n/);
    const points = (text: string) => { const c = codeCriteria(prepare(text), lang, 2026); return [c.ats_format.points, c.sections.points, c.length.points, c.stock.points]; };
    const words = (text: string) => buildMessages(prepare(text), "n", lang)[1].content.match(/[\p{L}\p{N}]+/gu);
    const heads = (f: (h: string) => string) => all.map((l) => (headingOf(l.trim()) ? f(l) : l)).join("\n");
    const plain = all.join("\n");
    for (const marked of [heads((h) => `<< ${h} >>`), heads((h) => `<<${h}>>`), heads((h) => `>> ${h} <<`), [all[0], "<<", ...all.slice(1), ">>"].join("\n")]) {
      assert.deepEqual(points(marked), points(plain));
      assert.deepEqual(words(marked), words(plain));
    }
  });

  test(`${name}: total is the sum, within 0..100, fixes follow points`, async () => {
    const r = await scoreCv(read(`${name}.txt`), { callModel: async () => answer({ keywords: "medio" }) });
    assert.equal(r.lang, lang);
    assert.equal(r.total, r.criteria.reduce((s, c) => s + c.points, 0));
    assert.ok(r.total >= 0 && r.total <= 100);
    assert.deepEqual(r.criteria.map((c) => c.id), ["keywords", "ats_format", "achievements", "specificity", "sections", "spelling", "length"]);
    for (const c of r.criteria) {
      assert.ok(c.summary.length > 0 && c.summary.length <= 200, c.id);
      if (c.points < c.max) assert.ok(c.fixes.length >= 1, c.id);
      else assert.deepEqual(c.fixes, [], c.id);
    }
  });
}

test("bullets written >> cost the sample CVs no points", () => {
  for (const [cv, lang] of [[SAMPLE_CV_TEXT, "es"], [SAMPLE_CV_TEXT_EN, "en"]] as const) {
    const marked = cv.replace(/^- /gm, ">> ");
    assert.notEqual(marked, cv);
    assert.deepEqual(codeCriteria(prepare(marked), lang, 2026), codeCriteria(prepare(cv), lang, 2026));
  }
});

test("fixtures hit every code deduction key and the zero-deduction case", () => {
  const seen = new Set<string>();
  let zero = 0;
  for (const name of NAMES) {
    const d = expected[name].deductions;
    const all = [...d.ats_format, ...d.sections, ...d.length];
    all.forEach((k: string) => seen.add(k));
    if (d.stock_phrase_findings > 0) seen.add("stock_phrase");
    if (all.length === 0 && d.stock_phrase_findings === 0) zero++;
  }
  // one_page_over: no fixture has it since an open end counts as the current year (cv-4, en-4 now have 12 and 14 years); chosen.test.ts covers it.
  for (const k of ["no_email", "no_phone", "odd_characters", "no_experience", "no_education", "no_skills", "no_summary",
    "not_reverse_order", "excluded_data", "two_pages_over", "too_short", "stock_phrase"]) {
    assert.ok(seen.has(k), k);
  }
  assert.ok(zero >= 1);
});

test("random stubbed levels keep total = sum within 0..100", async () => {
  const lv = { keywords: ["alto", "medio", "bajo", "nulo"], achievements: ["la_mayoria", "algunas", "pocas", "ninguna"],
    spelling: ["sin_errores", "pocos", "varios", "muchos"], specificity: ["concreto", "mixto", "generico"] };
  let seed = 12345;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
  for (let i = 0; i < 40; i++) {
    const pick = (k: keyof typeof lv) => lv[k][rnd(lv[k].length)];
    const a = answer({ keywords: pick("keywords"), achievements: pick("achievements"), spelling: pick("spelling"), specificity: pick("specificity") });
    const r = await scoreCv(read(`cv-${1 + rnd(5)}.txt`), { callModel: async () => a });
    assert.equal(r.total, r.criteria.reduce((s, c) => s + c.points, 0));
    assert.ok(r.total >= 0 && r.total <= 100);
  }
});

test("a fully strong CV with top levels scores 100", async () => {
  const r = await scoreCv(read("cv-5.txt"), { callModel: async () => answer() });
  assert.equal(r.total, 100);
});

test("fix wording: spelling errors show «quote» → «correction»; keywords and specificity quotes get their own concrete fix; at most 3 quotes", async () => {
  const text = read("cv-5.txt");
  const quotes = text.split("\n").filter((l) => l.length > 20).slice(0, 5);
  const a = answer({ keywords: "medio", spelling: "varios", specificity: "mixto" });
  for (const id of ["keywords", "specificity"] as const) a[id].quotes = quotes;
  a.spelling.errors = quotes.map((q) => ({ quote: q, correction: `${q}!` }));
  const r = await scoreCv(text, { callModel: async () => a });
  const fixes = (id: string) => r.criteria.find((c) => c.id === id)!.fixes;
  assert.deepEqual(fixes("spelling").slice(1), quotes.slice(0, 3).map((q) => `«${q}» → «${q}!»`));
  assert.deepEqual(fixes("keywords").slice(1), quotes.slice(0, 3).map((q) => `Pon este término dentro de una frase que lo sustente: «${q}».`));
  assert.deepEqual(fixes("specificity").slice(-3), quotes.slice(0, 3).map((q) => `Di dónde, con qué o cuánto en: «${q}».`));
});
