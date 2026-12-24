import { termKey } from "../score/text.ts";
import { MAX_ROLE_CHARS, MIN_ROLE_TITLES, POOL, ROLE_PAIRS, SENIORITY } from "./constants.ts";
import { placeFirst } from "./place.ts";
import type { CvQuery, Seeker } from "./query.ts";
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

// function words that `termKey` keeps
const STOP = new Set(terms("como mas muy ya se mi mis nos es son ser esta este estos estas sobre entre sin desde hasta " +
  "is are was were be by from as into over per at our we you your their this that will can not no if it its"));
const tokens = (s: string) => terms(s).filter((t) => !STOP.has(t));

const K1 = 1.2, B = 0.75, TITLE_WEIGHT = 3, ROLE_WEIGHT = 3;
const RRF_K = 60; // reciprocal rank fusion: Cormack, Clarke and Buettcher, SIGIR 2009
const DEPTH = 100; // candidates each list hands on

/** `counts`: titles that hold a word. `lists`: word -> [posting, weighted frequency], so a query reads only the postings that hold its words. */
interface Index { counts: Map<string, number>; places: Set<string>; lists: Map<string, [number, number][]>; lengths: number[]; average: number }
const indexes = new WeakMap<Snapshot, Index>();
function indexOf(snap: Snapshot): Index {
  let index = indexes.get(snap);
  if (index) return index;
  const counts: Index["counts"] = new Map(), lists: Index["lists"] = new Map(), lengths: number[] = [];
  snap.postings.forEach((p, d) => {
    for (const t of new Set(terms(p.title))) counts.set(t, (counts.get(t) ?? 0) + 1);
    const freq = new Map<string, number>();
    let length = 0;
    for (const [list, weight] of [[tokens(p.title), TITLE_WEIGHT], [tokens(p.text), 1]] as const) {
      for (const t of list) freq.set(t, (freq.get(t) ?? 0) + weight);
      length += list.length * weight;
    }
    lengths.push(length);
    for (const [t, f] of freq) {
      const list = lists.get(t);
      if (list) list.push([d, f]);
      else lists.set(t, [[d, f]]);
    }
  });
  index = { counts, places: new Set(snap.postings.flatMap((p) => terms(p.location))), lists, lengths, average: lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1) };
  indexes.set(snap, index);
  return index;
}

// "Ltd", "S.A.S." and the like close the name of an employer, not a role
const COMPANY = /[\s.](?:ltda?|limited|inc|llc|llp|corp|corporation|gmbh|s\.?\s?a\.?\s?s|s\.?\s?a|s\.?\s?l|e\.?\s?s\.?\s?p)\.?$/i;
/** "Analista en Empresa Ficticia S.A." without its employer. */
export function withoutEmployer(role: string): string {
  const at = COMPANY.test(role) ? Math.max(role.lastIndexOf(" en "), role.lastIndexOf(" at ")) : -1;
  return at > 0 ? role.slice(0, at) : role;
}

const roleTerms = (role: string): string[] => [...new Set(terms(role).filter((t) => !SENIOR.has(t)))];

/** The roles the CV names, as far as this list of jobs can tell: none means the whole text is searched. */
export function rolesOf(query: CvQuery, snap: Snapshot): string[] {
  const { counts, places } = indexOf(snap);
  const isJobWord = (t: string) => t.length > 2 && alternatives(t).some((a) => !places.has(a) && (counts.get(a) ?? 0) >= MIN_ROLE_TITLES);
  const found = query.roleGroups.flatMap((group) => {
    const named = group.filter((r) => roleTerms(r).some(isJobWord));
    const role = named.find((r) => !COMPANY.test(withoutEmployer(r))) ?? named[0];
    return role ? [{ role, words: roleTerms(role) }] : [];
  });
  // a role inside a longer one is dropped ("Developer" next to "Backend Developer"), and so is a repeat
  return found
    .filter((a, i) => !found.some((b, j) => i !== j && a.words.every((w) => b.words.includes(w)) && (b.words.length > a.words.length || j < i)))
    .map((f) => f.role);
}

/** Whether a role of the CV can be shown in the role box: it starts with a word that some title holds ("Cajera"), as a sentence does not ("Busco una oportunidad"). For display only. */
export function showsAsRole(role: string, snap: Snapshot): boolean {
  const [first] = roleTerms(role);
  return role.length <= MAX_ROLE_CHARS && first !== undefined && alternatives(first).some((a) => indexOf(snap).counts.has(a));
}

/** Whether some title holds a word of a typed role, or its translation. A role of only seniority or function words has none to look for. */
export function inTitles(role: string, snap: Snapshot): boolean {
  const words = tokens(role).filter((t) => !SENIOR.has(t));
  return words.length === 0 || words.some((w) => alternatives(w).some((a) => indexOf(snap).counts.has(a)));
}

/** BM25 over title (counted 3 times) and text: a score per posting, 0 for no match. */
function wordScores(cv: Seeker, snap: Snapshot): Float64Array {
  const { lists, lengths, average } = indexOf(snap), n = lengths.length;
  const query = new Map<string, [number, string[]]>(); // word -> weight and spellings
  // a CV that names no role is searched by its whole text, every word at the weight of a skill
  for (const t of [...(cv.roles.length ? [] : tokens(cv.text)), ...cv.skills.flatMap(tokens)]) query.set(t, [1, [t]]);
  for (const t of cv.roles.flatMap(tokens)) if (!SENIOR.has(t)) query.set(t, [ROLE_WEIGHT, alternatives(t)]);
  const out = new Float64Array(n);
  for (const [weight, alts] of query.values()) {
    const tf = new Map<number, number>();
    for (const a of alts) for (const [d, f] of lists.get(a) ?? []) tf.set(d, (tf.get(d) ?? 0) + f);
    const idf = Math.log(1 + (n - tf.size + 0.5) / (tf.size + 0.5));
    for (const [d, f] of tf) out[d] += (weight * idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * lengths[d]) / average));
  }
  return out;
}

/** The best DEPTH postings with a score above `floor`, ties by id. */
export function best(score: Float64Array, snap: Snapshot, floor = 0): Posting[] {
  return [...score.keys()].filter((d) => score[d] > floor)
    .sort((a, b) => score[b] - score[a] || snap.postings[a].id.localeCompare(snap.postings[b].id)).slice(0, DEPTH).map((d) => snap.postings[d]);
}

const folded = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The postings to grade, best first, at most POOL, one per employer and title: the word list joined with the vector list (`near`; null: words only), then the place rule. */
export function candidates(cv: Seeker, snap: Snapshot, near: Posting[] | null): Posting[] {
  const sum = new Map<Posting, number>();
  for (const list of [best(wordScores(cv, snap), snap), near ?? []]) list.forEach((p, i) => sum.set(p, (sum.get(p) ?? 0) + 1 / (RRF_K + i + 1)));
  const joined = [...sum].sort((a, b) => b[1] - a[1] || a[0].id.localeCompare(b[0].id)).map(([p]) => p).slice(0, DEPTH);
  const seen = new Set<string>();
  return placeFirst(joined, cv).filter((p) => {
    const key = JSON.stringify([folded(p.employer), folded(p.title)]);
    return !seen.has(key) && seen.add(key);
  }).slice(0, POOL);
}
