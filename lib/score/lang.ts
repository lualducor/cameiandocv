// Language of a CV, decided by code with no model call: count common function words of each language.
export type CvLang = "es" | "en";
export const CV_LANGS: readonly CvLang[] = ["es", "en"];

// Function words that belong to one language only ("a", "no", "me", "he", "as" are left out: valid in both).
const ES = new Set(("de la el en y los las del que con por para un una unos unas se su sus al como más es fue son lo o sobre entre desde hasta también durante " +
  "mi mis yo soy tengo años ha sido está están pero sin muy cada").split(" "));
const EN = new Set(("the and of to in with for on at by from that this these those is are was were be been has have had as or an it its their our my " +
  "which who where while during across over into than then also not but more most within using led i am every any all each do will about you your we always").split(" "));
// Words and endings that mark Portuguese (it shares de, que, para, com... with Spanish): a text that holds several is not Spanish.
const PT = new Set("não uma são você também dos das nos nas muito está sua seu pelo pela têm foi às".split(" "));
const PT_SUFFIX = /(?:ção|ções|ões|ão)$/u;

export const MIN_LANG_WORDS = 12; // function words of the winning language needed before a verdict
export const LANG_RATIO = 3; // the winner needs at least this many times the hits of the other language

export interface LangCounts { es: number; en: number; pt: number }

export function countLang(text: string): LangCounts {
  const c: LangCounts = { es: 0, en: 0, pt: 0 };
  for (const m of text.toLowerCase().matchAll(/\p{L}+/gu)) {
    const w = m[0];
    if (ES.has(w)) c.es++;
    if (EN.has(w)) c.en++;
    if (PT.has(w) || (w.length > 4 && PT_SUFFIX.test(w))) c.pt++;
  }
  return c;
}

// Terse CVs (bullets of nouns and verbs) hold few function words. For those, words that only a CV uses and the accented letters of Spanish add to the count.
const ES_TERMS = new Set(("experiencia habilidades educación formación resumen ingeniero ingeniera desarrollador desarrolladora analista practicante universidad título tecnólogo profesional " +
  "certificaciones idiomas inglés español equipo proyecto proyectos clientes ventas reportes tableros mensuales semanales años año meses responsable trabajé usando " +
  "lideré gestioné desarrollé diseñé implementé mejoré reduje aumenté entregué creé lancé capacité analicé coordiné logré construí").split(" "));
const EN_TERMS = new Set(("experience skills education summary engineer developer analyst intern internship university degree bachelor bsc msc mba certifications languages english " +
  "team project projects customers sales reports dashboards weekly monthly annual years year months responsible worked using across " +
  "built led managed developed designed implemented improved reduced increased delivered created launched trained analyzed analysed automated coordinated achieved").split(" "));
const ES_ACCENT = /[ñáíóú¿¡]/u;
export const MIN_TERSE_WORDS = 25; // words of any kind before the terse check applies
export const MIN_TERSE_HITS = 6; // function words, CV terms and Spanish accents of the winner
function terseLang(text: string, c: LangCounts): CvLang | null {
  let words = 0, es = c.es, en = c.en, xes = 0, xen = 0; // xes, xen: hits that are not function words
  for (const m of text.toLowerCase().matchAll(/\p{L}+/gu)) {
    words++;
    if (ES_TERMS.has(m[0])) { es++; xes++; }
    if (EN_TERMS.has(m[0])) { en++; xen++; }
    if (ES_ACCENT.test(m[0]) && !ES_TERMS.has(m[0]) && !ES.has(m[0])) { es++; xes++; }
  }
  const [win, lose]: [CvLang, CvLang] = es >= en ? ["es", "en"] : ["en", "es"];
  const hits = { es, en }, extra = { es: xes, en: xen };
  // function words alone never decide (a French CV holds de, en, que): the CV terms and accents must carry at least half
  if (words < MIN_TERSE_WORDS || hits[win] < MIN_TERSE_HITS || hits[win] < LANG_RATIO * hits[lose] || extra[win] < MIN_TERSE_HITS / 2 || extra[lose] * LANG_RATIO > extra[win]) return null;
  if (c.pt >= 3) return null; // Portuguese
  return win;
}

/** `es` or `en` when one language clearly wins; null for too short, mixed or another language. Never calls a model. */
export function detectLang(text: string): CvLang | null {
  const c = countLang(text);
  const [win, lose]: [CvLang, CvLang] = c.es >= c.en ? ["es", "en"] : ["en", "es"];
  if (c[win] >= MIN_LANG_WORDS && c[win] >= LANG_RATIO * c[lose]) {
    if (win === "es" && c.pt >= Math.max(3, c.es * 0.1)) return null; // Portuguese
    return win;
  }
  // Too few function words only (not a mix of both languages): a terse CV gets a second look.
  return c[win] < MIN_LANG_WORDS && c[win] >= LANG_RATIO * c[lose] ? terseLang(text, c) : null;
}
