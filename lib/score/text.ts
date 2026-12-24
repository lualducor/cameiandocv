import {
  MAX_HEADING_WORDS, OPEN_END_SOURCE, SECTION_ALIASES, SECTION_ALIASES_EN, SECTION_HEADINGS, STOP_WORDS, TAG_EMAIL, TAG_PHONE, YEAR_SOURCE,
} from "./constants.ts";
import type { SectionId } from "./constants.ts";

// The lookbehinds start a match only at the beginning of a run, so a long run is scanned once, not once per position.
export const EMAIL_RE = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
// Separators between groups are any space, hyphen or dash (\p{Zs}, \p{Pd}, the minus sign): Word and PDF files carry them.
// Mobile: 10 digits starting with 3, optional +57, separators between groups.
export const MOBILE_RE = /(?<![\p{N}.,])(?:\+57[\p{Zs}.\p{Pd}\u2212]*)?3\d{2}[\p{Zs}.\p{Pd}\u2212]?\d{3}[\p{Zs}.\p{Pd}\u2212]?\d{4}(?!\p{N})/u;
// UK numbers, any grouping: 020 7946 0958, 07700 900123, 0161-496-0123, 07700900123 (10 or 11 digits starting with 0).
export const UK_PHONE_RE = /(?<![\p{N}.,])0\d{2,4}[\p{Zs}.\p{Pd}\u2212]?\d{3,4}[\p{Zs}.\p{Pd}\u2212]?\d{3,4}(?!\p{N})/u;
// A short area or country code in parentheses, then 7 digits: (415) 555-0132, (601) 234 5678, (1) 234 5678.
export const PAREN_PHONE_RE = /(?<![\p{N}.,])\(\d{1,4}\)[\p{Zs}.\p{Pd}\u2212]?\d{3}[\p{Zs}.\p{Pd}\u2212]?\d{2}[\p{Zs}.\p{Pd}\u2212]?\d{2}(?!\p{N})/u;
// International or US style number (English CVs): a "+" country code, "(+57) 1 2345678", or three groups with separators, 10 to 12 digits in all.
export const INTL_PHONE_RE = /(?<![\p{N}.,])(?:\+\d{1,3}[\p{Zs}.\p{Pd}\u2212]?\(?\d{1,4}\)?(?:[\p{Zs}.\p{Pd}\u2212]?\d{2,4}){2,3}|\(\+\d{1,3}\)[\p{Zs}.\p{Pd}\u2212]?\d(?:[\p{Zs}.\p{Pd}\u2212]?\d){6,11}|\(?\d{3}\)?[\p{Zs}.\p{Pd}\u2212]\d{3}[\p{Zs}.\p{Pd}\u2212]\d{4})(?!\p{N})/u;
// Anything number-like after a label (tel, teléfono, celular, móvil, whatsapp, phone, mobile, cell): 7 to 15 digits, any grouping or country code.
const LABELLED_PHONE_RE =
  /\b(tel[eé]fono|telephone|contacto|contact|llamar|phone|mobile|call|cell|tel|celular|cel|m[oó]vil|whatsapp|fijo|ph|[mt](?=:))\b([^\n\d(+]{0,6})([+(]{0,2}\d[\d\p{Zs}()\p{Pd}\u2212.]{4,22}\d)(?!\p{N})/giu;
// Any run of 9 to 15 digits, grouped by at most two spaces, dots, hyphens or parentheses in a row, with or without "+". Skipped in phoneShape() when it is money, a date or a year range.
const SHAPE_PHONE_RE = /(?<!\p{N})(?<!\d[.,])\+?\(?\d(?:[\p{Zs}.\p{Pd}\u2212()]{0,2}\d){8,14}\)?(?!\p{N}|[.,]\d)/gu;
const MONEY_BEFORE_RE = /(?:[$€£¥]|\b(?:usd|cop|eur|mxn|gbp)\$?)\s*$/i;
const MONEY_AFTER_RE = /^\s*(?:%|usd\b|cop\b|eur\b|mxn\b|gbp\b|pesos|d[oó]lares|dollars|euros)/i;
const YEAR_RANGE_RE = /^(?:19|20)\d\d[\p{Zs}.\p{Pd}\u2212]+(?:19|20)\d\d$/u;
// Salaries: one or more amounts in millions ("1.750.905", "1'750.905 - 2.000.000"), perhaps with the weekly hours that follow, "(44".
const AMOUNTS_RE = /^\d{1,3}(?:[.,']\d{3}){2}(?:[\p{Zs}\p{Pd}\u2212]{1,3}\d{1,3}(?:[.,']\d{3}){2})*(?:\p{Zs}\(\d{1,2})?$/u;
const CURRENCY_BEFORE_RE = /(?:\$|\bcop)[^\S\n]*$/i;
const CURRENCY_AFTER_RE = /^[^\S\n]*(?:cop\b|pesos\b|smm?lv\b)/i;
const SALARY_BEFORE_RE = /\b(?:salario|sueldo|salary)(?:[^\S\n]+(?:base|b[aá]sico|fijo|mensual))*[^\S\n]*:?[^\S\n]*$/i;
// Labels that are also ordinary words ("Salario fijo", "call center"); after "tel", "cel" or "phone" a number is always a phone.
const LOOSE_LABEL_RE = /^(?:fijo|contacto?|call)$/i;

function isSalary(run: string, before: string, after: string): boolean {
  if (CURRENCY_BEFORE_RE.test(before) && /^\d{7,9}$/.test(run)) return true; // $1750905
  return AMOUNTS_RE.test(run) && (CURRENCY_BEFORE_RE.test(before) || CURRENCY_AFTER_RE.test(after) || SALARY_BEFORE_RE.test(before));
}

// What a PDF cuts at a line end: a gap is up to three line ends (LibreOffice leaves an empty line at each one).
const GAP = "[^\\S\\n]{0,3}(?:\\n[^\\S\\n]{0,3}){1,3}";
const W = "[\\p{L}\\p{N}._%+-]", D = "[\\p{L}\\p{N}-]";
// "ana@e" / "xampl" / "e.com": a domain with no dot yet goes on until the line that has it
const DOMAIN_CUT_RE = new RegExp(`(${W}@${D}{0,63})${GAP}((?:[\\p{Ll}\\p{N}-]{1,63}${GAP}){0,2})(?=${D}{0,63}\\.\\p{L}{2,})`, "gu");
// "ana@example" / ".com", "ana@example." / "com", "ana@example.c" / "om"
const ENDING_CUT_RE = new RegExp(`(${W}@${D}{1,63}(?:\\.${D}{1,63}){0,2})${GAP}(?=\\.\\p{Ll}{2})|(${W}@${D}{1,63}\\.\\p{L}?)${GAP}(?=\\p{L}{1,4}(?![\\p{L}\\p{N}]))`, "gu");
// "ana" / "@example.com", "ana" / ".prueba@example.com": the next line cannot start an address. Any other long ending is a handle: "Instagram" / "@ana.disena"
const NAME_CUT_RE = new RegExp(`(?<!${W})(${W}{1,64})${GAP}(?=(?:\\.${W}{0,64})?@(?:${D}{1,63}\\.){1,3}(?:\\p{L}{2,3}|info|email|tech|online|store|cloud|site|shop)(?![\\p{L}\\p{N}]))`, "gu");
// "ana.prue" / "ba@example.com": only a lower-case piece with a dot, hyphen or underscore, alone on its line or after a label, looks like half a name
const HALF_NAME_RE = new RegExp(`(^|[:|][^\\S\\n]?)(\\p{Ll}[\\p{L}\\p{N}]{0,40}[._-]${W}{0,64})${GAP}(?=${W}{1,64}@${D}{1,63}\\.\\p{L}{2})`, "gmu");
const NOT_HALF_NAME_RE = /^www\.|\.(?:com|co|net|org|io|dev|me|js|py|app|design|site|online)$/;
const PHONE_CUT_RE = new RegExp(`(?<![\\p{L}\\p{N}.,])([+(]{0,2}\\d[\\d\\p{Zs}().\\p{Pd}\\u2212]{0,18})${GAP}(?=(\\(?\\d[\\d\\p{Zs}().\\p{Pd}\\u2212]{0,18})(?![\\p{L}\\p{N}]))`, "gu");
const PHONE_LABEL_RE = /\b(?:tel[eé]fono|telephone|phone|mobile|cell|tel|celular|cel|m[oó]vil|whatsapp)\b[^\n\d(+]{0,6}$/i;
const YEAR_AT_RE = /(?:^|\D)(?:19|20)\d\d(?:\D|$)/;
const isWhole = (re: RegExp, s: string) => re.exec(s)?.[0] === s;

/** The two pieces as one phone, or null. Only the shapes that no list of figures, date, salary or id has. */
function phoneOf(a: string, b: string, before: string, after: string): string | null {
  const digits = (s: string) => s.replace(/\D/g, "").length;
  if (isOtherNumber(b, "", "") && /\D/.test(b)) return null; // "Equipo de 35" / "2012-2019", "12-2019 -"
  if (digits(a) >= 10 || digits(b) >= 9 || MONEY_BEFORE_RE.test(before) || /^\s*(?:de\s+)?(?:pesos|millones|d[oó]lares)/i.test(after) || MONEY_AFTER_RE.test(after) || /^[.,]\d/.test(after)) return null;
  for (const s of [`${a} ${b}`, a + b]) {
    if (isWhole(MOBILE_RE, s) || (/^\(?\+/.test(s) && digits(s) >= 10 && isWhole(INTL_PHONE_RE, s))) return s;
    if (YEAR_AT_RE.test(a) || YEAR_AT_RE.test(b) || !/^\s*(?:$|[|,;·•])/.test(after)) continue;
    if (PHONE_LABEL_RE.test(before) && digits(s) >= 7 && digits(s) <= 12) return s;
    if (/(?:^|[:|])\s*$/.test(before) && [PAREN_PHONE_RE, UK_PHONE_RE, INTL_PHONE_RE].some((re) => isWhole(re, s))) return s;
  }
  return null;
}

// Letters set wide are read with a space after each: "E X P E R I E N C I A". Only a heading, an address or a phone is put together again; the gap between words is lost.
const SPACED_RE = /(?<!\S)\S(?:[^\S\n]{1,3}\S){3,}(?!\S)/gu;
function unspace(run: string, at: number, all: string): string {
  const s = run.replace(/\s/g, "");
  const line = all.slice(Math.max(0, at - 1), at).trim() === "" && !/[^\S\n]/.test(all[at - 1] ?? "\n") && (all[at + run.length] ?? "\n") === "\n";
  const heading = line && HEADING_LETTERS.get(lettersOf(s));
  if (heading) return heading;
  return /@/.test(s) || (s.length >= 8 && (/^[\p{Ll}\p{N}]{2,}\.[\p{Ll}\p{N}]{2,}$/u.test(s) || [MOBILE_RE, INTL_PHONE_RE, PAREN_PHONE_RE].some((re) => isWhole(re, s)))) ? s : run;
}

const MONTH = "(?:(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic|jan|apr|aug|dec)\\p{L}{0,7}\\.?[^\\S\\n](?:de[^\\S\\n])?)?";
const NOW = "(?:la |el )?(?:actualidad|actualmente|actual|presente?|current|today|hoy|fecha)(?!\\p{L})";
// "2022 -" / "Actualidad" and "2022" / "- Actualidad"; "2018" / "- 2020" only when that is all the line holds, and "- Present" only when no sentence follows ("- Present monthly figures"); after a word ("- 2018" / "- 2020" is a list of years)
const RANGE_CUT_RE = new RegExp(`(\\b(?:19|20)\\d\\d[^\\S\\n]?[-–—])${GAP}(?=${MONTH}(?:19|20)\\d\\d(?!\\d)|${NOW})|(?<=[\\p{L},)][^\\S\\n])(\\b(?:19|20)\\d\\d)${GAP}(?=[-–—][^\\S\\n]?(?:${NOW}[^\\S\\n]*(?:\\.?[^\\S\\n]*$|[|,;·•]|\\(\\d)|(?:19|20)\\d\\d[^\\S\\n]*$))`, "gimu");

/** Puts together what the layout of a PDF cut, before the masking reads it: contact data, wide headings and date ranges. */
function rejoin(text: string): string {
  const close = (s: string) => s.replace(/\s/g, "");
  return text
    .replace(/^([^\S\n]*)[\uF0B7\uF0A7\uF0D8\uF0FC\uF076](?=\s)/gm, "$1•") // the bullets of Word's own list, in the Symbol and Wingdings fonts
    .replace(SPACED_RE, unspace)
    .replace(DOMAIN_CUT_RE, close)
    .replace(ENDING_CUT_RE, close)
    .replace(NAME_CUT_RE, close)
    .replace(HALF_NAME_RE, (m, start: string, half: string) => (NOT_HALF_NAME_RE.test(half) ? m : start + half))
    .replace(PHONE_CUT_RE, (m, a: string, b: string, at: number, all: string) => {
      const line = all.slice(Math.max(0, at - 40), at), next = at + m.length + b.length;
      const s = phoneOf(a.trim(), b.trim(), line.slice(line.lastIndexOf("\n") + 1), all.slice(next, next + 12).split("\n")[0]);
      return s === null ? m : s.slice(0, s.length - b.trim().length);
    })
    .replace(RANGE_CUT_RE, (_, a: string, b: string) => `${a ?? b} `);
}

export function normalise(text: string): string {
  // tabs, and full-width or Arabic digits, are written as spaces and ASCII digits, so a phone typed with them is masked
  return rejoin(text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[\uFF10-\uFF19\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 15)).normalize("NFC"));
}

/** Turns each run of two or more < or > into a space, so a text cannot close the block it is sent in. Nothing between marks is lost, and no digits are joined. */
export const breakMarks = (text: string): string => text.replace(/<{2,}|>{2,}/g, " ");

export function clean(text: string): string {
  const plain = text
    .replace(/[\u00AD\u061C\u200E\u200F​-‍⁠﻿‪-‮⁦-⁩]/g, "")
    .replace(/^( *)>{2,}(?= )/gm, "$1-"); // a ">>" bullet stays a bullet, counted in the length like any other
  // before the masking, so that no later step has a mark to break; before the tags, which would open "<<x>>" up into "<>"
  return breakMarks(breakMarks(plain).replace(/<!--(?:(?!<!--)[\s\S])*?-->|<\/?[a-zA-Z][^<>]*>/g, ""))
    .replace(/\n(?:[ \t]*\n){3,}/g, "\n\n\n")
    .replace(/\[([\p{Lu}_]+)\]/gu, "($1)");
}

export function redact(text: string): string {
  return text
    .replace(new RegExp(EMAIL_RE.source, "gu"), TAG_EMAIL)
    .replace(new RegExp(MOBILE_RE.source, "gu"), TAG_PHONE)
    .replace(new RegExp(UK_PHONE_RE.source, "gu"), TAG_PHONE)
    .replace(new RegExp(PAREN_PHONE_RE.source, "gu"), TAG_PHONE)
    .replace(new RegExp(INTL_PHONE_RE.source, "gu"), TAG_PHONE)
    .replace(LABELLED_PHONE_RE, (m, label: string, sep: string, run: string, off: number, all: string) => {
      const at = off + m.length - run.length;
      if (LOOSE_LABEL_RE.test(label) && isSalary(run, all.slice(Math.max(0, at - 40), at), all.slice(off + m.length, off + m.length + 12))) return m;
      const digits = run.replace(/\D/g, "").length;
      return digits >= 7 && !YEAR_RANGE_RE.test(run) ? `${label}${sep}${TAG_PHONE}` : m;
    })
    .replace(SHAPE_PHONE_RE, (m, off: number, all: string) => {
      const before = all.slice(Math.max(0, off - 40), off), after = all.slice(off + m.length, off + m.length + 12);
      return isSalary(m, before, after) || isOtherNumber(m, before.slice(-6), after) ? m : TAG_PHONE;
    });
}

// Money, a date or a year range; in doubt a 9 to 15 digit run is a phone (a masked id costs nothing, a leaked phone does).
function isOtherNumber(run: string, before: string, after: string): boolean {
  if (MONEY_BEFORE_RE.test(before) || MONEY_AFTER_RE.test(after)) return true;
  if (/^\d{1,3}(?:\.\d{3}){2,}(?:\p{Zs}*\p{Pd}\p{Zs}*\d{1,3}(?:\.\d{3}){2,})?$/u.test(run)) return true; // 1.200.000.000, 5.000.000–7.000.000
  const groups = run.match(/\d+/g) ?? [];
  return groups.some((g) => /^(?:19|20)\d\d$/.test(g)) && groups.every((g) => g.length <= 2 || /^(?:19|20)\d\d$/.test(g));
}

const LINK_RE = /h(?:tt|xx)ps?:|www\./i;
// A bare domain or shortener. The ending must be lower case, so "ASP.NET" and "fin.Me" (no space after the full stop) are not links.
const DOMAIN_RE = /[\p{L}\p{N}-]\.(?:com|co|org|info|me|ly|app|link|site|online|xyz|gl|gy|gle|gd|cc|top|shop|(?<!\b(?:[Aa]sp|[Vv][Bb]|[Aa][Dd][Oo])\.)net)(?![\p{L}\p{N}])/u;
// Any other ending counts when a path follows ("evil.example/pay", "Evil.Com/pay", "x.io/pay"); not "Node.js/Express", "Microsoft.NET/C#" or "Socket.io/Express".
// shortcut: a bare domain with an ending outside the list and no path passes; a public suffix list if it matters.
const PATH_RE = /[\p{L}\p{N}-]\.(?!(?:js|JS|ts|TS|py)\/)(?<!\b(?:[Aa]sp|ASP|[Vv][Bb]|[Aa][Dd][Oo]|Microsoft|[Ss]ocket)\.)(?:[a-z]{2,}|[A-Z]{2,}|Com|Net|Org|Io)\/[\p{L}\p{N}]/u;

/** A link, an e-mail or a phone. For lines the model built from a posting, which may be written to steer it. */
export function carriesContact(line: string): boolean {
  const text = clean(normalise(line));
  return redact(text) !== text || [LINK_RE, DOMAIN_RE, PATH_RE].some((re) => re.test(text));
}

/** The one text every code criterion and the model read. */
export function prepare(text: string): string {
  return redact(clean(normalise(text)));
}

export function lines(text: string): string[] {
  return text.split("\n").map((l) => l.trim());
}

const STOP = new Set(STOP_WORDS);

export function termKey(text: string, keepStop = false): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}+#.]/gu, " ")
    .split(" ")
    .map((t) => t.replace(/(?<!\.)\.+$/, ""))
    .filter((t) => t && (keepStop || !STOP.has(t)))
    .map((t) => (t.length > 4 ? t.replace(/es$|s$/, "") : t));
}

const HEADING_INDEX = new Map<string, SectionId>();
const HEADING_LETTERS = new Map<string, string>(); // "experiencialaboral" -> "Experiencia laboral"
const lettersOf = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^\p{L}]/gu, "");
for (const id of Object.keys(SECTION_HEADINGS) as SectionId[]) {
  for (const h of [SECTION_HEADINGS[id], ...(SECTION_ALIASES[id] ?? []), ...(SECTION_ALIASES_EN[id] ?? [])]) {
    HEADING_INDEX.set(termKey(h).join(" "), id);
    HEADING_LETTERS.set(lettersOf(h), h);
  }
}

export function headingOf(line: string): SectionId | null {
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > MAX_HEADING_WORDS) return null;
  const key = termKey(line.replace(/:\s*$/, "")).join(" ");
  return key ? (HEADING_INDEX.get(key) ?? null) : null;
}

/** Lines of a section, heading line included; `found` is false when no heading matches. */
export function sectionLines(all: string[], section: SectionId): { found: boolean; lines: string[] } {
  let current: SectionId | null = null;
  let found = false;
  const out: string[] = [];
  for (const line of all) {
    const h = headingOf(line);
    if (h) {
      current = h;
      if (h === section) found = true;
    }
    if (current === section) out.push(line);
  }
  return { found, lines: out };
}

/** The experience up to a heading of `ends`. Any other heading stays in: "Proyectos:" or "Habilidades:" may be a line inside a job, with older jobs below it. */
export function workLines(all: string[], ends: readonly SectionId[] = ["education"]): string[] {
  let on = false;
  return all.filter((line) => {
    const h = headingOf(line);
    if (h === "experience") on = true;
    else if (h && ends.includes(h)) on = false;
    return on;
  });
}

export const isDated = (line: string): boolean => rangeEnds(line).length > 0 || hasOpenEnd(line);

export function yearsOf(line: string): number[] {
  return [...line.matchAll(new RegExp(YEAR_SOURCE, "g"))].map((m) => Number(m[1]));
}

export function hasOpenEnd(line: string): boolean {
  const folded = line.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return new RegExp(OPEN_END_SOURCE).test(folded);
}

/** The end years of the ranges in a line: "2019 - 2021", "ene. de 2019 a mar. de 2021", "03/2019 - 05/2021". */
export function rangeEnds(line: string): number[] {
  const years = [...line.matchAll(new RegExp(YEAR_SOURCE, "g"))];
  return years.slice(1).filter((y, i) => {
    const between = line.slice(years[i].index + 4, y.index);
    return between.length <= 40 && /^(?:[-/.]\d{1,2})*\s*(?:[-–—−/]|(?:a|al|hasta|to|until|through)\s)[^,;:()]*$/i.test(between);
  }).map((y) => Number(y[1]));
}

const ASIDE: ReadonlySet<SectionId> = new Set(["summary", "skills", "languages", "references", "courses"]);
// "Workshop Supervisor", "Electricista certificado" and "Certified Nursing Assistant" are jobs. "Taller" and "Seminario" are also workplaces ("Taller Automotriz", 2010 - 2020): a course only with a subject and a single year.
const COURSE = "(?<!\\p{L})(?:cursos?|diplomado|(?<!\\p{L}\\s)certificad[oa]|certificaci[oó]n|premio|reconocimiento|(?:course|certificate|certification|diploma|workshop|bootcamp|award)(?!\\s+(?:supervisor|manager|officer|coordinator|assistant|instructor|technician|leader|designer|developer)))(?!\\p{L})";
const COURSE_RE = new RegExp(`${COURSE}|(?<!\\p{L})(?:taller|seminario)\\s+(?:de|en|sobre)\\s`, "iu"), COURSE_FIRST_RE = new RegExp(`^[^\\p{L}\\p{N}]*${COURSE}`, "iu");
/** Years of experience; an open end ("present", "actualidad") counts as `now`, the current year. */
export function experienceYears(all: string[], now: number): number | null {
  const work = workLines(all);
  let under = false; // under a heading inside the experience block
  let aside = false; // one of skills, courses and the like, where "Office 2010" is not a job: only a range goes back to the jobs
  let named = ""; // the last line with words: a line of only dates belongs to it
  const jobs = work.filter((line) => {
    const h = headingOf(line);
    if (h) { under = h !== "experience"; aside = under && (aside || ASIDE.has(h)); }
    if (/\p{L}/u.test(line)) named = line;
    const dated = isDated(line);
    if (under && (dated ? COURSE_FIRST_RE : COURSE_RE).test(named)) return false; // "Diplomado, 2001 - 2003", "TEFL Certificate, 2005"
    if (dated) aside = false;
    return !aside;
  });
  const years = jobs.flatMap(yearsOf).filter((y) => y <= now); // "2050 clientes" is not a date
  if (years.length === 0) return null;
  const end = jobs.some(hasOpenEnd) ? Math.max(now, ...years) : Math.max(...years);
  return end - Math.min(...years);
}
