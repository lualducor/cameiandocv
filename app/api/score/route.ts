import { ERROR_LANG, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { MAX_BODY_BYTES, readCapped } from "../../../lib/score/body.ts";
import { crowdedResponse, dailyResponse, errorResponse, errorText } from "../../../lib/score/errors.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { canAfford } from "../../../lib/score/daily-cap.ts";
import { ScoreError, callModel, scoreWorstCase } from "../../../lib/score/model.ts";
import { clientIp, rateLimit, takeRequest, takeSlot } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { scoreCv } from "../../../lib/score/score.ts";
import { prepare } from "../../../lib/score/text.ts";

const ERROR_RATE = "Solo puedes hacer tres análisis por hora. Vuelve en una hora.";
const SCORES_PER_HOUR = 3; // delivered scores per visitor per hour; the visitor texts say three. Many people can share one address
const visits: RateMap = new Map();
const requests: RateMap = new Map();
const tooMany = (retryAfter: number) => Response.json({ error: ERROR_RATE, retryAfter }, { status: 429, headers: { "Retry-After": String(retryAfter) } });

/** A delivered score and a paid failure keep the visitor's slot; `paid`: a model call may have run. */
async function answer(request: Request, state: { paid: boolean }): Promise<Response> {
  const type = request.headers.get("content-type");
  if (type !== null && !type.trim().toLowerCase().startsWith("text/plain")) return errorResponse("type", 415, null);
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return errorResponse("long", 413, null);
  const text = await readCapped(request); // never stored or logged
  if (text === null) return errorResponse("long", 413, null);
  if (!text.trim()) return errorResponse("empty", 400, null);
  if (text.length > MAX_CHARS) return errorResponse("long", 413, detectLang(prepare(text.slice(0, 5000))));
  const prepared = prepare(text);
  const lang = detectLang(prepared); // by code, no model call
  if (prepared.trim().length < MIN_CHARS) return errorResponse("short", 400, lang);
  if (!lang) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 });
  if (!await canAfford(scoreWorstCase(prepared, lang))) return dailyResponse(lang); // refused up front: no partial spend, the visitor's slot comes back
  state.paid = true;
  try {
    return Response.json(await scoreCv(text, { callModel, lang }));
  } catch (e) {
    const err = e instanceof ScoreError ? e : new ScoreError(502, errorText("model", lang));
    state.paid = !err.refused; // refused in the end (mostly throttling): the try comes back, even if an earlier call of it ran
    if (err.reason === "daily_limit") return dailyResponse(lang);
    if (err.reason === "throttled") return crowdedResponse(lang);
    // the model layer throws the Spanish text; the CV's language decides what the visitor reads
    return Response.json({ error: err.status === 502 ? errorText("model", lang) : err.message }, { status: err.status, headers: { "Content-Language": lang } });
  }
}

async function score(request: Request, ip: string): Promise<Response> {
  const all = takeRequest(requests, ip, Date.now());
  if (!all.allowed) return tooMany(all.retryAfter);
  const rate = await takeSlot("score", visits, ip, Date.now(), rateLimit(SCORES_PER_HOUR)); // takes the slot first, so parallel requests cannot all pass
  if (!rate.allowed) return tooMany(rate.retryAfter);
  const state = { paid: false };
  const res = await answer(request, state);
  if (!res.ok && !state.paid) await rate.giveBack(false); // the input was refused (400, 413, 415, 422), the day had no room, or Bedrock refused the calls in the end, even if an earlier one ran. Any other failure after a call keeps the slot
  return res;
}

// Node.js runtime is the default; `export const runtime` is refused with cacheComponents on.
export async function POST(request: Request) {
  return score(request, clientIp(request.headers));
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
export const HEAD = notAllowed;
