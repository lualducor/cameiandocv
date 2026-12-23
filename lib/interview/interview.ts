import { STAR_ALL, STAR_PART_NAMES, starSome, EXPIRY_MS, HOLD_MS, INTERVIEW_QUESTIONS, MAX_ANSWER_CHARS, MAX_TRANSCRIPT_CHARS, NOTE_NO_QUOTE, NOTE_NO_RESULT, NOTE_UNASSESSED, TEMPLATES, TYPES } from "./constants.ts";
import type { ErrorCode, QuestionType } from "./constants.ts";
import { checkQuestion } from "./check.ts";
import { askFeedback, askQuestions } from "./model.ts";
import type { Qa, RawItem } from "./model.ts";
import { newInterviewId, sign, verify } from "./sign.ts";
import type { SignedQuestion } from "./sign.ts";
import { locate } from "../match/match.ts";
import { carriesContact } from "../score/text.ts";
import type { CvLang } from "../score/lang.ts";
import { ScoreError } from "../score/model.ts";
import { SCORE_DEADLINE_MS } from "../score/constants.ts";
import { holdFeedback, releaseHold } from "../score/daily-cap.ts";

export class InterviewError extends Error {
  status: number;
  code: ErrorCode;
  retryAfter: number | null;
  constructor(status: number, code: ErrorCode, retryAfter: number | null = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export interface Interview { id: string; exp: number; sig: string; questions: SignedQuestion[] }
/** `keep`: calls of the visitor's hour that must stay free after this one. */
type Taken = { ok: boolean; retryAfter: number; giveBack?: () => Promise<void> };
export type Take = (keep: number) => Taken | Promise<Taken>;

const ALL = Array.from({ length: INTERVIEW_QUESTIONS }, (_, i) => i + 1);
const CHECK_REASON = /^(invalid|empty|length)$/; // the model answered, but unusably: the retry may fix it, and a template can replace it
const TRANSPORT_REASON = /^timeout$/; // retried once, never replaced by a template

/**
 * Call 1: the five questions in ONE model call. Code checks all five; the failed ones are asked once more (the single retry of the interview);
 * a question still failing becomes the fixed template of its type, with no model call. The interview's feedback is held in the daily budget for HOLD_MS before call 1 is admitted (503 daily_limit when the hold does not fit, 503 busy when too many interviews wait for theirs).
 */
export async function createInterview(a: { cv: string; posting: string; lang: CvLang; ctx: string; secret: string; now: number; take: Take }): Promise<Interview> {
  const id = newInterviewId();
  const exp = a.now + EXPIRY_MS;
  const hold = await holdFeedback(id, a.now + HOLD_MS, a.now);
  if (hold !== "held") throw new InterviewError(503, hold === "busy" ? "busy" : "daily_limit");
  try {
    return await ask(a, id, exp);
  } catch (e) {
    await releaseHold(id, a.now); // no interview was delivered: its hold goes back
    throw e;
  }
}

async function ask(a: { cv: string; posting: string; lang: CvLang; ctx: string; secret: string; now: number; take: Take }, id: string, exp: number): Promise<Interview> {
  const deadline = a.now + SCORE_DEADLINE_MS;
  const good = new Map<number, string>();
  let pending = ALL;
  let lastError: ScoreError | null = null;
  for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
    const t = await a.take(1);
    if (!t.ok) {
      if (attempt === 0) throw new InterviewError(429, "budget", t.retryAfter);
      break; // no room for the retry: templates
    }
    lastError = null;
    try {
      const got = await askQuestions(a.cv, a.posting, a.lang, pending, deadline);
      for (const n of pending) {
        const q = got.get(n);
        if (q !== undefined && checkQuestion(q, TYPES[n - 1], a.lang) === null) good.set(n, q.trim());
      }
    } catch (e) {
      if (e instanceof ScoreError && e.refused) await t.giveBack?.();
      if (e instanceof ScoreError && e.reason === "throttled") throw new InterviewError(503, "crowded");
      if (e instanceof ScoreError && e.reason === "daily_limit") {
        if (attempt === 0) throw new InterviewError(503, "daily_limit");
        break; // no room for the retry: templates
      }
      if (!(e instanceof ScoreError) || !(CHECK_REASON.test(e.reason) || TRANSPORT_REASON.test(e.reason))) throw new InterviewError(502, "model");
      lastError = e;
    }
    pending = ALL.filter((n) => !good.has(n));
  }
  if (lastError && TRANSPORT_REASON.test(lastError.reason)) throw new InterviewError(502, "model");
  const questions: SignedQuestion[] = ALL.map((n) => ({ n, type: TYPES[n - 1] as QuestionType, question: good.get(n) ?? TEMPLATES[TYPES[n - 1]][a.lang] }));
  return { id, exp, sig: sign(a.secret, id, exp, a.lang, a.ctx, questions), questions };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bad = () => new InterviewError(400, "invalid_transcript");

/** Call 2 guards, all before any model call: shape, caps, expiry and signature. Returns the verified questions. */
export function checkTranscript(rawInterview: unknown, rawAnswers: unknown, ctx: string, lang: CvLang, secret: string, now: number): { id: string; exp: number; questions: SignedQuestion[]; answers: string[] } {
  if (!isObj(rawInterview) || !Object.keys(rawInterview).every((k) => ["id", "exp", "sig", "questions"].includes(k))) throw bad();
  const { id, exp, sig, questions } = rawInterview;
  if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id) || typeof exp !== "number" || !Number.isSafeInteger(exp) || !Array.isArray(questions) || questions.length !== INTERVIEW_QUESTIONS) throw bad();
  if (!Array.isArray(rawAnswers) || rawAnswers.length !== INTERVIEW_QUESTIONS || !rawAnswers.every((x) => typeof x === "string")) throw bad();
  const qs: SignedQuestion[] = questions.map((q, i) => {
    // n and type are fixed by position: a changed type or order is refused here, and the signature covers them too
    if (!isObj(q) || !Object.keys(q).every((k) => ["n", "type", "question"].includes(k)) || q.n !== i + 1 || q.type !== TYPES[i] || typeof q.question !== "string") throw bad();
    return { n: i + 1, type: TYPES[i] as QuestionType, question: q.question };
  });
  const answers = rawAnswers as string[];
  if (answers.some((x) => x.length > MAX_ANSWER_CHARS)) throw new InterviewError(400, "answer_too_long");
  if (qs.reduce((n, q) => n + q.question.length, 0) + answers.reduce((n, x) => n + x.length, 0) > MAX_TRANSCRIPT_CHARS) throw new InterviewError(400, "transcript_too_long");
  if (answers.some((x) => !x.trim())) throw bad();
  if (exp <= now || !verify(secret, sig, id, exp, lang, ctx, qs)) throw bad();
  return { id, exp, questions: qs, answers };
}

export interface FeedbackItem {
  n: number;
  type: QuestionType;
  quote: string | null; // null: the model's quote was not in the answer; `note` says so
  strength: string | null;
  improve: string | null;
  note?: string;
  star?: { situation: string | null; task: string | null; action: string | null; result: string | null }; // on the STAR answer only; null = missing
}

const NO_TEXT = /^\W*(null|none|n\/a|na|nil|undefined|ninguno|ninguna|nada)?\W*$/i;
// Model free text on the STAR answer that claims a result or an impact is replaced: only code templates say what the answer has. Part names (situation, task, action) are not claims.
const STAR_WORDS = /(?<!\p{L})(results?|impacts?|outcomes?|achieved|resultados?|impactos?|logros?|logr[oó])(?!\p{L})/iu;

function overlaps(hay: string, a: string, b: string | null): boolean {
  if (!b) return false;
  const i = hay.indexOf(a), j = hay.indexOf(b);
  return i >= 0 && j >= 0 && i < j + b.length && j < i + a.length;
}

/** Code decides what the visitor sees: a quote that is not in the answer is dropped for the template, and a STAR part that is not in the answer is missing. */
export function buildFeedback(raw: RawItem[], answers: string[], lang: CvLang): FeedbackItem[] {
  return ALL.map((n) => {
    const m = raw.find((i) => i.n === n);
    const answer = answers[n - 1];
    const quote = m ? locate(answer, m.quote) : null;
    const item: FeedbackItem = m && quote
      ? { n, type: TYPES[n - 1], quote, strength: m.strength, improve: m.improve }
      : { n, type: TYPES[n - 1], quote: null, strength: null, improve: null, note: NOTE_NO_QUOTE[lang] };
    if (item.quote) {
      // the model read the posting, which may be written to plant a link or a phone here
      if (NO_TEXT.test(item.strength ?? "") || carriesContact(item.strength ?? "")) item.strength = NOTE_UNASSESSED[lang];
      if (NO_TEXT.test(item.improve ?? "") || carriesContact(item.improve ?? "")) item.improve = NOTE_UNASSESSED[lang];
    }
    if (TYPES[n - 1] === "star") {
      const part = (s: string | null | undefined) => (s ? locate(answer, s) : null);
      const star = { situation: part(m?.star?.situation), task: part(m?.star?.task), action: part(m?.star?.action), result: part(m?.star?.result) };
      // Code decides nothing about outcomes: a part is shown only as what the visitor said. It is dropped when it overlaps an earlier part, and the result must start after the action starts.
      const kept: string[] = [];
      for (const k of ["situation", "task", "action", "result"] as const) {
        const q = star[k];
        if (q && kept.some((o) => overlaps(answer, q, o))) star[k] = null;
        else if (q) kept.push(q);
      }
      if (star.result && (!star.action || answer.indexOf(star.result) <= answer.indexOf(star.action))) star.result = null;
      item.star = star;
      if (item.quote) {
        if (STAR_WORDS.test(item.strength ?? "")) item.strength = NOTE_UNASSESSED[lang];
        if (STAR_WORDS.test(item.improve ?? "")) item.improve = NOTE_UNASSESSED[lang];
        if (!star.result) item.improve = NOTE_NO_RESULT[lang];
        // a templated strength becomes a fixed line that only names the parts found (no claim about quality); none found keeps "could not assess"
        if (item.strength === NOTE_UNASSESSED[lang]) {
          const found = (["situation", "task", "action", "result"] as const).filter((k) => star[k]).map((k) => STAR_PART_NAMES[lang][k]);
          if (found.length === 4) item.strength = STAR_ALL[lang];
          else if (found.length) item.strength = starSome(found, lang);
        }
      }
    }
    return item;
  });
}

// Interviews whose feedback call was sent: id -> expiry. In memory, pruned on expiry.
// shortcut: per server instance (another instance or a restart forgets it), so a replay there makes a call; the visitor's calls of the hour and the daily budget still bound it.
const used = new Map<string, number>();
export const resetUsed = () => used.clear();

/** Call 2: one feedback call; only one that did not run is sent again. The call is counted before it is made, and the interview id is marked used before the send, so a replay gets 409 with no send. */
export async function giveFeedback(a: { id: string; exp: number; cv: string; posting: string; lang: CvLang; questions: SignedQuestion[]; answers: string[]; now: number; take: Take }): Promise<FeedbackItem[]> {
  for (const [k, e] of used) if (e <= a.now) used.delete(k);
  if (used.has(a.id)) throw new InterviewError(409, "interview_used");
  used.set(a.id, a.exp); // check and mark in one synchronous step: parallel replays cannot all pass
  const t = await a.take(0);
  if (!t.ok) { used.delete(a.id); throw new InterviewError(429, "budget", t.retryAfter); } // nothing was sent
  const qas: Qa[] = a.questions.map((q, i) => ({ n: q.n, question: q.question, answer: a.answers[i] }));
  try {
    return buildFeedback(await askFeedback(a.cv, a.posting, a.lang, qas, a.now + SCORE_DEADLINE_MS, a.id), a.answers, a.lang);
  } catch (e) {
    if (e instanceof ScoreError && (e.refused || e.reason === "daily_limit")) { // nothing ran: the interview stays usable until its expiry, and the call of the hour comes back
      used.delete(a.id);
      await t.giveBack?.();
      if (e.reason === "daily_limit") throw new InterviewError(503, "feedback_daily_limit"); // the hold was over and the day is full
      if (e.reason === "throttled") throw new InterviewError(503, "crowded"); // a held place is held again
    }
    throw new InterviewError(502, "feedback_unavailable");
  }
}
