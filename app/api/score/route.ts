import { ERROR_EMPTY, ERROR_LANG, ERROR_MODEL, ERROR_TOO_LONG, ERROR_TOO_SHORT, ERROR_TYPE, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { ScoreError, callModel } from "../../../lib/score/model.ts";
import { clientIp, hit, release } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { scoreCv } from "../../../lib/score/score.ts";
import { prepare } from "../../../lib/score/text.ts";

const MAX_BODY_BYTES = 200_000;
const ERROR_RATE = "Solo puedes hacer un análisis por hora. Vuelve en una hora.";
const visits: RateMap = new Map();

/** The body as text, or null as soon as it passes MAX_BODY_BYTES (the stream is cancelled, never read to the end). */
async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Only a delivered score keeps the visitor's slot; `paid` is set once model calls start. */
async function answer(request: Request, state: { paid: boolean }): Promise<Response> {
  const type = request.headers.get("content-type");
  if (type !== null && !type.trim().toLowerCase().startsWith("text/plain")) return Response.json({ error: ERROR_TYPE }, { status: 415 });
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return Response.json({ error: ERROR_TOO_LONG }, { status: 413 });
  const text = await readCapped(request); // never stored or logged
  if (text === null) return Response.json({ error: ERROR_TOO_LONG }, { status: 413 });
  if (!text.trim()) return Response.json({ error: ERROR_EMPTY }, { status: 400 });
  if (text.length > MAX_CHARS) return Response.json({ error: ERROR_TOO_LONG }, { status: 413 });
  const prepared = prepare(text);
  if (prepared.trim().length < MIN_CHARS) return Response.json({ error: ERROR_TOO_SHORT }, { status: 400 });
  const lang = detectLang(prepared); // by code, no model call
  if (!lang) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 });
  state.paid = true;
  try {
    return Response.json(await scoreCv(text, { callModel, lang }));
  } catch (e) {
    const err = e instanceof ScoreError ? e : new ScoreError(502, ERROR_MODEL);
    return Response.json({ error: err.message }, { status: err.status });
  }
}

async function score(request: Request, ip: string): Promise<Response> {
  const rate = hit(visits, ip, Date.now()); // takes the slot first, so parallel requests cannot all pass
  if (!rate.allowed) return Response.json({ error: ERROR_RATE }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
  const state = { paid: false };
  const res = await answer(request, state);
  if (!res.ok) release(visits, ip, state.paid); // refused (400, 413, 415, 422) or failed (502): no score was delivered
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
