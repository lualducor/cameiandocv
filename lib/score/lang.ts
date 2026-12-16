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

/** `es` or `en` when one language clearly wins; null for too short, mixed or another language. Never calls a model. */
export function detectLang(text: string): CvLang | null {
  const c = countLang(text);
  const [win, lose]: [CvLang, CvLang] = c.es >= c.en ? ["es", "en"] : ["en", "es"];
  if (c[win] < MIN_LANG_WORDS || c[win] < LANG_RATIO * c[lose]) return null;
  if (win === "es" && c.pt >= Math.max(3, c.es * 0.1)) return null; // Portuguese
  return win;
}
