import { termKey } from "../score/text.ts";
import { CITY_BOOST, MIN_ROLE_TITLES, ROLE_PAIRS, SENIORITY } from "./constants.ts";
import type { CvQuery } from "./query.ts";
import type { Posting, Snapshot } from "./snapshot.ts";

/** `termKey` plus gender: "asesora" equals "asesor", "clientes" equals "cliente". */
export const terms = (s: string): string[] => termKey(s).map((t) => (t.length > 5 ? t.replace(/[aeo]$/, "") : t));

const PAIRS = new Map<string, string[]>();
for (const [en, es] of ROLE_PAIRS) {
  const a = terms(en)[0], b = terms(es)[0];
  PAIRS.set(a, [...(PAIRS.get(a) ?? []), b]);
  PAIRS.set(b, [...(PAIRS.get(b) ?? []), a]);
}
const alternatives = (term: string): string[] => [...new Set([term, ...(PAIRS.get(term) ?? [])])];
const SENIOR = new Set(SENIORITY.flatMap(terms));

interface Index { titles: Set<string>[]; counts: Map<string, number>; places: Set<string> }
const indexes = new WeakMap<Snapshot, Index>();
// Titles and locations only: the texts of the whole list are never indexed.
function indexOf(snap: Snapshot): Index {
  let index = indexes.get(snap);
  if (index) return index;
  const titles = snap.postings.map((p) => new Set(terms(p.title)));
  const counts = new Map<string, number>();
  for (const set of titles) for (const t of set) counts.set(t, (counts.get(t) ?? 0) + 1);
  index = { titles, counts, places: new Set(snap.postings.flatMap((p) => terms(p.location))) };
  indexes.set(snap, index);
  return index;
}

const roleTerms = (role: string): string[] => [...new Set(terms(role).filter((t) => !SENIOR.has(t)))];

/** The roles the CV names, as far as this list of jobs can tell: none means "ask". */
export function rolesOf(query: CvQuery, snap: Snapshot): string[] {
  const { counts, places } = indexOf(snap);
  const isJobWord = (t: string) => t.length > 2 && alternatives(t).some((a) => !places.has(a) && (counts.get(a) ?? 0) >= MIN_ROLE_TITLES);
  const found = query.roleGroups.flatMap((group) => {
    const role = group.find((r) => roleTerms(r).some(isJobWord));
    return role ? [{ role, words: roleTerms(role) }] : [];
  });
  // a role inside a longer one is dropped ("Developer" next to "Backend Developer"), and so is a repeat
  return found
    .filter((a, i) => !found.some((b, j) => i !== j && a.words.every((w) => b.words.includes(w)) && (b.words.length > a.words.length || j < i)))
    .map((f) => f.role);
}

const K1 = 1.2, B = 0.75, TITLE_WEIGHT = 3, ROLE_WEIGHT = 3;
const folded = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Best first, at most `limit`. The one seam a later ranking method replaces. */
export function rank(roles: string[], skills: string[], city: string | null, snap: Snapshot, limit: number): Posting[] {
  const { titles } = indexOf(snap);
  const n = snap.postings.length;
  const idfs = new Map<string, number>();
  const idf = (term: string): number => {
    let v = idfs.get(term);
    if (v === undefined) {
      const alts = alternatives(term);
      const df = titles.filter((set) => alts.some((a) => set.has(a))).length;
      idfs.set(term, (v = Math.log(1 + (n - df + 0.5) / (df + 0.5))));
    }
    return v;
  };
  const phrases = roles.map(roleTerms).filter((p) => p.length > 0);

  // title gate first: only the survivors' text is read
  const docs = snap.postings.flatMap((posting, i) => {
    const open = phrases.filter((p) => p.some((t) => alternatives(t).some((a) => titles[i].has(a))));
    if (open.length === 0) return [];
    const freq = new Map<string, number>();
    let length = 0;
    const add = (list: string[], weight: number) => {
      for (const t of list) freq.set(t, (freq.get(t) ?? 0) + weight);
      length += list.length * weight;
    };
    add(terms(posting.title), TITLE_WEIGHT);
    add(terms(posting.text), 1);
    const holds = (t: string) => alternatives(t).some((a) => freq.has(a));
    const enough = open.some((p) => p.reduce((s, t) => s + (holds(t) ? idf(t) : 0), 0) * 2 >= p.reduce((s, t) => s + idf(t), 0));
    return enough ? [{ posting, freq, length }] : [];
  });

  const weights = new Map<string, { weight: number; alts: string[] }>();
  for (const t of skills.flatMap(terms)) weights.set(t, { weight: 1, alts: [t] });
  for (const t of phrases.flat()) weights.set(t, { weight: ROLE_WEIGHT, alts: alternatives(t) });
  const average = docs.reduce((s, d) => s + d.length, 0) / (docs.length || 1);
  const home = city ? terms(city) : [];

  const scored = docs.map(({ posting, freq, length }) => {
    let score = 0;
    for (const [term, { weight, alts }] of weights) {
      const tf = alts.reduce((s, a) => s + (freq.get(a) ?? 0), 0);
      if (tf) score += (weight * idf(term) * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * length) / average));
    }
    const place = terms(posting.location);
    if (home.length && home.every((t) => place.includes(t))) score *= CITY_BOOST;
    return { posting, score };
  });
  scored.sort((a, b) => b.score - a.score || b.posting.last_seen_at.localeCompare(a.posting.last_seen_at) || a.posting.id.localeCompare(b.posting.id));

  // one card per employer and title, after the score and the city boost, so the best row is the one kept
  const seen = new Set<string>();
  const out: Posting[] = [];
  for (const { posting } of scored) {
    const key = JSON.stringify([folded(posting.employer), folded(posting.title)]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(posting);
    if (out.length === limit) break;
  }
  return out;
}
