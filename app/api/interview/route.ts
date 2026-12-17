import { ERROR_LANG, MAX_CHARS, MIN_CHARS } from "../../../lib/score/constants.ts";
import { MAX_BODY_BYTES, readCapped } from "../../../lib/score/body.ts";
import { detectLang } from "../../../lib/score/lang.ts";
import { clientIp, hit, release } from "../../../lib/score/rate-limit.ts";
import type { RateMap } from "../../../lib/score/rate-limit.ts";
import { prepare } from "../../../lib/score/text.ts";
import { takeCall } from "../../../lib/interview/budget.ts";
import { ERRORS, MIN_SECRET_BYTES } from "../../../lib/interview/constants.ts";
import type { ErrorCode } from "../../../lib/interview/constants.ts";
import { InterviewError, checkTranscript, createInterview, giveFeedback } from "../../../lib/interview/interview.ts";
import { contextHash } from "../../../lib/interview/sign.ts";

const interviews: RateMap = new Map(); // its own map: a new interview never uses the visitor's score or match of the hour
type L = "es" | "en";

function fail(code: ErrorCode, status: number, lang: L, headers: Record<string, string> = {}): Response {
  const retryAfter = Number(headers["Retry-After"]);
  return Response.json({ error: ERRORS[code][lang], code, ...(retryAfter > 0 && { retryAfter }) }, { status, headers: { "Content-Language": lang, ...headers } });
}

/** The secret must exist; in production it must also hold at least 32 bytes. Never read at module load, never logged. */
function secret(): string | null {
  const s = process.env.INTERVIEW_SECRET ?? "";
  if (!s || (process.env.NODE_ENV === "production" && Buffer.byteLength(s) < MIN_SECRET_BYTES)) return null;
  return s;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `state.paid` is set once the first model call is taken: only then does a failed first call count toward the failure cap. */
async function answer(request: Request, ip: string, state: { first: boolean; paid: boolean }): Promise<Response> {
  const type = request.headers.get("content-type");
  if (type === null || !type.trim().toLowerCase().startsWith("application/json")) return fail("type", 415, "en");
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return fail("long", 413, "en");
  const text = await readCapped(request); // never stored or logged
  if (text === null) return fail("long", 413, "en");
  let body: unknown;
  try { body = JSON.parse(text); } catch { return fail("format", 400, "en"); }
  if (!isObj(body) || !Object.keys(body).every((k) => ["cv", "posting", "interview", "answers", "lang"].includes(k)) || typeof body.cv !== "string"
    || (body.posting !== undefined && body.posting !== null && typeof body.posting !== "string")) return fail("format", 400, "en");
  // The interview language is the site's setting, sent by the page. Anything else is refused; it is never guessed from the CV.
  if (body.lang !== "en" && body.lang !== "es") return fail("format", 400, "en");
  const known: L = body.lang;
  const cvRaw = body.cv, postingRaw = body.posting ?? "";
  if (!cvRaw.trim()) return fail("empty", 400, "en");
  if (cvRaw.length > MAX_CHARS || postingRaw.length > MAX_CHARS) return fail("long", 413, known);
  const cv = prepare(cvRaw), posting = prepare(postingRaw);
  if (cv.trim().length < MIN_CHARS || (posting.trim() !== "" && posting.trim().length < MIN_CHARS)) return fail("short", 400, known);
  const lang = known;
  if (!detectLang(cv)) return Response.json({ error: ERROR_LANG, code: "unsupported_language" }, { status: 422 }); // a CV in neither language is still refused, as in the score
  const key = secret();
  if (!key) {
    console.error("interview: secret_unset_or_short");
    return fail("secret", 502, lang);
  }
  const now = Date.now();
  const take = (keep: number) => { const t = takeCall(ip, now, keep); if (t.ok) state.paid = true; return t; };
  const ctx = contextHash(cv, posting);
  try {
    if (body.interview === undefined && body.answers === undefined) {
      // call 1: a new interview, counted once per visitor per hour
      state.first = true;
      const rate = hit(interviews, ip, now); // takes the slot first, so parallel requests cannot all pass
      if (!rate.allowed) { state.first = false; return fail("rate", 429, lang, { "Retry-After": String(rate.retryAfter) }); }
      const iv = await createInterview({ cv, posting, lang, ctx, secret: key, now, take });
      return Response.json({ kind: "questions", lang, interview: { id: iv.id, exp: iv.exp, sig: iv.sig, questions: iv.questions } }, { headers: { "Content-Language": lang } });
    }
    // call 2: feedback on the five answers; every guard runs before the model
    const { id, exp, questions, answers } = checkTranscript(body.interview, body.answers, ctx, lang, key, now);
    const items = await giveFeedback({ id, exp, cv, posting, lang, questions, answers: answers.map(prepare), now, take });
    return Response.json({ kind: "feedback", lang, items }, { headers: { "Content-Language": lang } });
  } catch (e) {
    const err = e instanceof InterviewError ? e : new InterviewError(502, "model");
    if (!(e instanceof InterviewError)) console.error("interview: unexpected");
    const headers: Record<string, string> = err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {};
    return fail(err.code, err.status, lang, headers);
  }
}

async function interview(request: Request, ip: string): Promise<Response> {
  const state = { first: false, paid: false };
  const res = await answer(request, ip, state);
  if (state.first && !res.ok) release(interviews, ip, state.paid); // the interview was not delivered: the slot comes back (a failure after model calls counts toward the failure cap)
  return res;
}

export async function POST(request: Request) {
  return interview(request, clientIp(request.headers));
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = notAllowed;
export const HEAD = notAllowed;
