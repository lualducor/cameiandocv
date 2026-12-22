import { hasOpenEnd, headingOf, lines, sectionLines, yearsOf } from "../score/text.ts";

/** What a CV says about the job wanted. A role group holds readings of one place in the CV, best first. */
export interface CvQuery { roleGroups: string[][]; skills: string[]; city: string | null }

// Longer lines are not headlines, roles or skill lists, and this bounds the regex time of every step below.
const MAX_LINE = 600;
const MAX_ROLE_WORDS = 8;
const MAX_SKILL_WORDS = 4;
const MAX_SKILLS = 40;
const MAX_ROLE_GROUPS = 12; // ranking costs rows times roles, so a CV cannot name hundreds
const TITLE_OF_DOCUMENT = /hoja de vida|curr[ií]cul|\bresume\b|\bcv\b/i;
const OPEN_END_WORDS = /^(?:actualidad|actual|presente?|present|currently|current|today|hoy|now|to date|a la fecha)$/i;

const short = (s: string, max: number) => s !== "" && s.split(" ").length <= max;
const tidy = (s: string) => s.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim().replace(/^[•*·-] ?/, "");

/** `cv` is already masked (`prepare`). */
export function cvQuery(cv: string): CvQuery {
  const all = lines(cv).map((l) => (l.length > MAX_LINE ? "" : l.replace(/\s+/g, " ")));
  const firstSection = all.findIndex((l) => headingOf(l) !== null);
  const top = all.slice(0, firstSection < 0 ? 8 : firstSection);
  const roleGroups: string[][] = [];

  for (const line of top.filter(Boolean).slice(1, 6)) {
    if (!/[:@,.[\d]/.test(line) && !TITLE_OF_DOCUMENT.test(line) && short(line, MAX_ROLE_WORDS)) roleGroups.push([tidy(line)]);
  }

  const experience = sectionLines(all, "experience").lines.filter(Boolean);
  experience.forEach((line, i) => {
    if (yearsOf(line).length === 0) return;
    // the role is on the year line, before or after the date; the line above only when the year line holds nothing else
    let parts = tidy(line).split(/ [-–—] |[,|–—]/).map((p) => p.trim()).filter((p) => p && yearsOf(p).length === 0 && !(OPEN_END_WORDS.test(p) && hasOpenEnd(line)));
    const above = experience[i - 1];
    if (parts.length === 0 && above && !headingOf(above) && yearsOf(above).length === 0) parts = [tidy(above).split(/ [-–—] |[,|–—]/)[0].trim()];
    parts = parts.filter((p) => short(p, MAX_ROLE_WORDS));
    if (parts.length) roleGroups.push(parts);
  });

  const skills = sectionLines(all, "skills").lines
    .filter((l) => !headingOf(l))
    .flatMap((l) => l.split(/[,;|•]/))
    .map((s) => tidy(s).replace(/\.$/, ""))
    .filter((s) => short(s, MAX_SKILL_WORDS))
    .slice(0, MAX_SKILLS);

  const place = top.find((l) => l.includes(",") && !/[:@.\d[]/.test(l.replace(/D\.C\./g, "")) && short(l, 6));
  return { roleGroups: roleGroups.slice(0, MAX_ROLE_GROUPS), skills, city: place ? place.split(",")[0].trim() : null };
}
