import { ERROR_LANG, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { MAX_BODY_BYTES, readCapped } from "../../../lib/score/body.ts";
import { errorResponse } from "../../../lib/score/errors.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { canAfford, takeRerank } from "../../../lib/score/daily-cap.ts";
import { ScoreError, embed, scoreWorstCase } from "../../../lib/score/model.ts";
import { clientIp, takeSlot } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { prepare } from "../../../lib/score/text.ts";
import {
  EMBED_CHARS, EMBED_TIMEOUT_MS, ERROR_FORMAT, ERROR_NO_SNAPSHOT, ERROR_RATE, JOBS_MAX, JOBS_PER_HOUR, MAX_ROLE_CHARS, MIN_ROLE_CHARS, RERANKS_PER_HOUR, SEARCH_DEADLINE_MS,
} from "../../../lib/jobs/constants.ts";
import { cityOf } from "../../../lib/jobs/place.ts";
import { cvQuery } from "../../../lib/jobs/query.ts";
import type { Seeker } from "../../../lib/jobs/query.ts";
import { candidates, inTitles, rolesOf, showsAsRole, withoutEmployer } from "../../../lib/jobs/rank.ts";
import { rerank, rerankWorstCase } from "../../../lib/jobs/rerank.ts";
import { loadSnapshot } from "../../../lib/jobs/snapshot.ts";
import { loadVectors, nearest } from "../../../lib/jobs/vectors.ts";

const searches: RateMap = new Map(); // its own map; every request counts, refused ones included, and no slot is given back
const reranks: RateMap = new Map(); // searches ordered by the model; a failed one counts too

const fail = (error: string, status: number, code?: string, headers: Record<string, string> = {}) =>
  Response.json({ error, ...(code && { code }) }, { status, headers: { "Content-Language": "en, es", ...headers } });

function parseBody(body: string): { cv: string; role?: string } | null {
  try {
    const data: unknown = JSON.parse(body);
    if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).some((k) => k !== "cv" && k !== "role")) return null;
    const { cv, role } = data as { cv?: unknown; role?: unknown };
    if (typeof cv !== "string") return null;
    if (role === undefined) return { cv };
    if (typeof role !== "string" || role.trim().length < MIN_ROLE_CHARS || role.length > MAX_ROLE_CHARS) return null;
    return { cv, role: role.trim() };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  const rate = await takeSlot("jobs", searches, ip, Date.now(), JOBS_PER_HOUR);
  if (!rate.allowed) {
    return Response.json({ error: ERROR_RATE, retryAfter: rate.retryAfter }, { status: 429, headers: { "Retry-After": String(rate.retryAfter), "Content-Language": "en, es" } });
  }
  if (!request.headers.get("content-type")?.trim().toLowerCase().startsWith("application/json")) return fail(ERROR_FORMAT, 415);
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return errorResponse("long", 413, "en");
  const body = await readCapped(request); // never stored or logged
  if (body === null) return errorResponse("long", 413, "en");
  const input = parseBody(body);
  if (!input) return fail(ERROR_FORMAT, 400, "format");
  if (!input.cv.trim()) return errorResponse("empty", 400, null);
  if (input.cv.length > MAX_CHARS) return errorResponse("long", 413, null);
  // masked text is the only input of the ranking and of the models
  const cv = prepare(input.cv);
  const role = input.role === undefined ? undefined : prepare(input.role);
  const lang = detectLang(cv);
  if (cv.trim().length < MIN_CHARS) return errorResponse("short", 400, lang);
  if (!lang) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 });
  const snap = loadSnapshot();
  if (!snap) return fail(ERROR_NO_SNAPSHOT, 503, "no_snapshot");

  const query = cvQuery(cv);
  const roles = role === undefined ? rolesOf(query, snap) : [role];
  // a typed role takes the place of the CV's own, and is searched as any other even for a CV from abroad
  const seeker: Seeker = {
    text: role === undefined ? cv : `Desired role: ${role}\n${cv}`,
    roles, skills: query.skills, city: cityOf(cv, query, snap), abroad: role === undefined && query.abroad,
  };
  // every model step below may fail or be refused by a limit; the search then goes on without it
  const start = Date.now(); // of the model work: a slow upload takes none of its time
  const reserve = scoreWorstCase("x".repeat(MAX_CHARS), lang); // every model call here leaves the day's budget a score of the longest CV
  const vectors = loadVectors(snap);
  const wanted = (role ?? cv).slice(0, EMBED_CHARS).toWellFormed();
  const vector = vectors ? await embed(wanted, start + EMBED_TIMEOUT_MS, reserve).catch(() => null) : null;
  const near = vectors && vector && nearest(vector, vectors, snap);
  const pool = candidates(seeker, snap, near);
  const place = pool.length > 0 && await canAfford(rerankWorstCase(seeker, pool) + reserve) // before a slot is taken; each charge checks again
    && (await takeSlot("jobs-graded", reranks, ip, start, RERANKS_PER_HOUR)).allowed && await takeRerank();
  const graded = place ? await rerank(seeker, pool, lang, start + SEARCH_DEADLINE_MS, reserve).catch(async (e) => {
    if (e instanceof ScoreError && e.refused) await place(); // no call ran: another search of the day can be graded
    return null;
  }) : null;
  // posting text comes from outside sites: e-mails, phones and markup are removed before it leaves
  const jobs = (graded ?? pool).slice(0, JOBS_MAX).map((p) => ({
    id: p.id, url: p.url, last_seen_at: p.last_seen_at,
    title: prepare(p.title), employer: prepare(p.employer), location: prepare(p.location), text: prepare(p.text),
  }));
  console.info(`jobs: ok n=${jobs.length} graded=${graded !== null}`);
  return Response.json({
    date: snap.snapshot_date, role: role ?? withoutEmployer(roles.find((r) => showsAsRole(r, snap)) ?? ""), graded: graded !== null,
    remoteOnly: graded !== null && seeker.abroad, // the grading dropped every job that is not remote
    noTitle: role !== undefined && !inTitles(role, snap),
    vectors: near !== null, // the embedding of this search took part in the candidates; the daily refresh reads it, the page does not
    jobs,
  });
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
export const HEAD = notAllowed;
