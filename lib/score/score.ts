import { codeCriteria, maxPages } from "./code-criteria.ts";
import type { CodeResult } from "./code-criteria.ts";
import { LANGUAGE_LEVELS, LANGUAGE_NAMES, MAX_FINDINGS_PER_CRITERION, MAX_QUOTES_SHOWN, MODEL_RUNS, MODEL_CRITERIA, SCORE_DEADLINE_MS } from "./constants.ts";
import type { ModelCriterionId } from "./constants.ts";
import { errorKey, knownErrors, spellingLevel, takeVotes } from "./model.ts";
import type { CallModel, ModelAnswer, SpellingError } from "./model.ts";
import { RUBRIC, criterion, criterionText } from "./rubric.ts";
import { detectLang } from "./lang.ts";
import type { CvLang } from "./lang.ts";
import { prepare } from "./text.ts";

export interface CriterionResult {
  id: string;
  name: string;
  points: number;
  max: number;
  summary: string;
  fixes: string[];
}
export interface ScoreResult {
  lang: CvLang; // language of the CV: the corrections are written in it
  total: number;
  criteria: CriterionResult[];
  error?: string;
}

interface Pack {
  codeFixes: Record<string, string>;
  codeLabels: Record<string, string>;
  levelFixes: Record<string, string>;
  quoteFixes: Record<ModelCriterionId, (q: string) => string>;
  stockFix: (phrase: string) => string;
  pages: (n: number) => string;
  lengthCut: (pages: string, years: number | null) => string;
  ok: { ats_format: string; sections: string; length: (words: number, pages: string) => string };
  bad: { length: (words: number, pages: string, labels: string) => string; other: (labels: string) => string };
}

const ES: Pack = {
  codeFixes: {
    no_email: "Agrega un correo electrónico en la parte de arriba de la hoja de vida.",
    no_phone: "Agrega un número de teléfono en la parte de arriba de la hoja de vida.",
    odd_characters: "Cambia los íconos y símbolos especiales por texto o viñetas simples.",
    no_experience: "Agrega una sección «Experiencia laboral» con tus cargos, fechas y resultados.",
    no_education: "Agrega una sección «Formación académica» con tus estudios.",
    no_skills: "Agrega una sección «Habilidades» con las herramientas y conocimientos de tu cargo.",
    no_summary: "Agrega un «Perfil profesional» de dos o tres líneas al comienzo.",
    not_reverse_order: "Ordena la experiencia de la más reciente a la más antigua.",
    excluded_data: "Quita datos que no se piden en Colombia, como estado civil, edad, fecha de nacimiento o dirección completa.",
    too_short: "Amplía la hoja de vida: tiene menos de 150 palabras. Cuenta qué hiciste en cada cargo.",
  },
  codeLabels: {
    no_email: "no hay correo", no_phone: "no hay teléfono", odd_characters: "hay caracteres extraños",
    no_experience: "falta experiencia", no_education: "falta formación", no_skills: "faltan habilidades",
    no_summary: "falta el perfil", not_reverse_order: "la experiencia no va de la más reciente a la más antigua",
    excluded_data: "hay datos que la convención deja por fuera", one_page_over: "una página de más",
    two_pages_over: "dos o más páginas de más", too_short: "menos de 150 palabras",
  },
  levelFixes: {
    "keywords.medio": "Agrega los términos centrales de tu cargo dentro de frases que cuenten lo que hiciste.",
    "keywords.bajo": "Nombra más herramientas, métodos y términos de tu cargo, y úsalos dentro de frases, no solo en una lista.",
    "keywords.nulo": "Escribe el cargo que buscas y los términos propios de tu sector en el perfil y en la experiencia.",
    "achievements.algunas": "Agrega una cifra o un alcance a más líneas de experiencia, como cuántos clientes, qué porcentaje o cuánto tiempo.",
    "achievements.pocas": "Convierte las funciones en resultados: di qué lograste y cuánto en cada cargo.",
    "achievements.ninguna": "Reemplaza la lista de funciones por resultados con cifra o alcance en cada cargo.",
    "specificity.mixto": "Cambia las líneas que servirían para cualquier persona por algo que diga dónde, qué, con qué o cuánto.",
    "specificity.generico": "Reescribe el texto con hechos propios: dónde trabajaste, qué hiciste, con qué herramientas y con qué resultado.",
    "spelling.pocos": "Corrige los pocos errores de ortografía o gramática que quedan.",
    "spelling.varios": "Revisa la ortografía y la gramática de todo el texto: hay varios errores.",
    "spelling.muchos": "Haz una revisión completa de ortografía y gramática antes de enviar la hoja de vida.",
  },
  quoteFixes: {
    keywords: (q) => `Pon este término dentro de una frase que lo sustente: «${q}».`,
    achievements: (q) => `Agrega el resultado, con una cifra o alcance, a: «${q}».`,
    spelling: (q) => `Corrige el error en: «${q}».`, // not used: spelling shows «quote» → «correction»
    specificity: (q) => `Di dónde, con qué o cuánto en: «${q}».`,
  },
  stockFix: (p) => `Cambia la frase «${p}» por algo concreto que hiciste.`,
  pages: (n) => `${n} ${n === 1 ? "página" : "páginas"}`,
  lengthCut: (pages, years) => `Recorta la hoja de vida a ${pages}: es el tope para ${years ?? "tus"} años de experiencia.`,
  ok: {
    ats_format: "El texto extraído trae correo y teléfono, y se lee sin caracteres extraños.",
    sections: "Están las secciones esperadas, en orden y sin datos que la convención deja por fuera.",
    length: (w, p) => `Tiene ${w} palabras (${p}), lo esperado para tus años de experiencia.`,
  },
  bad: { length: (w, p, l) => `Tiene ${w} palabras (${p}): ${l}.`, other: (l) => `Encontramos esto: ${l}.` },
};

// The notes before a quoted sentence end without a connector word: the page cuts "…, a" and "… en" in Spanish only.
const EN: Pack = {
  codeFixes: {
    no_email: "Add an email address at the top of the CV.",
    no_phone: "Add a phone number at the top of the CV.",
    odd_characters: "Replace special icons and symbols with plain text or simple bullets.",
    no_experience: "Add a “Work Experience” section with your roles, dates and results.",
    no_education: "Add an “Education” section with your studies.",
    no_skills: "Add a “Skills” section with the tools and knowledge of your role.",
    no_summary: "Add a “Professional Summary” of two or three lines at the top.",
    not_reverse_order: "Order your experience from the most recent to the oldest.",
    excluded_data: "Remove personal data that an English-language CV does not need, such as age, date of birth, marital status or a full home address.",
    too_short: "Expand the CV: it has fewer than 150 words. Say what you did in each role.",
  },
  codeLabels: {
    no_email: "no email address", no_phone: "no phone number", odd_characters: "odd characters",
    no_experience: "no experience section", no_education: "no education section", no_skills: "no skills section",
    no_summary: "no professional summary", not_reverse_order: "experience is not ordered from most recent to oldest",
    excluded_data: "personal data the convention leaves out", one_page_over: "one page too many",
    two_pages_over: "two or more pages too many", too_short: "fewer than 150 words",
  },
  levelFixes: {
    "keywords.medio": "Add the central terms of your role inside sentences that say what you did.",
    "keywords.bajo": "Name more tools, methods and terms of your role, and use them inside sentences, not only in a list.",
    "keywords.nulo": "Write the role you are after and the terms of your field in the summary and in the experience.",
    "achievements.algunas": "Add a number or a scope to more experience lines, such as how many clients, what percentage or how long.",
    "achievements.pocas": "Turn duties into results: say what you achieved and how much in each role.",
    "achievements.ninguna": "Replace the list of duties with results that carry a number or a scope in each role.",
    "specificity.mixto": "Replace the lines anyone could have written with something that says where, what, with what or how much.",
    "specificity.generico": "Rewrite the text with facts of your own: where you worked, what you did, with which tools and with what result.",
    "spelling.pocos": "Fix the few spelling or grammar errors that remain.",
    "spelling.varios": "Proofread the spelling and grammar of the whole text: there are several errors.",
    "spelling.muchos": "Do a full spelling and grammar review before you send the CV.",
  },
  quoteFixes: {
    keywords: (q) => `Put this term inside a sentence that backs it up: «${q}».`,
    achievements: (q) => `Add the result, with a number or a scope, to this line: «${q}».`,
    spelling: (q) => `Fix the error in: «${q}».`,
    specificity: (q) => `Say where, with what or how much in this line: «${q}».`,
  },
  stockFix: (p) => `Replace the phrase «${p}» with something concrete you did.`,
  pages: (n) => `${n} ${n === 1 ? "page" : "pages"}`,
  lengthCut: (pages, years) => `Cut the CV to ${pages}: that is the limit for ${years ?? "your"} years of experience.`,
  ok: {
    ats_format: "The extracted text has an email and a phone number, and reads without odd characters.",
    sections: "The expected sections are there, in order, with no personal data that the convention leaves out.",
    length: (w, p) => `It has ${w} words (${p}), as expected for your years of experience.`,
  },
  bad: { length: (w, p, l) => `It has ${w} words (${p}): ${l}.`, other: (l) => `We found this: ${l}.` },
};

const PACKS: Record<CvLang, Pack> = { es: ES, en: EN };

function lengthFix(P: Pack, key: string, c: CodeResult): string {
  if (key !== "one_page_over" && key !== "two_pages_over") return P.codeFixes[key];
  return P.lengthCut(P.pages(maxPages(c.experienceYears)), c.experienceYears);
}

function codeCriterion(id: "ats_format" | "sections" | "length", c: CodeResult, lang: CvLang): CriterionResult {
  const P = PACKS[lang];
  const r = c[id];
  const labels = r.deductions.map((k) => P.codeLabels[k]).join("; ");
  const ok = id === "length" ? P.ok.length(c.words, P.pages(c.pages)) : P.ok[id];
  const bad = id === "length" ? P.bad.length(c.words, P.pages(c.pages), labels) : P.bad.other(labels);
  const crit = criterionText(id, lang);
  return {
    id, name: crit.name, points: r.points, max: criterion(id).weight,
    summary: r.deductions.length ? bad : ok,
    fixes: r.deductions.map((k) => (id === "length" ? lengthFix(P, k, c) : P.codeFixes[k])),
  };
}

/** "Native English. Intermediate Spanish.": nothing in it is a keyword to put inside a sentence. */
function onlyLanguages(quote: string): boolean {
  const words = quote.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.some((w) => LANGUAGE_NAMES.includes(w)) && words.every((w) => LANGUAGE_NAMES.includes(w) || LANGUAGE_LEVELS.includes(w));
}

function modelCriterion(id: Exclude<ModelCriterionId, "specificity">, a: ModelAnswer, lang: CvLang): CriterionResult {
  const P = PACKS[lang];
  const crit = criterion(id);
  const entry = a[id];
  const top = crit.levels[0];
  const fixes: string[] = [];
  if (entry.level !== top.key) {
    fixes.push(P.levelFixes[`${id}.${entry.level}`]);
    if (id === "spelling") for (const e of (entry.errors ?? []).slice(0, MAX_FINDINGS_PER_CRITERION)) fixes.push(`«${e.quote}» → «${e.correction}»`);
    else for (const q of entry.quotes.filter((q) => id !== "keywords" || !onlyLanguages(q)).slice(0, MAX_QUOTES_SHOWN)) fixes.push(P.quoteFixes[id](q));
  }
  return {
    id, name: criterionText(id, lang).name, max: crit.weight, summary: entry.summary, fixes,
    points: crit.levels.find((l) => l.key === entry.level)!.points,
  };
}

function specificity(c: CodeResult, a: ModelAnswer, lang: CvLang): CriterionResult {
  const P = PACKS[lang];
  const crit = criterion("specificity");
  const entry = a.specificity;
  const level = crit.levels.find((l) => l.key === entry.level)!;
  const fixes = c.stock.findings.map((f) => P.stockFix(f.phrase));
  if (level !== crit.levels[0]) {
    fixes.push(P.levelFixes[`specificity.${level.key}`]);
    for (const q of entry.quotes.slice(0, MAX_QUOTES_SHOWN)) fixes.push(P.quoteFixes.specificity(q));
  }
  return { id: "specificity", name: criterionText("specificity", lang).name, max: crit.weight, summary: entry.summary, fixes, points: c.stock.points + level.points };
}

/** Middle level by points when no two agree; with exactly two that disagree, the lower one. */
export function pickLevel(id: ModelCriterionId, levels: string[]): string {
  const pts = (k: string) => criterion(id).levels.find((l) => l.key === k)!.points;
  const winner = levels.find((l) => levels.filter((x) => x === l).length >= 2);
  if (winner) return winner;
  return [...levels].sort((a, b) => pts(a) - pts(b))[Math.floor((levels.length - 1) / 2)];
}

export function majority(answers: ModelAnswer[]): ModelAnswer {
  if (answers.length === 1) return answers[0];
  const out = {} as ModelAnswer;
  for (const id of MODEL_CRITERIA) {
    if (id === "spelling") {
      // The code decides: an error counts when a clear majority of the votes (more than half) lists it; each listing was already verified, so one vote's miss or false alarm cannot move the level.
      const need = Math.floor(answers.length / 2) + 1;
      const clusters: { error: SpellingError; votes: Set<number> }[] = [];
      answers.forEach((a, i) => {
        for (const e of a.spelling.errors ?? []) {
          const hit = clusters.find((c) => errorKey(c.error) === errorKey(e));
          if (hit) hit.votes.add(i);
          else clusters.push({ error: e, votes: new Set([i]) });
        }
      });
      const errors = clusters.filter((c) => c.votes.size >= need).map((c) => c.error);
      const level = spellingLevel(errors.length);
      const from = answers.find((a) => a.spelling.level === level) ?? answers[0]; // summary of a vote that agrees with the level
      out.spelling = { ...from.spelling, level, errors };
      continue;
    }
    const level = pickLevel(id, answers.map((a) => a[id].level));
    out[id] = (answers.find((a) => a[id].level === level) as ModelAnswer)[id];
  }
  return out;
}

export async function scoreCv(text: string, deps: { callModel: CallModel; runs?: number; lang?: CvLang; year?: number }): Promise<ScoreResult> {
  const prepared = prepare(text);
  const lang = deps.lang ?? detectLang(prepared) ?? "es"; // the route has already refused a text with no clear language
  const deadline = Date.now() + SCORE_DEADLINE_MS;
  const c = codeCriteria(prepared, lang, deps.year);
  const votes = await takeVotes(deps.runs ?? MODEL_RUNS, (wanted) => deps.callModel(prepared, lang, deadline, wanted));
  const a = majority(votes);
  // Words that are always wrong without their accent count whatever the votes said; a vote that already listed the same error is not counted twice.
  const have = new Set((a.spelling.errors ?? []).map((e) => e.quote.toLowerCase()));
  const errors = [...(a.spelling.errors ?? []), ...knownErrors(prepared, lang).filter((e) => !have.has(e.quote.toLowerCase()))];
  const level = spellingLevel(errors.length);
  // a summary of a vote that saw as many errors, never "no errors" or "one error" above a longer list
  const summary = votes.find((v) => (v.spelling.errors ?? []).length === errors.length)?.spelling.summary ?? criterionText("spelling", lang).levels.find((l) => l.key === level)!.description;
  a.spelling = { ...a.spelling, summary, errors, level };
  const byId: Record<string, CriterionResult> = {
    keywords: modelCriterion("keywords", a, lang),
    ats_format: codeCriterion("ats_format", c, lang),
    achievements: modelCriterion("achievements", a, lang),
    specificity: specificity(c, a, lang),
    sections: codeCriterion("sections", c, lang),
    spelling: modelCriterion("spelling", a, lang),
    length: codeCriterion("length", c, lang),
  };
  const criteria = RUBRIC.criteria.map((r) => byId[r.id]);
  return { lang, total: criteria.reduce((n, x) => n + x.points, 0), criteria };
}
