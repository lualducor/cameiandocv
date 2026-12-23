import { ScoreError } from "./score-client";
import type { Lang } from "./i18n";

export type QuestionType = "fit" | "skill" | "star" | "gap" | "scenario";
export type IQuestion = { n: number; type: QuestionType; question: string };
export type Interview = { id: string; exp: number; sig: string; questions: IQuestion[] };
export type StarParts = { situation: string | null; task: string | null; action: string | null; result: string | null };
export type FeedbackItem = {
  n: number;
  type: QuestionType;
  quote: string | null; // null: the quote was not in the answer; `note` says so
  strength: string | null;
  improve: string | null;
  note?: string;
  star?: StarParts; // the STAR answer only; null = that part is missing
};

// Call 1 can take two model calls (the questions and the one retry), like the match.
const TIMEOUT_MS = 58_000;

async function post(body: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch("/api/interview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ScoreError("network");
  }
  const data = (await res.json().catch(() => null)) as (Record<string, unknown> & { error?: string; code?: string }) | null;
  if (res.status === 429) {
    const n = Number(res.headers.get("retry-after"));
    throw new ScoreError("rate", undefined, res.headers.get("retry-after") && Number.isFinite(n) && n > 0 ? n : null);
  }
  if (res.status === 503 && data?.code === "daily_limit") throw new ScoreError("daily");
  if (res.status === 503 && data?.code === "feedback_daily_limit") throw new ScoreError("feedbackDaily");
  if (res.status === 503 && data?.code === "crowded") throw new ScoreError("crowded");
  if (res.status === 503 && data?.code === "busy") throw new ScoreError("busy");
  if (res.status === 422) throw new ScoreError("language");
  // 400, 413, 415, and the 502 of the feedback carry a message written by the route, in the language sent with the request (the site language at the start).
  if ([400, 409, 413, 415].includes(res.status) || (res.status === 502 && (data?.code === "feedback_unavailable" || data?.code === "secret"))) {
    if (typeof data?.error === "string") throw new ScoreError("server", data.error, null, res.headers.get("content-language"));
  }
  if (!res.ok || !data || data.error) throw new ScoreError("unavailable");
  return data;
}

/** Call 1: the five questions, written at once. */
export async function startInterview(cv: string, posting: string, lang: Lang): Promise<Interview> {
  const data = await post({ cv, lang, ...(posting.trim() && { posting }) });
  if (data.kind !== "questions") throw new ScoreError("unavailable");
  return data.interview as Interview;
}

/** Call 2: feedback on the five answers. A failure keeps the answers on the page: the caller does not clear them. */
export async function getFeedback(cv: string, posting: string, lang: Lang, interview: Interview, answers: string[]): Promise<FeedbackItem[]> {
  const data = await post({ cv, lang, ...(posting.trim() && { posting }), interview, answers });
  if (data.kind !== "feedback") throw new ScoreError("unavailable");
  return data.items as FeedbackItem[];
}
