import {
  EXCLUDED_PATTERNS, EXCLUDED_PATTERNS_EN, MAX_PAGES_TIERS, MIN_WORDS, ODD_ALWAYS_SOURCE, ODD_ICON_CLASS, STOCK_PHRASES, STOCK_PHRASES_EN, TAG_EMAIL, WORDS_PER_PAGE,
} from "./constants.ts";
import type { CvLang } from "./lang.ts";
import { criterion, deductionPoints } from "./rubric.ts";
import {
  EMAIL_RE, MOBILE_RE, experienceYears, hasOpenEnd, lines, rangeEnds, sectionLines, termKey,
} from "./text.ts";

export interface Scored {
  deductions: string[];
  points: number;
}

export interface StockFinding {
  id: string;
  phrase: string;
  line: number;
}

export interface CodeResult {
  words: number;
  pages: number;
  experienceYears: number | null;
  ats_format: Scored;
  sections: Scored;
  length: Scored;
  stock: { findings: StockFinding[]; points: number };
}

/** max(0, code_points - sum of the deductions that fired). */
export function pointsFor(id: string, fired: string[]): number {
  const lost = fired.reduce((n, key) => n + deductionPoints(id, key), 0);
  return Math.max(0, criterion(id).code_points - lost);
}

const ODD_ALWAYS = new RegExp(ODD_ALWAYS_SOURCE, "u");
const ODD_ICON = new RegExp(`^${ODD_ICON_CLASS}|(?<=\\s)${ODD_ICON_CLASS}(?=\\s|$)`, "u");

export function hasOddCharacters(text: string): boolean {
  return ODD_ALWAYS.test(text) || lines(text).some((l) => ODD_ICON.test(l));
}

// The masked number of an identity card ("C.C.", "cédula", "documento de identidad", "identificación") is not a phone.
const PHONE_TAG_RE = /(?<!\b(?:c\.?\s?c\.?|c[eé]dula(?:\s+de\s+(?:ciudadan|extranjer)[ií]a)?|documento\s+de\s+identidad|identificaci[oó]n)[\s:.#°º]{0,3}(?:(?:n[uú]mero|nro|no|n)[\s:.#°º]{0,3})?)\[TELÉFONO\]/iu;

export function atsFormat(text: string): Scored {
  const deductions: string[] = [];
  if (!text.includes(TAG_EMAIL) && !EMAIL_RE.test(text)) deductions.push("no_email");
  if (!PHONE_TAG_RE.test(text) && !MOBILE_RE.test(text)) deductions.push("no_phone");
  if (hasOddCharacters(text)) deductions.push("odd_characters");
  return { deductions, points: pointsFor("ats_format", deductions) };
}

const EXCLUDED: Record<CvLang, RegExp[]> = {
  es: Object.values(EXCLUDED_PATTERNS).flat().map((s) => new RegExp(s, "iu")),
  en: Object.values(EXCLUDED_PATTERNS_EN).flat().map((s) => new RegExp(s, "iu")),
};

export function hasExcludedData(all: string[], lang: CvLang = "es"): boolean {
  return all.some((l) => l && EXCLUDED[lang].some((re) => re.test(l)));
}

export function isReverseOrder(all: string[], now: number): boolean {
  const values: number[] = [];
  for (const l of sectionLines(all, "experience").lines) {
    const ends = rangeEnds(l); // a year alone may be a standard, an award or a number of clients
    if (hasOpenEnd(l)) ends.push(now);
    if (ends.length) values.push(Math.max(...ends));
  }
  return !values.some((v, i) => values.slice(0, i).some((earlier) => v > earlier));
}

export function sections(all: string[], lang: CvLang = "es", now = new Date().getFullYear()): Scored {
  const deductions: string[] = [];
  const need: [string, "experience" | "education" | "skills" | "summary"][] = [
    ["no_experience", "experience"], ["no_education", "education"], ["no_skills", "skills"], ["no_summary", "summary"],
  ];
  for (const [key, id] of need) if (!sectionLines(all, id).found) deductions.push(key);
  if (!isReverseOrder(all, now)) deductions.push("not_reverse_order");
  if (hasExcludedData(all, lang)) deductions.push("excluded_data");
  return { deductions, points: pointsFor("sections", deductions) };
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export function maxPages(years: number | null): number {
  if (years === null) return MAX_PAGES_TIERS[0].pages;
  return (MAX_PAGES_TIERS.find((t) => years <= t.upTo) as { pages: number }).pages;
}

export function length(text: string, years: number | null): Scored & { words: number; pages: number } {
  const words = wordCount(text);
  const pages = Math.max(1, Math.ceil(words / WORDS_PER_PAGE));
  const over = pages - maxPages(years);
  const deductions: string[] = [];
  if (words < MIN_WORDS) deductions.push("too_short");
  if (over >= 2) deductions.push("two_pages_over");
  else if (over === 1) deductions.push("one_page_over");
  return { words, pages, deductions, points: pointsFor("length", deductions) };
}

// Stop words stay in both keys: the whole phrase must match, never a lone content word.
// "proactivo" and "proactiva" are one word: a final o/a/os/as is dropped from words of 4 letters or more, on both sides.
const genderless = (key: string[]) =>
  key.map((t) => (/^un[oa]?s?$/.test(t) ? "un" : t.length > 3 ? t.replace(/(?:os|as|o|a)$/, "") : t));
const STOCK_KEYS: Record<CvLang, { id: string; phrase: string; key: string[] }[]> = {
  es: STOCK_PHRASES.map((s) => ({ ...s, key: genderless(termKey(s.phrase, true)) })),
  en: STOCK_PHRASES_EN.map((s) => ({ ...s, key: termKey(s.phrase, true) })), // English has no gender endings to fold
};

function hasRun(hay: string[], needle: string[]): boolean {
  if (needle.length === 0) return false;
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((t, j) => hay[i + j] === t)) return true;
  }
  return false;
}

export function stockFindings(all: string[], lang: CvLang = "es"): StockFinding[] {
  const out: StockFinding[] = [];
  all.forEach((l, line) => {
    if (!l) return;
    const key = lang === "es" ? genderless(termKey(l, true)) : termKey(l, true);
    for (const s of STOCK_KEYS[lang]) if (hasRun(key, s.key)) out.push({ id: s.id, phrase: s.phrase, line });
  });
  return out;
}

export function stockPoints(n: number): number {
  return Math.max(0, criterion("specificity").code_points - n * deductionPoints("specificity", "stock_phrase"));
}

export function codeCriteria(text: string, lang: CvLang = "es", now = new Date().getFullYear()): CodeResult {
  const all = lines(text);
  const years = experienceYears(all, now);
  const len = length(text, years);
  const findings = stockFindings(all, lang);
  return {
    words: len.words,
    pages: len.pages,
    experienceYears: years,
    ats_format: atsFormat(text),
    sections: sections(all, lang, now),
    length: { deductions: len.deductions, points: len.points },
    stock: { findings, points: stockPoints(findings.length) },
  };
}
