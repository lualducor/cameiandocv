import { ERROR_LANG, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { MAX_BODY_BYTES, readCapped } from "../../../lib/score/body.ts";
import { errorResponse } from "../../../lib/score/errors.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { clientIp, hit } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { prepare } from "../../../lib/score/text.ts";
import { ERROR_FORMAT, ERROR_NO_SNAPSHOT, ERROR_RATE, JOBS_MAX, JOBS_PER_HOUR, MAX_ROLE_CHARS, MIN_ROLE_CHARS } from "../../../lib/jobs/constants.ts";
import { cvQuery } from "../../../lib/jobs/query.ts";
import { rank, rolesOf } from "../../../lib/jobs/rank.ts";
import { loadSnapshot } from "../../../lib/jobs/snapshot.ts";

const searches: RateMap = new Map(); // its own map; every request counts, refused ones included, and no slot is given back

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
  const rate = hit(searches, clientIp(request.headers), Date.now(), JOBS_PER_HOUR);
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
  // masked text is the only input of the ranking
  const cv = prepare(input.cv);
  const role = input.role === undefined ? undefined : prepare(input.role);
  const lang = detectLang(cv);
  if (cv.trim().length < MIN_CHARS) return errorResponse("short", 400, lang);
  if (!lang) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 });
  const snap = loadSnapshot();
  if (!snap) return fail(ERROR_NO_SNAPSHOT, 503, "no_snapshot");

  const query = cvQuery(cv);
  // the list holds jobs in Colombia only: a CV from abroad is asked first, and a typed role is searched as any other
  const abroad = role === undefined && query.abroad;
  const roles = role !== undefined ? [role] : abroad ? [] : rolesOf(query, snap);
  if (roles.length === 0) {
    console.info("jobs: question");
    return Response.json({ kind: "question", date: snap.snapshot_date, ...(abroad && { abroad }) });
  }
  // posting text comes from outside sites: e-mails, phones and markup are removed before it leaves
  const jobs = rank(roles, query.skills, query.city, snap, JOBS_MAX).map((p) => ({
    id: p.id, url: p.url, last_seen_at: p.last_seen_at,
    title: prepare(p.title), employer: prepare(p.employer), location: prepare(p.location), text: prepare(p.text),
  }));
  console.info(`jobs: ok n=${jobs.length}`);
  return Response.json({ kind: "jobs", date: snap.snapshot_date, jobs });
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
export const HEAD = notAllowed;
