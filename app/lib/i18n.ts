// Every word of the interface, in one place. Result text (names, summaries, fixes) comes from the API and is not here.
export type Lang = "en" | "es";
export const LANGS: Lang[] = ["en", "es"];
export const DEFAULT_LANG: Lang = "en";
export const LANG_KEY = "cameiandocv-lang";
export const REPO_URL = "https://github.com/lualducor/cameiandocv";

type Row = { id: string; name: string; desc: string; max: number };
type Step = { h: string; p: string };

const en = {
  htmlLang: "en",
  title: "cameiandocv",
  description: "A free score from 0 to 100 for a CV written in Spanish or English, with corrections on your own sentences.",
  skip: "Skip to content",
  nav: { measure: "What we measure", code: "Code", lang: "Language" },
  hero: {
    title: "How strong is your CV?",
    lead: "A score from 0 to 100 and corrections on your own sentences. Works on CVs written in Spanish or English; the corrections come in the language of your CV.",
    example: "See an example",
    upload: "Upload my CV",
    meta: "Free, no account · PDF or DOCX up to 2 MB · one analysis per hour",
    sheetLabel: "A sample CV with its corrections marked",
    outOf: "of 100",
  },
  how: {
    title: "How it works",
    steps: [
      { h: "Upload your CV, as a PDF or DOCX", p: "Your browser extracts the text; the file is not sent. On the server, we remove the email addresses and phone numbers we recognise before the AI model reads the text. We do not keep your CV." },
      { h: "Get a score from 0 to 100", p: "Split across seven criteria, with a public rubric you can read before uploading anything." },
      { h: "Fix what costs you points", p: "Corrections quote your own sentences wherever they can. Start with the criterion where you can gain the most." },
    ] as Step[],
  },
  measure: {
    title: "What we measure",
    intro: "Seven criteria that add up to 100 points. Each segment of the bar is one criterion, as wide as the points it is worth.",
    barLabel: "One hundred points split across seven criteria",
    rows: [
      { id: "keywords", name: "Keywords", desc: "The terms of your role, inside sentences that back them up", max: 20 },
      { id: "ats_format", name: "Readable format", desc: "That a selection system can read your file", max: 20 },
      { id: "achievements", name: "Achievements", desc: "Results with a number or a scope, not only duties", max: 20 },
      { id: "specificity", name: "Own wording", desc: "Sentences only you could write, with no stock phrases", max: 15 },
      { id: "sections", name: "Sections", desc: "What is expected in Colombia, and nothing that is not", max: 10 },
      { id: "spelling", name: "Spelling and grammar", desc: "Every error, with its fix", max: 10 },
      { id: "length", name: "Length", desc: "The right length for your years of experience", max: 5 },
    ] as Row[],
    total: "Total",
    link: "Read the full rubric",
  },
  trust: {
    title: "Why trust the score",
    items: [
      { h: "The rubric is public", p: "The criteria, the points and the limits are in the repository for anyone to read." },
      { h: "Code counts, the AI reads", p: "Format, sections and length are computed by code. For the rest, the AI picks a level or lists errors, and the code keeps only the quotes found in your text. Points come from the public rubric." },
      { h: "Your file stays in your browser", p: "Only the text is sent. We remove the email addresses and phone numbers we recognise first; the rest, your name included, goes to an outside AI model to be read. We do not keep your CV." },
    ] as Step[],
  },
  footer: { left: "cameiando · camello + IA", right: "Open source, MIT license · Built on AWS Amplify" },
  result: {
    score: "Your score",
    outOf: "out of 100",
    verdict: { ready: "Ready to send", good: "Good base, with clear improvements", work: "Needs work before sending" },
    barNote: "Each segment is one criterion, as wide as the points it is worth",
    level: { full: "complete", good: "good", mid: "medium", low: "low" },
    stored: "This is the stored result for the sample CV. If you upload yours, it is analyzed live, once per hour.",
    langNote: (cv: "es" | "en") => `Corrections are written in the language of the CV (${cv === "es" ? "Spanish" : "English"})`,
    corrections: "Your corrections, in order",
    lead: "Start at the top: that is where you can gain the most points",
    done: (n: number, m: number) => `${n} of ${m} done`,
    gain: (n: number) => `you can gain ${n} ${n === 1 ? "point" : "points"}`,
    fine: "Already in good shape",
    print: "Print or save as PDF",
    again: "Analyze another CV",
    announce: (n: number, v: string) => `Your score: ${n} out of 100. ${v}.`,
    criteriaList: "Score by criterion",
  },
  states: {
    announce: { reading: "Reading your file.", scoring: "Analyzing your CV." },
    loading: {
      title: "Analyzing your CV",
      read: "We read your file in your browser",
      score: "Removing the emails and phones we recognise, then scoring the seven criteria",
      note: "Your file stays in your browser; only its text is sent.",
      slow: "This can take up to a minute.",
    },
    rate: {
      title: "You already ran an analysis this hour",
      body: (min: number | null) => `You can try again ${min === null ? "in about an hour" : `in ${min} ${min === 1 ? "minute" : "minutes"}`}. Meanwhile, see the example result.`,
    },
    unavailable: { title: "We could not analyze it now", body: "The analysis service did not respond. We do not store your text. Try again in a few minutes." },
    network: { title: "No connection to the server", body: "Check your internet and try again." },
    tooLarge: { title: "Your file is over 2 MB", body: "Save it as a PDF without images, or compress the photos, and upload it again." },
    unreadable: { title: "We could not read the text", body: "It looks like a scanned PDF. A selection system could not read it either. Export it from Word or Google Docs." },
    invalid: { title: "That file will not work", body: "Upload a PDF or DOCX of at most 2 MB." },
    language: { title: "We score CVs written in Spanish or English", body: "The text of that file is in another language, or it mixes two. Upload a CV written in Spanish or in English, or see the example." },
    server: { title: "We could not use that text" },
    retry: "Try again",
    another: "Choose another file",
    example: "See the example",
  },
};

export type Dict = typeof en;

const es: Dict = {
  htmlLang: "es-CO",
  title: "cameiandocv",
  description: "Un puntaje gratis de 0 a 100 para tu hoja de vida en español o en inglés, con correcciones sobre tus propias frases.",
  skip: "Saltar al contenido",
  nav: { measure: "Qué medimos", code: "Código", lang: "Idioma" },
  hero: {
    title: "¿Qué tan fuerte es tu hoja de vida?",
    lead: "Un puntaje de 0 a 100 y las correcciones sobre tus propias frases. Sirve para hojas de vida en español o en inglés; las correcciones llegan en el idioma de tu hoja de vida.",
    example: "Ver un ejemplo",
    upload: "Subir mi hoja de vida",
    meta: "Gratis y sin crear cuenta · PDF o DOCX hasta 2 MB · un análisis por hora",
    sheetLabel: "Una hoja de vida de ejemplo con sus correcciones marcadas",
    outOf: "de 100",
  },
  how: {
    title: "Cómo funciona",
    steps: [
      { h: "Sube tu hoja de vida, en PDF o DOCX", p: "Tu navegador extrae el texto; el archivo no se envía. En el servidor quitamos los correos y teléfonos que reconocemos antes de que el modelo de IA lea el texto. No guardamos tu hoja de vida." },
      { h: "Recibe tu puntaje de 0 a 100", p: "Repartido en siete criterios, con una rúbrica pública que puedes leer antes de subir nada." },
      { h: "Corrige lo que resta puntos", p: "Las correcciones citan tus propias frases cuando pueden. Empieza por el criterio donde más puedes ganar." },
    ],
  },
  measure: {
    title: "Qué medimos",
    intro: "Siete criterios que suman 100 puntos. Cada tramo de la barra es un criterio, tan ancho como los puntos que vale.",
    barLabel: "Cien puntos repartidos en siete criterios",
    rows: [
      { id: "keywords", name: "Palabras clave", desc: "Los términos de tu cargo, dentro de frases que los sustenten", max: 20 },
      { id: "ats_format", name: "Formato legible", desc: "Que un sistema de selección pueda leer tu archivo", max: 20 },
      { id: "achievements", name: "Logros", desc: "Resultados con cifra o alcance, no solo funciones", max: 20 },
      { id: "specificity", name: "Lenguaje propio", desc: "Frases que solo tú podrías escribir, sin frases de cajón", max: 15 },
      { id: "sections", name: "Secciones", desc: "Lo que se espera en Colombia, y nada de lo que sobra", max: 10 },
      { id: "spelling", name: "Ortografía y gramática", desc: "Cada error, con su corrección", max: 10 },
      { id: "length", name: "Extensión", desc: "El largo adecuado para tus años de experiencia", max: 5 },
    ],
    total: "Total",
    link: "Leer la rúbrica completa",
  },
  trust: {
    title: "Por qué confiar en el puntaje",
    items: [
      { h: "La rúbrica es pública", p: "Los criterios, los puntos y los límites están en el repositorio, a la vista de cualquiera." },
      { h: "El código cuenta, la IA lee", p: "El formato, las secciones y la extensión los calcula el código. En lo demás, la IA elige un nivel o lista errores, y el código conserva solo las citas que están en tu texto. Los puntos salen de la rúbrica pública." },
      { h: "Tu archivo no sale de tu navegador", p: "Solo se envía el texto. Primero quitamos los correos y teléfonos que reconocemos; el resto, tu nombre incluido, lo lee un modelo de IA externo. No guardamos tu hoja de vida." },
    ],
  },
  footer: { left: "cameiando · camello + IA", right: "Código abierto, licencia MIT · Construido sobre AWS Amplify" },
  result: {
    score: "Tu puntaje",
    outOf: "de 100",
    verdict: { ready: "Lista para enviar", good: "Buena base, con mejoras claras", work: "Necesita trabajo antes de enviarla" },
    barNote: "Cada tramo es un criterio, tan ancho como los puntos que vale",
    level: { full: "completo", good: "bien", mid: "medio", low: "bajo" },
    stored: "Este es el resultado guardado de la hoja de vida de ejemplo. Si subes la tuya, se analiza en vivo, una vez por hora.",
    langNote: (cv) => `Las correcciones están escritas en el idioma de la hoja de vida (${cv === "es" ? "español" : "inglés"})`,
    corrections: "Tus correcciones, en orden",
    lead: "Empieza por arriba: es donde más puntos puedes ganar",
    done: (n, m) => `${n} de ${m} hechas`,
    gain: (n) => `puedes ganar ${n} ${n === 1 ? "punto" : "puntos"}`,
    fine: "Lo que ya está bien",
    print: "Imprimir o guardar como PDF",
    again: "Analizar otra hoja de vida",
    announce: (n, v) => `Tu puntaje: ${n} de 100. ${v}.`,
    criteriaList: "Puntaje por criterio",
  },
  states: {
    announce: { reading: "Leyendo tu archivo.", scoring: "Analizando tu hoja de vida." },
    loading: {
      title: "Analizando tu hoja de vida",
      read: "Leímos tu archivo en tu navegador",
      score: "Quitando los correos y teléfonos que reconocemos, y calificando los siete criterios",
      note: "Tu archivo no sale de tu navegador; solo se envía su texto.",
      slow: "Esto puede tardar hasta un minuto.",
    },
    rate: {
      title: "Ya hiciste un análisis esta hora",
      body: (min) => `Puedes volver a intentarlo ${min === null ? "en cerca de una hora" : `en ${min} ${min === 1 ? "minuto" : "minutos"}`}. Mientras tanto, mira el resultado de ejemplo.`,
    },
    unavailable: { title: "No pudimos analizarla ahora", body: "El servicio de análisis no respondió. No guardamos tu texto. Intenta en unos minutos." },
    network: { title: "No hay conexión con el servidor", body: "Revisa tu internet e inténtalo de nuevo." },
    tooLarge: { title: "Tu archivo pesa más de 2 MB", body: "Guárdalo como PDF sin imágenes, o comprime las fotos, y súbelo otra vez." },
    unreadable: { title: "No pudimos leer el texto", body: "Parece un PDF escaneado. Un sistema de selección tampoco podrá leerlo. Expórtalo desde Word o Google Docs." },
    invalid: { title: "Ese archivo no sirve", body: "Sube un PDF o DOCX de máximo 2 MB." },
    language: { title: "Calificamos hojas de vida escritas en español o en inglés", body: "El texto de ese archivo está en otro idioma, o mezcla dos. Sube una hoja de vida escrita en español o en inglés, o mira el ejemplo." },
    server: { title: "No pudimos usar ese texto" },
    retry: "Intentar de nuevo",
    another: "Elegir otro archivo",
    example: "Ver el ejemplo",
  },
};

export const DICT: Record<Lang, Dict> = { en, es };
