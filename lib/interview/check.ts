import { MAX_QUESTION_CHARS, MIN_QUESTION_CHARS } from "./constants.ts";
import type { QuestionType } from "./constants.ts";
import { countLang } from "../score/lang.ts";
import type { CvLang } from "../score/lang.ts";
import { carriesContact } from "../score/text.ts";

// A question that asks for a story of the past. Only the STAR question may.
const PAST_EN = /\b(tell (me|us) about a (time|situation|moment)|describe a (time|situation|moment|experience)|give (me|us) an example|walk me through a (time|situation)|think of a time|recall a time|share an experience|a time (when|that|you)|when have you|have you ever|in the past|last time you)\b/i;
const PAST_ES = /\b(cu[eé]ntame|cu[eé]ntanos|h[aá]blame|descr[ií]beme|descr[ií]benos|descr[ií]be|dame un ejemplo|recuerda|piensa en|comparte)\b[^.?!]{0,40}\b(una vez|un momento|una situaci[oó]n|una experiencia|un caso|un ejemplo)|\balguna vez\b|\bcu[aá]ndo (fue|has|ha)\b|\ben el pasado\b|\buna vez\b/i;

// shortcut: only quoted terms are ignored; an unquoted English skill name in a Spanish question still counts as English words. Upgrade to a term list from the CV if real questions fail on it.
const QUOTED = /«[^»]*»|“[^”]*”|"[^"]*"|'[^']*'/g;

export const asksPastStory = (q: string): boolean => PAST_EN.test(q) || PAST_ES.test(q);

/** The code check of one question: length, no second language, and a past story only for the STAR type. Returns the reason, or null when it passes. */
export function checkQuestion(q: unknown, type: QuestionType, lang: CvLang): string | null {
  if (typeof q !== "string") return "shape";
  const t = q.trim();
  if (t.length < MIN_QUESTION_CHARS || t.length > MAX_QUESTION_CHARS) return "length";
  if (carriesContact(t)) return "contact";
  const c = countLang(t.replace(QUOTED, " ")); // a quoted CV or posting term in the other language does not count
  const other = lang === "es" ? c.en : c.es, own = lang === "es" ? c.es : c.en;
  if (other >= 3 && other >= 2 * own) return "language";
  if (type !== "star" && asksPastStory(t)) return "past_story";
  if (garbled(t, lang)) return "garbled";
  return null;
}

/** shortcut: a cheap sanity check, not a dictionary; it catches a missing opening "¿" in Spanish, letters outside Latin, impossible letter runs and odd symbols, not every misspelt word. Upgrade with a word list if real garble still slips through. */
export function garbled(q: string, lang: CvLang): boolean {
  if (lang === "es" && q.includes("?") && !q.includes("¿")) return true;
  return q.split(/\s+/).some((w) => /(\p{L})\1\1/iu.test(w) || /[bcdfghjklmnñpqrstvwxz]{6,}/i.test(w)
    || /[^\p{L}\p{N}¿?¡!.,;:'’‘"“”«»()%/&+#–—…-]/u.test(w) || /(?![A-Za-z\u00C0-\u017F])\p{L}/u.test(w));
}
