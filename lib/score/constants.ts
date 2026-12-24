// Every constant of the scoring module. "chosen" values are pinned by test/chosen.test.ts.
export const MODEL_ID = "us.amazon.nova-2-lite-v1:0"; // Bedrock inference profile; env BEDROCK_MODEL_ID overrides
export const DEFAULT_REGION = "us-east-2"; // env BEDROCK_REGION, then AWS_REGION, override
export const awsRegion = (): string => process.env.BEDROCK_REGION || process.env.AWS_REGION || DEFAULT_REGION; // of Bedrock and of the counters table
export const EMBED_MODEL_ID = "amazon.titan-embed-text-v2:0"; // the model that built data/vectors.bin
export const EMBED_DIMENSIONS = 512;
export const TOOL_NAME = "evaluate_cv";
export const TEMPERATURE = 0;
export const TOP_P = 1;
export const MAX_TOKENS = 3000; // chosen; the answer is about 550 tokens with reasoning off
export const TIMEOUT_MS = 20000; // chosen
export const MODEL_RUNS = 3; // 3 (majority)
export const MODEL_RETRIES = 2; // per vote, on an unusable answer or a timeout; one cap for both
export const RETRY_DELAY_MS = 500; // doubles per retry, with jitter
// The account may send 20 Nova calls a minute. A throttled call did not run: it waits about 1, 2, 4 and then 8 s, each with jitter, and is sent again up to this many times, while a call still fits in the time left.
export const THROTTLE_RETRIES = 8;
export const CALL_ROOM_MS = 5000; // a call takes 3 to 5 s
export const SCORE_DEADLINE_MS = 55000; // chosen: no attempt starts after this, and the last one is cut to the time left; worst case per score is about this
export const VOTE_STAGGER_MS = 400; // start of vote i = i x this, so three votes do not hit the quota together
export const VOTE_GRACE_MS = 10000; // chosen: once two votes are in, how long a slower one is waited for; a call takes 3 to 5 s
export const MAX_CHARS = 30000; // chosen
export const MIN_CHARS = 200; // after cleaning; a CV shorter than this is not scored
export const MAX_FINDINGS_PER_CRITERION = 12;
export const MAX_QUOTES_SHOWN = 3;
// The words of a languages line ("Native English. Intermediate Spanish."), lower case and without accents.
export const LANGUAGE_NAMES: readonly string[] = [
  "english", "spanish", "french", "german", "portuguese", "italian", "mandarin", "chinese", "japanese",
  "ingles", "espanol", "castellano", "frances", "aleman", "portugues", "italiano", "chino", "japones",
];
export const LANGUAGE_LEVELS: readonly string[] = [
  "native", "bilingual", "fluent", "advanced", "intermediate", "basic", "beginner", "level", "and",
  "nativo", "nativa", "bilingue", "fluido", "avanzado", "intermedio", "basico", "nivel", "y", "a1", "a2", "b1", "b2", "c1", "c2",
];
export const MAX_SPELLING_STRING_CHARS = 100; // the prompt asks for at most 60 characters; this is the slack before the answer is rejected
// Spelling level by verified error count; mirrors the level descriptions of criterion `spelling` in rubric/cv-score.yaml (0 / 1-3 / 4-8 / more than 8).
export const SPELLING_LEVEL_MAX_ERRORS: { key: string; upTo: number }[] = [
  { key: "sin_errores", upTo: 0 },
  { key: "pocos", upTo: 3 },
  { key: "varios", upTo: 8 },
  { key: "muchos", upTo: Infinity },
];
// Words valid both with and without the accent. A spelling "error" whose quote is one of these is dropped as a false alarm: both forms are correct Spanish and the model often picks the wrong one for the sentence. The cost: a real slip such as `mas` for `más` is not counted.
export const DIACRITIC_WORDS: readonly string[] = [
  "sé", "se", "más", "mas", "aún", "aun", "qué", "que", "cómo", "como", "él", "el", "sí", "si", "tú", "tu", "mí", "mi", "té", "te", "dé", "de",
  "sólo", "solo", "cuál", "cual", "quién", "quien", "dónde", "donde", "cuándo", "cuando", "cuánto", "cuanto", "éste", "este", "ése", "ese", "aquél", "aquel",
];
// Words that are ALWAYS wrong without the accent (the unaccented form is not a Spanish word and not an English one): counted by code in every CV, whatever the model says. Never add a word that exists in both forms (esta, practico, publico, numero).
export const ALWAYS_ACCENTED: Readonly<Record<string, string>> = {
  analisis: "análisis", mercancia: "mercancía", tambien: "también", ademas: "además", telefono: "teléfono", pagina: "página", aqui: "aquí", tecnico: "técnico",
  gestion: "gestión", informacion: "información", administracion: "administración", atencion: "atención", relacion: "relación", comunicacion: "comunicación",
  organizacion: "organización", produccion: "producción", operacion: "operación", educacion: "educación", facturacion: "facturación", capacitacion: "capacitación",
  direccion: "dirección", solucion: "solución", evaluacion: "evaluación", coordinacion: "coordinación", ejecucion: "ejecución",
  contratacion: "contratación", planeacion: "planeación", investigacion: "investigación", negociacion: "negociación",
};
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
  // the headings below only end the section before them
  courses: ["Cursos", "Certificaciones", "Certificados", "Diplomados", "Formación complementaria"],
  achievements: ["Reconocimientos", "Premios"],
  references: ["Referencias laborales", "Referencias personales"],
  other: ["Proyectos", "Proyectos personales", "Proyectos académicos", "Publicaciones", "Voluntariado", "Intereses"],
}; // list chosen
// English heading names. One shared heading index reads both lists: no heading word means a different section in the other language.
export const SECTION_ALIASES_EN: Partial<Record<SectionId, string[]>> = {
  summary: ["Professional Summary", "Career Summary", "Executive Summary", "Objective", "Career Objective", "About me", "About"],
  experience: ["Professional Experience", "Work History", "Employment History", "Employment", "Relevant Experience", "Career History"],
  education: ["Academic Background", "Education and Training", "Academic Qualifications", "Studies"],
  skills: ["Technical Skills", "Key Skills", "Core Skills", "Core Competencies", "Competencies", "Skills and Tools"],
  languages: ["Languages"],
  courses: ["Courses and Certifications", "Certifications", "Courses"],
  achievements: ["Achievements", "Accomplishments", "Awards", "Honors and Awards"],
  references: ["References"],
  other: ["Additional Information", "Projects", "Personal Projects", "Publications", "Volunteering", "Volunteer Experience", "Interests"],
};

export const MAX_HEADING_WORDS = 6; // chosen

// Pages allowed by years of experience (es-co). Years are inclusive upper bounds.
export const MAX_PAGES_TIERS: { upTo: number; pages: number }[] = [
  { upTo: 3, pages: 1 },
  { upTo: 10, pages: 2 },
  { upTo: Infinity, pages: 3 },
];

export const YEAR_SOURCE = "\\b(19[5-9]\\d|20\\d\\d)\\b"; // range chosen
// "Present" counts only as the end of a range: a year, a range mark (or none before "to date" / "a la fecha"), then the word. "Desde 2012" counts when it stands alone or after a mark and ends the line. Matched on folded, lower-case text.
export const OPEN_END_SOURCE =
  "\\b(?:19[5-9]\\d|20\\d\\d)(?:\\s*[-–—]+\\s*(?:(?:a|hasta)\\s+)?|\\s+(?:to|until|a|hasta|al)\\s+)(?:(?:la|el)\\s+)?(?:actualidad|actualmente|actual|presente|present|currently|current|today|hoy|now|to date|a la fecha|fecha)\\b|\\b(?:19[5-9]\\d|20\\d\\d)\\s+(?:to date|a la fecha)\\b" +
  "|(?:^|[-–—,;:|(•·]\\s*)(?:desde|since)\\s+(?:[a-z]+\\.?\\s+(?:de\\s+)?|\\d{1,2}[/.-])?(?:19[5-9]\\d|20\\d\\d)[\\s.)]*$";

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

// Odd characters (ranges chosen). The bullets ▪ ○ ● ◦ of word processors are not odd.
export const ODD_ALWAYS_SOURCE = "\\uFFFD|\\p{Co}";
export const ODD_ICON_CLASS = "(?![\\u25AA\\u25CB\\u25CF\\u25E6])[\\u2600-\\u27BF\\u{1F300}-\\u{1FAFF}\\u25A0-\\u25FF\\uF0B7]";

export const TAG_EMAIL = "[CORREO]";
export const TAG_PHONE = "[TELÉFONO]";

// Excluded personal data, English (US/UK conventions). A photo cannot be seen in the extracted text, so it is not checked.
export const EXCLUDED_PATTERNS_EN: Record<string, string[]> = {
  age: ["\\bage\\s*:", "\\b\\d{2}\\s+years?\\s+old\\b"],
  birth_date: ["date\\s+of\\s+birth", "\\bd\\.?o\\.?b\\.?\\s*:", "\\bborn\\s+(on|in)\\b"],
  marital_status: ["marital\\s+status", "\\b(married|divorced|widowed)\\b"],
  full_address: ["(?:^|[,:;|(]\\s*|\\b(?:at|address)\\s+)\\d{1,5}[abc]?\\s+(?:[a-z.]+\\s+){1,3}(?:street|avenue|ave|road|boulevard|blvd)\\b",
    // inside a line of contact data ("ana@example.com · 12 Baker Street, London"), but not "- 5 projects on road safety" or "- 12 mile coastal road"
    "\\S\\s+[·•|–-]\\s+\\d{1,5}[abc]?\\s+(?:(?!(?:on|of|in|for|at|to|and|with|per|km|miles?|lanes?)\\s)[a-z.]+\\s+){1,3}(?:street|avenue|ave|road|boulevard|blvd)\\b\\.?(?=\\s*(?:$|[,·•|–-]))", "(?:\\b(?:apt|apartment)|(?:^|[,;|]\\s*)suite)\\.?\\s*#?\\d+"],
};

// Fixed list of words that are always misspelt as written on the left (never a word valid in some English): counted by code in every English CV, like ALWAYS_ACCENTED in Spanish.
export const ALWAYS_MISSPELLED_EN: Readonly<Record<string, string>> = {
  recieve: "receive", recieved: "received", seperate: "separate", seperated: "separated", definately: "definitely", occured: "occurred", occurence: "occurrence",
  accomodate: "accommodate", accomodation: "accommodation", managment: "management", enviroment: "environment", responsability: "responsibility",
  succesful: "successful", succesfully: "successfully", sucessful: "successful", sucess: "success", wich: "which", teh: "the", adress: "address",
  beleive: "believe", begining: "beginning", comission: "commission", committment: "commitment", existance: "existence", experiance: "experience",
  goverment: "government", independant: "independent", knowlege: "knowledge", maintainance: "maintenance", neccessary: "necessary", occassion: "occasion",
  persistant: "persistent", posession: "possession", publically: "publicly", refered: "referred", relevent: "relevant", tommorow: "tomorrow",
  acheive: "achieve", acheived: "achieved", acheivement: "achievement", achievment: "achievement", developement: "development", improvment: "improvement",
  analize: "analyze", reponsible: "responsible", resposible: "responsible", coordinater: "coordinator", presention: "presentation", analysys: "analysis", analisys: "analysis",
};

// Tell list, English phrase rules (ids en-nnn).
export const STOCK_PHRASES_EN: { id: string; phrase: string }[] = [
  { id: "en-001", phrase: "team player" },
  { id: "en-002", phrase: "hard worker" },
  { id: "en-003", phrase: "works well under pressure" },
  { id: "en-004", phrase: "detail-oriented" },
  { id: "en-005", phrase: "results-driven" },
  { id: "en-006", phrase: "self-motivated" },
  { id: "en-007", phrase: "fast learner" },
  { id: "en-008", phrase: "go-getter" },
  { id: "en-009", phrase: "think outside the box" },
  { id: "en-010", phrase: "proven track record" },
  { id: "en-011", phrase: "excellent communication skills" },
  { id: "en-012", phrase: "passionate about" },
  { id: "en-013", phrase: "highly motivated" },
  { id: "en-014", phrase: "in a dynamic environment" },
  { id: "en-015", phrase: "synergy" },
  { id: "en-016", phrase: "strong work ethic" },
  { id: "en-017", phrase: "extensive experience" },
  { id: "en-018", phrase: "references available upon request" },
  { id: "en-019", phrase: "hope this message finds you well" },
  { id: "en-020", phrase: "to whom it may concern" },
];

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
export const ERROR_EMPTY = "Pega el texto de tu hoja de vida para calcular el puntaje.";
export const ERROR_TYPE = "Envía el texto de la hoja de vida como texto plano.";
export const ERROR_TOO_SHORT = "El texto es muy corto para ser una hoja de vida. Revisa el archivo.";
export const ERROR_LANG = "Solo calificamos hojas de vida escritas en español o en inglés. / We score CVs written in Spanish or English.";
export const ERROR_TOO_LONG = "El texto es demasiado largo. Revisa que sea solo tu hoja de vida.";
