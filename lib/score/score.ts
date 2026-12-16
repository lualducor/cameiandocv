import { codeCriteria, maxPages } from "./code-criteria.ts";
import type { CodeResult } from "./code-criteria.ts";
import { MAX_QUOTES_SHOWN, MODEL_RUNS, MODEL_CRITERIA } from "./constants.ts";
import type { ModelCriterionId } from "./constants.ts";
import type { CallModel, ModelAnswer } from "./model.ts";
import { RUBRIC, criterion } from "./rubric.ts";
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
  total: number;
  criteria: CriterionResult[];
  error?: string;
}

const CODE_FIXES: Record<string, string> = {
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
};

const CODE_LABELS: Record<string, string> = {
  no_email: "no hay correo", no_phone: "no hay teléfono", odd_characters: "hay caracteres extraños",
  no_experience: "falta experiencia", no_education: "falta formación", no_skills: "faltan habilidades",
  no_summary: "falta el perfil", not_reverse_order: "la experiencia no va de la más reciente a la más antigua",
  excluded_data: "hay datos que la convención deja por fuera", one_page_over: "una página de más",
  two_pages_over: "dos o más páginas de más", too_short: "menos de 150 palabras",
};

const LEVEL_FIXES: Record<string, string> = {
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
};

const QUOTE_FIXES: Record<ModelCriterionId, (q: string) => string> = {
  keywords: (q) => `Pon este término dentro de una frase que lo sustente: «${q}».`,
  achievements: (q) => `Agrega el resultado, con una cifra o alcance, a: «${q}».`,
  spelling: (q) => `Corrige el error en: «${q}».`, // not used: spelling shows «quote» → «correction»
  specificity: (q) => `Di dónde, con qué o cuánto en: «${q}».`,
};

const pages = (n: number) => `${n} ${n === 1 ? "página" : "páginas"}`;
const join = (keys: string[]) => keys.map((k) => CODE_LABELS[k]).join("; ");

function lengthFix(key: string, c: CodeResult): string {
  if (key !== "one_page_over" && key !== "two_pages_over") return CODE_FIXES[key];
  const n = maxPages(c.experienceYears);
  return `Recorta la hoja de vida a ${pages(n)}: es el tope para ${c.experienceYears ?? "tus"} años de experiencia.`;
}

function codeCriterion(id: "ats_format" | "sections" | "length", c: CodeResult): CriterionResult {
  const r = c[id];
  const ok: Record<string, string> = {
    ats_format: "El texto extraído trae correo y teléfono, y se lee sin caracteres extraños.",
    sections: "Están las secciones esperadas, en orden y sin datos que la convención deja por fuera.",
    length: `Tiene ${c.words} palabras (${pages(c.pages)}), lo esperado para tus años de experiencia.`,
  };
  const bad = id === "length" ? `Tiene ${c.words} palabras (${pages(c.pages)}): ${join(r.deductions)}.` : `Encontramos esto: ${join(r.deductions)}.`;
  const crit = criterion(id);
  return {
    id, name: crit.name, points: r.points, max: crit.weight,
    summary: r.deductions.length ? bad : ok[id],
    fixes: r.deductions.map((k) => (id === "length" ? lengthFix(k, c) : CODE_FIXES[k])),
  };
}

function modelCriterion(id: Exclude<ModelCriterionId, "specificity">, a: ModelAnswer): CriterionResult {
  const crit = criterion(id);
  const entry = a[id];
  const top = crit.levels[0];
  const fixes: string[] = [];
  if (entry.level !== top.key) {
    fixes.push(LEVEL_FIXES[`${id}.${entry.level}`]);
    if (id === "spelling") for (const e of (entry.errors ?? []).slice(0, MAX_QUOTES_SHOWN)) fixes.push(`«${e.quote}» → «${e.correction}»`);
    else for (const q of entry.quotes.slice(0, MAX_QUOTES_SHOWN)) fixes.push(QUOTE_FIXES[id](q));
  }
  return {
    id, name: crit.name, max: crit.weight, summary: entry.summary, fixes,
    points: crit.levels.find((l) => l.key === entry.level)!.points,
  };
}

function specificity(c: CodeResult, a: ModelAnswer): CriterionResult {
  const crit = criterion("specificity");
  const entry = a.specificity;
  const level = crit.levels.find((l) => l.key === entry.level)!;
  const fixes = c.stock.findings.map((f) => `Cambia la frase «${f.phrase}» por algo concreto que hiciste.`);
  if (level !== crit.levels[0]) {
    fixes.push(LEVEL_FIXES[`specificity.${level.key}`]);
    for (const q of entry.quotes.slice(0, MAX_QUOTES_SHOWN)) fixes.push(QUOTE_FIXES.specificity(q));
  }
  return { id: "specificity", name: crit.name, max: crit.weight, summary: entry.summary, fixes, points: c.stock.points + level.points };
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
      // Median of the verified error counts; with two runs the higher count, which matches the lower level when two disagree.
      const n = (a: ModelAnswer) => a.spelling.errors?.length ?? 0;
      const median = answers.map(n).sort((x, y) => x - y)[Math.floor(answers.length / 2)];
      out.spelling = answers.find((a) => n(a) === median)!.spelling;
      continue;
    }
    const level = pickLevel(id, answers.map((a) => a[id].level));
    out[id] = (answers.find((a) => a[id].level === level) as ModelAnswer)[id];
  }
  return out;
}

export async function scoreCv(text: string, deps: { callModel: CallModel; runs?: number }): Promise<ScoreResult> {
  const prepared = prepare(text);
  const c = codeCriteria(prepared);
  const runs = deps.runs ?? MODEL_RUNS;
  const settled = await Promise.allSettled(Array.from({ length: runs }, () => deps.callModel(prepared)));
  const done = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (done.length < Math.min(2, runs)) throw (settled.find((r) => r.status === "rejected") as PromiseRejectedResult).reason; // fewer than 2 calls answered
  const a = majority(done);
  const byId: Record<string, CriterionResult> = {
    keywords: modelCriterion("keywords", a),
    ats_format: codeCriterion("ats_format", c),
    achievements: modelCriterion("achievements", a),
    specificity: specificity(c, a),
    sections: codeCriterion("sections", c),
    spelling: modelCriterion("spelling", a),
    length: codeCriterion("length", c),
  };
  const criteria = RUBRIC.criteria.map((r) => byId[r.id]);
  return { total: criteria.reduce((n, x) => n + x.points, 0), criteria };
}
