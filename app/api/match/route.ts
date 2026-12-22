import { ERROR_LANG, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { MAX_BODY_BYTES, readCapped } from "../../../lib/score/body.ts";
import { dailyResponse, errorResponse, errorText } from "../../../lib/score/errors.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { canAfford } from "../../../lib/score/daily-cap.ts";
import { ScoreError } from "../../../lib/score/model.ts";
import { clientIp, hit, release } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { prepare } from "../../../lib/score/text.ts";
import { ERROR_FORMAT, MATCH_DELIMITER } from "../../../lib/match/constants.ts";
import { matchCv } from "../../../lib/match/match.ts";
import { extractRequirements, findInCv, matchWorstCase } from "../../../lib/match/model.ts";

const ERROR_RATE = { es: "Solo puedes hacer un match por hora. Vuelve en una hora.", en: "You can run one match per hour. Come back in an hour." };
const MATCHES_PER_HOUR: number | undefined = undefined; // undefined: the default of `hit`, one. Raising it is the owner's order, and the "once per hour" texts change with it.
const matches: RateMap = new Map(); // its own map: a match never uses the visitor's score of the hour, and the other way round

const bodyLang = (cv: string): "es" | "en" => detectLang(prepare(cv.slice(0, 5000))) ?? "en";

/** Only a delivered match keeps the visitor's slot; `paid` is set once model calls start. */
async function answer(request: Request, state: { paid: boolean }): Promise<Response> {
  const type = request.headers.get("content-type");
  if (type !== null && !type.trim().toLowerCase().startsWith("text/plain")) return errorResponse("type", 415, "en");
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return errorResponse("long", 413, "en");
  const body = await readCapped(request); // never stored or logged
  if (body === null) return errorResponse("long", 413, "en");
  const parts = body.replace(/\r\n?/g, "\n").split(MATCH_DELIMITER);
  const known = bodyLang(parts[0]); // the CV's language when the CV is clear enough, else English
  if (parts.length !== 2) return Response.json({ error: ERROR_FORMAT[known] }, { status: 400, headers: { "Content-Language": known } });
  const [cvRaw, postingRaw] = parts;
  if (!cvRaw.trim() || !postingRaw.trim()) return errorResponse("empty", 400, known);
  if (cvRaw.length > MAX_CHARS || postingRaw.length > MAX_CHARS) return errorResponse("long", 413, known);
  const cv = prepare(cvRaw);
  const posting = prepare(postingRaw);
  const lang = detectLang(cv); // only the CV's language matters: the posting needs no language of its own
  if (cv.trim().length < MIN_CHARS || posting.trim().length < MIN_CHARS) return errorResponse("short", 400, known);
  if (!lang) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 });
  if (!canAfford(matchWorstCase(cv, posting, lang))) return dailyResponse(lang); // refused up front: no partial spend, the visitor's slot comes back
  state.paid = true;
  try {
    return Response.json(await matchCv(cv, posting, { extract: extractRequirements, find: findInCv, lang }));
  } catch (e) {
    const err = e instanceof ScoreError ? e : new ScoreError(502, errorText("model", lang));
    if (err.reason === "daily_limit") return dailyResponse(lang);
    return Response.json({ error: err.status === 502 ? errorText("model", lang) : err.message }, { status: err.status, headers: { "Content-Language": lang } });
  }
}

async function match(request: Request, ip: string): Promise<Response> {
  const rate = hit(matches, ip, Date.now(), MATCHES_PER_HOUR); // takes the slot first, so parallel requests cannot all pass
  if (!rate.allowed) {
    const lang = bodyLang((await readCapped(request))?.split(MATCH_DELIMITER)[0] ?? ""); // the language of the CV, when the body says it
    return Response.json({ error: ERROR_RATE[lang], retryAfter: rate.retryAfter }, { status: 429, headers: { "Retry-After": String(rate.retryAfter), "Content-Language": lang } });
  }
  const state = { paid: false };
  const res = await answer(request, state);
  if (!res.ok) release(matches, ip, state.paid); // refused (400, 413, 415, 422) or failed (502): no match was delivered
  return res;
}

export async function POST(request: Request) {
  return match(request, clientIp(request.headers));
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
export const HEAD = notAllowed;
