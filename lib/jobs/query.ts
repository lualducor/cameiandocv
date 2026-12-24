import { DEPARTMENTS, FOREIGN_COUNTRIES, US_STATES, US_STATE_CODES } from "./constants.ts";
import { hasOpenEnd, headingOf, isDated, lines, sectionLines, workLines, yearsOf } from "../score/text.ts";

/** What the ranking reads: `text` is the masked CV, `city` a town of the list (`cityOf`). */
export interface Seeker { text: string; roles: string[]; skills: string[]; city: string | null; abroad: boolean }

/** What a CV says about the job wanted. A role group holds readings of one place in the CV, best first. */
export interface CvQuery { roleGroups: string[][]; skills: string[]; city: string | null; abroad: boolean }

// Longer lines are not headlines, roles or skill lists, and this bounds the regex time of every step below.
const MAX_LINE = 600;
const MAX_ROLE_WORDS = 8;
const MAX_SKILL_WORDS = 4;
const MAX_SKILLS = 40;
const MAX_ROLE_GROUPS = 12; // ranking costs rows times roles, so a CV cannot name hundreds
const TITLE_OF_DOCUMENT = /hoja de vida|curr[ií]cul|\bresume\b|\bcv\b/i;
const OPEN_END_WORDS = /^(?:(?:a |hasta )?(?:la |el )?(?:actualidad|fecha)|actualmente|actual|(?:hasta )?(?:el )?presente?|present|currently|current|today|hoy|now|to date|a la fecha)$/i;

const short = (s: string, max: number) => s !== "" && s.split(" ").length <= max;
const tidy = (s: string) => s.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim().replace(/^[•*·-] ?/, "");

// Whether a place line is at home (false) or abroad (true); null when it names neither ("Python, SQL", a small town alone).
// shortcut: a foreign city written without its country or state gets cards; a list of world cities if that matters.
function isAbroad(place: string): boolean | null {
  const fold = (p: string) => p.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
  const parts = place.split(/[,()|/]| [-–—] /).map(fold);
  if (parts.some((p) => /\b(?:colombia|bogota)\b/.test(p))) return false;
  if (parts.some((p) => FOREIGN_COUNTRIES.has(p))) return true;
  if (parts.some((p) => DEPARTMENTS.has(p))) return false; // "Florida, Valle del Cauca"
  const [, code, ...more] = tidy(place).split(",").map((p) => p.trim()); // a code counts only as "City, XX"
  return parts.some((p) => US_STATES.has(p)) || (more.length === 0 && US_STATE_CODES.has(code)) || null;
}

/** `cv` is already masked (`prepare`). */
export function cvQuery(cv: string): CvQuery {
  const all = lines(cv).map((l) => (l.length > MAX_LINE ? "" : l.replace(/\s+/g, " ")));
  const firstSection = all.findIndex((l) => headingOf(l) !== null);
  const top = all.slice(0, firstSection < 0 ? 8 : firstSection);
  const roleGroups: string[][] = [];

  for (const line of top.filter(Boolean).slice(1, 6)) {
    if (!/[:@,.[\d]/.test(line) && !TITLE_OF_DOCUMENT.test(line) && short(line, MAX_ROLE_WORDS)) roleGroups.push([tidy(line)]);
  }

  const experience = workLines(all, ["education", "skills", "courses", "summary", "languages", "references"]).filter(Boolean);
  const sure = sectionLines(all, "experience").lines.filter(Boolean).length; // after another heading only a range is a job: "AWS, 2024" is a certificate
  experience.forEach((line, i) => {
    if (yearsOf(line).length === 0 || (i >= sure && !isDated(line))) return;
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

  const places = top.filter((l) => l.includes(",") && !/[:@.\d[]/.test(l.replace(/D\.C\./g, "")) && short(l, 6));
  const verdicts = places.map(isAbroad);
  const home = top.some((l) => /\b(?:colombia|bogota)\b|^(?:medellin|cali|barranquilla|cartagena|bucaramanga|cucuta|pereira|manizales|ibague|santa marta|villavicencio|neiva|pasto|monteria|armenia|popayan|tunja|valledupar|sincelejo)$/.test(l.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")));
  const abroad = !home && !verdicts.includes(false) && verdicts.includes(true); // any home line wins
  return { roleGroups: roleGroups.slice(0, MAX_ROLE_GROUPS), skills, city: places.length ? places[0].split(",")[0].trim() : null, abroad };
}
