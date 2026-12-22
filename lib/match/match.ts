import { SCORE_DEADLINE_MS, VOTE_STAGGER_MS } from "../score/constants.ts";
import type { CvLang } from "../score/lang.ts";
import { carriesContact } from "../score/text.ts";
import {
  MATCH_RUNS, MAX_REQUIREMENTS, MIN_QUOTE_CHARS, WEIGHT,
} from "./constants.ts";

export type Kind = "required" | "nice";
export interface Requirement { text: string; quote: string; kind: Kind }
/** One vote of call B for one requirement: the CV line that meets it (null: none). */
export interface Found { id: number; line: string | null }
export interface MatchResult {
  lang: CvLang;
  percent: number | null; // null: the posting held no requirements
  met: { requirement: string; kind: Kind; cvLine: string }[];
  missing: { requirement: string; kind: Kind }[];
  fixes: string[]; // fixes[i] belongs to missing[i]
}
export type ExtractFn = (posting: string, lang: CvLang, deadline: number) => Promise<Requirement[]>;
export type FindFn = (cv: string, reqs: Requirement[], lang: CvLang, deadline: number) => Promise<Found[]>;

/** Whitespace runs become one space and case is dropped; `at[i]` is where character i of the folded text sits in the original. */
function fold(s: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  let gap = true; // also trims the start
  for (let i = 0; i < s.length; i++) {
    if (/\s/.test(s[i])) {
      if (!gap) { text += " "; at.push(i); gap = true; }
      continue;
    }
    const low = s[i].toLowerCase();
    text += low;
    for (let k = 0; k < low.length; k++) at.push(i);
    gap = false;
  }
  if (text.endsWith(" ")) { text = text.slice(0, -1); at.pop(); }
  return { text, at };
}

/** The part of `hay` that equals `needle` apart from whitespace and case, as written in `hay`; null when it is not there. */
export function locate(hay: string, needle: string): string | null {
  const n = fold(needle).text;
  if (n.length < MIN_QUOTE_CHARS) return null;
  const h = fold(hay);
  const i = h.text.indexOf(n);
  return i < 0 ? null : hay.slice(h.at[i], h.at[i + n.length - 1] + 1);
}

/** Code decides: a requirement whose quote is not in the (masked) posting is dropped, once per quote, at most MAX_REQUIREMENTS. */
export function verifyRequirements(raw: Requirement[], posting: string): Requirement[] {
  const seen = new Set<string>();
  const out: Requirement[] = [];
  for (const r of raw) {
    const real = locate(posting, r.quote);
    const key = real?.toLowerCase().replace(/\s+/g, " ");
    if (!real || seen.has(key!) || carriesContact(r.text)) continue; // `text` is shown, and a posting may carry instructions
    seen.add(key!);
    out.push(r);
    if (out.length === MAX_REQUIREMENTS) break;
  }
  return out;
}

export function percent(reqs: { kind: Kind; met: boolean }[]): number | null {
  const total = reqs.reduce((n, r) => n + WEIGHT[r.kind], 0);
  if (total === 0) return null;
  return Math.round((reqs.reduce((n, r) => n + (r.met ? WEIGHT[r.kind] : 0), 0) / total) * 100);
}

/** The fix is built by code, never by the model: it only says to show what the visitor really has, or to learn it. */
export const fixFor = (requirement: string, lang: CvLang): string =>
  lang === "en"
    ? `Not found in your CV: ${requirement.replace(/\.$/, "")}. If you have it, describe where you used it. If not, it is a skill to learn.`
    : `No encontrado en tu hoja de vida: ${requirement.replace(/\.$/, "")}. Si lo tienes, describe dónde lo usaste. Si no, es una habilidad por aprender.`;

/** Both texts are already masked (`prepare`). `lang` is the CV's. */
export async function matchCv(cv: string, posting: string, deps: { extract: ExtractFn; find: FindFn; lang: CvLang; runs?: number }): Promise<MatchResult> {
  const { lang } = deps;
  const deadline = Date.now() + SCORE_DEADLINE_MS;
  const reqs = verifyRequirements(await deps.extract(posting, lang, deadline), posting);
  if (reqs.length === 0) return { lang, percent: null, met: [], missing: [], fixes: [] };
  const runs = deps.runs ?? MATCH_RUNS;
  const settled = await Promise.allSettled(Array.from({ length: runs }, async (_, i) => {
    if (i) await new Promise((r) => setTimeout(r, i * Number(process.env.SCORE_STAGGER_MS ?? VOTE_STAGGER_MS)));
    return deps.find(cv, reqs, lang, deadline);
  }));
  const votes = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (votes.length < Math.min(2, runs)) throw (settled.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
  const need = Math.floor(votes.length / 2) + 1;
  const met: MatchResult["met"] = [];
  const missing: MatchResult["missing"] = [];
  const fixes: string[] = [];
  const flags: { kind: Kind; met: boolean }[] = [];
  reqs.forEach((r, id) => {
    // a CV line the model did not copy from the CV counts as no line
    const lines = votes.flatMap((v) => { const f = v.find((x) => x.id === id); const real = f?.line ? locate(cv, f.line) : null; return real ? [real] : []; });
    flags.push({ kind: r.kind, met: lines.length >= need });
    if (lines.length >= need) return void met.push({ requirement: r.text, kind: r.kind, cvLine: lines[0] });
    missing.push({ requirement: r.text, kind: r.kind });
    fixes.push(fixFor(r.text, lang));
  });
  return { lang, percent: percent(flags), met, missing, fixes };
}
