// Every constant of the scoring module. "chosen" values are pinned by test/chosen.test.ts.
export const MODEL_ID = "deepseek/deepseek-v4.1-flash-1214";
export const TEMPERATURE = 0;
export const TOP_P = 1;
export const SEED = 7;
export const MAX_TOKENS = 3000; // chosen; the answer is about 550 tokens with reasoning off
export const TIMEOUT_MS = 20000; // chosen
export const MODEL_RUNS = 3; // 3 (majority); stability measured 3/5 with 1 run on 2026-12-15
export const MAX_CHARS = 30000; // chosen
export const MIN_CHARS = 200; // after cleaning; a CV shorter than this is not scored
export const MAX_FINDINGS_PER_CRITERION = 12;
export const MAX_QUOTES_SHOWN = 3;
export const MAX_SPELLING_STRING_CHARS = 100; // the prompt asks for at most 60 characters; this is the slack before the answer is rejected
// Spelling level by verified error count; mirrors the level descriptions of criterion `spelling` in rubric/cv-score.yaml (0 / 1-3 / 4-8 / more than 8).
export const SPELLING_LEVEL_MAX_ERRORS: { key: string; upTo: number }[] = [
  { key: "sin_errores", upTo: 0 },
  { key: "pocos", upTo: 3 },
  { key: "varios", upTo: 8 },
  { key: "muchos", upTo: Infinity },
];
export const MAX_SUMMARY_CHARS = 200;
export const WORDS_PER_PAGE = 450;
export const MIN_WORDS = 150;

export const STOP_WORDS: readonly string[] = [
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "a", "en", "y", "e", "o", "u",
  "que", "con", "por", "para", "su", "sus", "lo", "the", "an", "of", "and", "or", "in", "on", "to", "for", "with",
]; // chosen

export type SectionId =
  | "summary" | "experience" | "education" | "skills" | "languages"
  | "courses" | "achievements" | "references" | "other";

export const SECTION_HEADINGS: Record<SectionId, string> = {
  summary: "Perfil profesional",
  experience: "Experiencia laboral",
  education: "Formación académica",
  skills: "Habilidades",
  languages: "Idiomas",
  courses: "Cursos y certificaciones",
  achievements: "Logros",
  references: "Referencias",
  other: "Información adicional",
};

export const SECTION_ALIASES: Partial<Record<SectionId, string[]>> = {
  summary: ["Perfil", "Perfil profesional", "Resumen", "Resumen profesional", "Acerca de mí", "Objetivo profesional", "Summary", "Profile"],
  experience: ["Experiencia", "Experiencia laboral", "Experiencia profesional", "Historia laboral", "Trayectoria laboral", "Work experience", "Experience"],
  education: ["Formación", "Formación académica", "Estudios", "Educación", "Education"],
  skills: ["Habilidades", "Competencias", "Conocimientos", "Habilidades técnicas", "Skills"],
}; // list chosen

export const MAX_HEADING_WORDS = 6; // chosen

// Pages allowed by years of experience (es-co). Years are inclusive upper bounds.
export const MAX_PAGES_TIERS: { upTo: number; pages: number }[] = [
  { upTo: 3, pages: 1 },
  { upTo: 10, pages: 2 },
  { upTo: Infinity, pages: 3 },
];

export const YEAR_SOURCE = "\\b(19[5-9]\\d|20\\d\\d)\\b"; // range chosen
export const OPEN_END_SOURCE = "\\b(?:actual|presente|a la fecha|hoy|current|present)\\b";

export const EXCLUDED_PATTERNS: Record<string, string[]> = {
  age: ["\\bedad\\s*:", "\\b\\d{2}\\s+años\\s+de\\s+edad\\b"],
  birth_date: ["fecha\\s+de\\s+nacimiento", "\\bnacid[oa]\\s+(el|en)\\b"],
  marital_status: [
    "estado\\s+civil",
    "\\b(solter[oa]|casad[oa]|divorciad[oa]|viud[oa]|unión\\s+libre)\\b",
  ],
  full_address: [
    "\\b(calle|carrera|cra\\.?|cl\\.?|avenida|av\\.?|diagonal|transversal)\\s*\\d+[a-z]?\\s*(#|no\\.?)\\s*\\d+",
  ],
};

// Odd characters (ranges chosen).
export const ODD_ALWAYS_SOURCE = "\\uFFFD|\\p{Co}";
export const ODD_ICON_CLASS = "[\\u2600-\\u27BF\\u{1F300}-\\u{1FAFF}\\u25A0-\\u25FF\\uF0B7]";

export const TAG_EMAIL = "[CORREO]";
export const TAG_PHONE = "[TELÉFONO]";

// Tell list, version 1, Spanish phrase rules.
export const STOCK_PHRASES: { id: string; phrase: string }[] = [
  { id: "es-001", phrase: "soy una persona proactiva" },
  { id: "es-002", phrase: "trabajo bien bajo presión" },
  { id: "es-003", phrase: "sé trabajar en equipo" },
  { id: "es-004", phrase: "me gusta trabajar duro" },
  { id: "es-005", phrase: "soy un buen comunicador" },
  { id: "es-006", phrase: "soy bueno escuchando" },
  { id: "es-007", phrase: "soy una persona entusiasta" },
  { id: "es-020", phrase: "orientado a resultados" },
  { id: "es-021", phrase: "apasionado por" },
  { id: "es-022", phrase: "amplia experiencia" },
  { id: "es-023", phrase: "sólidos conocimientos" },
  { id: "es-024", phrase: "altamente motivado" },
  { id: "es-025", phrase: "en un entorno dinámico" },
  { id: "es-026", phrase: "con el objetivo de" },
  { id: "es-027", phrase: "lideré exitosamente" },
  { id: "es-028", phrase: "sinergia" },
  { id: "es-029", phrase: "espero que este mensaje te encuentre bien" },
  { id: "es-030", phrase: "me dirijo a usted con el fin de" },
  { id: "es-031", phrase: "quedo atento a sus comentarios" },
];

export const MODEL_CRITERIA = ["keywords", "achievements", "spelling", "specificity"] as const;
export type ModelCriterionId = (typeof MODEL_CRITERIA)[number];

export const ERROR_MODEL = "No pudimos calcular tu puntaje en este momento. Intenta de nuevo en unos minutos.";
export const ERROR_NO_KEY = "El servicio de puntaje no está configurado. Intenta más tarde.";
export const ERROR_EMPTY = "Pega el texto de tu hoja de vida para calcular el puntaje.";
export const ERROR_TYPE = "Envía el texto de la hoja de vida como texto plano.";
export const ERROR_TOO_SHORT = "El texto es muy corto para ser una hoja de vida. Revisa el archivo.";
export const ERROR_TOO_LONG = "El texto es demasiado largo. Revisa que sea solo tu hoja de vida.";
