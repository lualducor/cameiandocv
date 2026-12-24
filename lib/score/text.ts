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

export function normalise(text: string): string {
  // tabs, and full-width or Arabic digits, are written as spaces and ASCII digits, so a phone typed with them is masked
  return text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[\uFF10-\uFF19\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 15)).normalize("NFC");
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
for (const id of Object.keys(SECTION_HEADINGS) as SectionId[]) {
  for (const h of [SECTION_HEADINGS[id], ...(SECTION_ALIASES[id] ?? []), ...(SECTION_ALIASES_EN[id] ?? [])]) {
    HEADING_INDEX.set(termKey(h).join(" "), id);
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

const ASIDE: ReadonlySet<SectionId> = new Set(["summary", "skills", "languages", "references"]);
/** Years of experience; an open end ("present", "actualidad") counts as `now`, the current year. */
export function experienceYears(all: string[], now: number): number | null {
  const work = workLines(all);
  let aside = false; // under a heading of skills and the like, "Office 2010" is not a job: only a range goes back to the jobs
  const ys = work.flatMap((line) => {
    const h = headingOf(line);
    if (h) aside = h !== "experience" && (aside || ASIDE.has(h));
    if (isDated(line)) aside = false;
    return aside ? [] : yearsOf(line);
  }).filter((y) => y <= now); // "2050 clientes" is not a date
  if (ys.length === 0) return null;
  const end = work.some(hasOpenEnd) ? Math.max(now, ...ys) : Math.max(...ys);
  return end - Math.min(...ys);
}
