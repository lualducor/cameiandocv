import {
  MAX_HEADING_WORDS, OPEN_END_SOURCE, SECTION_ALIASES, SECTION_HEADINGS, STOP_WORDS, TAG_EMAIL, TAG_PHONE, YEAR_SOURCE,
} from "./constants.ts";
import type { SectionId } from "./constants.ts";

// The lookbehinds start a match only at the beginning of a run, so a long run is scanned once, not once per position.
export const EMAIL_RE = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
// Mobile: 10 digits starting with 3, optional +57, separators between groups.
export const MOBILE_RE = /(?<![\p{N}.,])(?:\+57[ .-]*)?3\d{2}[ .-]?\d{3}[ .-]?\d{4}(?!\p{N})/u;
// 7 to 10 digits after a label (tel, celular, whatsapp...).
const LABELLED_PHONE_RE =
  /\b(tel[eé]fono|tel|celular|cel|m[oó]vil|whatsapp|fijo)\b([^\n\d]{0,4}?)(?:\+?57[ .-]+)?(\d(?:[ .-]?\d){6,9})(?!\p{N})/giu;

export function normalise(text: string): string {
  return text.replace(/\r\n?/g, "\n").normalize("NFC");
}

export function clean(text: string): string {
  return text
    .replace(/[​-‍⁠﻿‪-‮⁦-⁩]/g, "")
    .replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>/g, "")
    .replace(/\n(?:[ \t]*\n){3,}/g, "\n\n\n")
    .replace(/\[([\p{Lu}_]+)\]/gu, "($1)");
}

export function redact(text: string): string {
  return text
    .replace(new RegExp(EMAIL_RE.source, "gu"), TAG_EMAIL)
    .replace(new RegExp(MOBILE_RE.source, "gu"), TAG_PHONE)
    .replace(LABELLED_PHONE_RE, (_m, label: string, sep: string) => `${label}${sep}${TAG_PHONE}`);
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
    .map((t) => t.replace(/\.+$/, ""))
    .filter((t) => t && (keepStop || !STOP.has(t)))
    .map((t) => (t.length > 4 ? t.replace(/es$|s$/, "") : t));
}

const HEADING_INDEX = new Map<string, SectionId>();
for (const id of Object.keys(SECTION_HEADINGS) as SectionId[]) {
  for (const h of [SECTION_HEADINGS[id], ...(SECTION_ALIASES[id] ?? [])]) {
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

export function yearsOf(line: string): number[] {
  return [...line.matchAll(new RegExp(YEAR_SOURCE, "g"))].map((m) => Number(m[1]));
}

export function hasOpenEnd(line: string): boolean {
  const folded = line.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  return new RegExp(OPEN_END_SOURCE).test(folded);
}

/** Latest year written anywhere in the CV (an open end counts as this, never today's year). */
export function latestYear(all: string[]): number | null {
  const ys = all.flatMap(yearsOf);
  return ys.length ? Math.max(...ys) : null;
}

export function experienceYears(all: string[]): number | null {
  const exp = sectionLines(all, "experience");
  if (!exp.found) return null;
  const ys = exp.lines.flatMap(yearsOf);
  if (ys.length === 0) return null;
  const latest = latestYear(all) as number;
  const end = exp.lines.some(hasOpenEnd) ? latest : Math.max(...ys);
  return end - Math.min(...ys);
}
