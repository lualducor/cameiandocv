// Runtime copy of rubric/cv-score.yaml (version 1). A test keeps the two equal.
export interface Level {
  key: string;
  points: number;
  description: string;
}

export interface Criterion {
  id: string;
  name: string;
  description: string;
  weight: number;
  computed_by: "model" | "code" | "both";
  code_points: number;
  code_deductions: Level[];
  levels: Level[];
}

export interface Rubric {
  version: number;
  model_id: string;
  prompt_version: string;
  sampling: string;
  criteria_code_version: string;
  tell_list_version: number;
  conventions_version: Record<string, number>;
  criteria: Criterion[];
}

export const RUBRIC: Rubric = {
  version: 1,
  model_id: "us.amazon.nova-2-lite-v1:0",
  prompt_version: "evaluate_cv@1",
  sampling: "J",
  criteria_code_version: "1",
  tell_list_version: 1,
  conventions_version: { "es-co": 1, "en-us": 1 },
  criteria: [
    {
      id: "keywords",
      name: "Palabras clave",
      description:
        "La hoja de vida usa los términos del cargo y del sector; con una oferta pegada, nombra las habilidades que la oferta pide.",
      weight: 20,
      computed_by: "model",
      code_points: 0,
      code_deductions: [],
      levels: [
        { key: "alto", points: 20, description: "Nombra casi todos los términos esperados, dentro de frases que los sustentan." },
        { key: "medio", points: 13, description: "Nombra una parte; faltan términos centrales del cargo." },
        { key: "bajo", points: 6, description: "Nombra pocos términos, o solo en una lista suelta sin contexto." },
        { key: "nulo", points: 0, description: "No se reconoce el cargo ni el sector por sus términos." },
      ],
    },
    {
      id: "ats_format",
      name: "Formato legible por sistemas de selección",
      description: "El texto extraído trae los datos de contacto y se lee sin caracteres extraños.",
      weight: 20,
      computed_by: "code",
      code_points: 20,
      levels: [],
      code_deductions: [
        { key: "no_email", points: 6, description: "No aparece un correo en el texto extraído." },
        { key: "no_phone", points: 6, description: "No aparece un teléfono en el texto extraído." },
        { key: "odd_characters", points: 4, description: "Viñetas, íconos o símbolos que se extraen como caracteres extraños." },
      ],
    },
    {
      id: "achievements",
      name: "Logros",
      description: "Las líneas de experiencia dicen resultados, no solo funciones.",
      weight: 20,
      computed_by: "model",
      code_points: 0,
      code_deductions: [],
      levels: [
        { key: "la_mayoria", points: 20, description: "Más de la mitad de las líneas de experiencia dicen un resultado con cifra o alcance." },
        { key: "algunas", points: 13, description: "Entre una cuarta parte y la mitad." },
        { key: "pocas", points: 6, description: "Al menos una, menos de una cuarta parte." },
        { key: "ninguna", points: 0, description: "Solo funciones." },
      ],
    },
    {
      id: "specificity",
      name: "Lenguaje propio",
      description: "El texto dice cosas concretas de esta persona y evita frases hechas.",
      weight: 15,
      computed_by: "both",
      code_points: 6,
      code_deductions: [
        { key: "stock_phrase", points: 2, description: "Frase hecha de la lista publicada (se descuenta por cada una, hasta agotar los 6 puntos)." },
      ],
      levels: [
        { key: "concreto", points: 9, description: "La mayoría de las líneas nombran dónde, qué, con qué o cuánto." },
        { key: "mixto", points: 5, description: "Hay líneas concretas y líneas que servirían para cualquier persona." },
        { key: "generico", points: 0, description: "Casi todo el texto serviría para cualquier persona." },
      ],
    },
    {
      id: "sections",
      name: "Secciones",
      description: "Están las secciones esperadas en Colombia, en orden, y sin datos que la convención deja por fuera.",
      weight: 10,
      computed_by: "code",
      code_points: 10,
      levels: [],
      code_deductions: [
        { key: "no_experience", points: 4, description: "Falta la sección de experiencia." },
        { key: "no_education", points: 3, description: "Falta la sección de formación." },
        { key: "no_skills", points: 2, description: "Falta la sección de habilidades." },
        { key: "no_summary", points: 1, description: "Falta el perfil profesional." },
        { key: "not_reverse_order", points: 2, description: "La experiencia no va de la más reciente a la más antigua." },
        { key: "excluded_data", points: 2, description: "Trae datos que la convención deja por fuera (por ejemplo estado civil o fecha de nacimiento)." },
      ],
    },
    {
      id: "spelling",
      name: "Ortografía y gramática",
      description: "El texto no tiene errores.",
      weight: 10,
      computed_by: "model",
      code_points: 0,
      code_deductions: [],
      levels: [
        { key: "sin_errores", points: 10, description: "Ningún error." },
        { key: "pocos", points: 6, description: "De uno a tres errores." },
        { key: "varios", points: 2, description: "De cuatro a ocho errores." },
        { key: "muchos", points: 0, description: "Más de ocho errores." },
      ],
    },
    {
      id: "length",
      name: "Extensión",
      description: "El número de páginas corresponde a los años de experiencia.",
      weight: 5,
      computed_by: "code",
      code_points: 5,
      levels: [],
      code_deductions: [
        { key: "one_page_over", points: 3, description: "Una página más que el tope de la convención para esos años." },
        { key: "two_pages_over", points: 5, description: "Dos o más páginas por encima del tope." },
        { key: "too_short", points: 3, description: "Menos de 150 palabras." },
      ],
    },
  ],
};

export function criterion(id: string): Criterion {
  const c = RUBRIC.criteria.find((x) => x.id === id);
  if (!c) throw new Error("unknown criterion");
  return c;
}

export function deductionPoints(id: string, key: string): number {
  const d = criterion(id).code_deductions.find((x) => x.key === key);
  if (!d) throw new Error("unknown deduction");
  return d.points;
}

// English wording of the same rubric (ids, keys and points are the ones above; only the words differ). A test checks every key is covered.
const EN_TEXT: Record<string, { name: string; description: string; levels: Record<string, string> }> = {
  keywords: {
    name: "Keywords",
    description: "The CV uses the terms of the role and the sector; with a pasted job offer, it names the skills the offer asks for.",
    levels: {
      alto: "Names almost all the expected terms, inside sentences that back them up.",
      medio: "Names some; central terms of the role are missing.",
      bajo: "Names few terms, or only in a loose list without context.",
      nulo: "The role and the sector cannot be recognised from its terms.",
    },
  },
  ats_format: {
    name: "Format readable by selection systems",
    description: "The extracted text holds the contact details and reads without odd characters.",
    levels: {},
  },
  achievements: {
    name: "Achievements",
    description: "The experience lines state results, not only duties.",
    levels: {
      la_mayoria: "More than half of the experience lines state a result with a number or a scope.",
      algunas: "Between a quarter and a half.",
      pocas: "At least one, fewer than a quarter.",
      ninguna: "Only duties.",
    },
  },
  specificity: {
    name: "Own wording",
    description: "The text says concrete things about this person and avoids stock phrases.",
    levels: {
      concreto: "Most lines name where, what, with what or how much.",
      mixto: "There are concrete lines and lines anyone could have written.",
      generico: "Almost all the text could belong to anyone.",
    },
  },
  sections: { name: "Sections", description: "The expected sections are there, in order, and without personal data the convention leaves out.", levels: {} },
  spelling: {
    name: "Spelling and grammar",
    description: "The text has no errors.",
    levels: { sin_errores: "No errors.", pocos: "One to three errors.", varios: "Four to eight errors.", muchos: "More than eight errors." },
  },
  length: { name: "Length", description: "The number of pages matches the years of experience.", levels: {} },
};

/** Name, description and level descriptions of a criterion in the CV's language; keys and points never change. */
export function criterionText(id: string, lang: "es" | "en"): { name: string; description: string; levels: Level[] } {
  const c = criterion(id);
  if (lang === "es") return { name: c.name, description: c.description, levels: c.levels };
  const t = EN_TEXT[id];
  return { name: t.name, description: t.description, levels: c.levels.map((l) => ({ ...l, description: t.levels[l.key] })) };
}
