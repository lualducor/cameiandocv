export type Criterion = {
  id: string;
  name: string;
  points: number;
  max: number;
  summary: string;
  fixes: string[];
};
export type CvLang = "es" | "en";
export type ScoreResult = { lang: CvLang; total: number; criteria: Criterion[]; error?: string };

export type ScoreErrorKind = "network" | "unavailable" | "server" | "rate" | "language" | "daily" | "feedbackDaily" | "busy" | "crowded";
export class ScoreError extends Error {
  // retryAfter: seconds from the Retry-After header of a 429, null when the header is missing or not a number
  constructor(public kind: ScoreErrorKind, message?: string, public retryAfter: number | null = null, public lang: string | null = null) {
    super(message ?? kind);
  }
}

// Longer than the route's 55 s budget (SCORE_DEADLINE_MS) and under the platform's 60 s, so the visitor sees the route's own error, not the network copy.
const TIMEOUT_MS = 58_000;

export async function scoreCv(text: string): Promise<ScoreResult> {
  let res: Response;
  try {
    res = await fetch("/api/score", { method: "POST", headers: { "content-type": "text/plain" }, body: text, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ScoreError("network");
  }
  const data = (await res.json().catch(() => null)) as ScoreResult | null;
  if (res.status === 429) {
    const n = Number(res.headers.get("retry-after"));
    throw new ScoreError("rate", undefined, res.headers.get("retry-after") && Number.isFinite(n) && n > 0 ? n : null);
  }
  if (res.status === 503 && (data as { code?: string } | null)?.code === "daily_limit") throw new ScoreError("daily");
  if (res.status === 503 && (data as { code?: string } | null)?.code === "crowded") throw new ScoreError("crowded");
  if (res.status === 422) throw new ScoreError("language"); // the text is in neither Spanish nor English: the page words it in the interface language
  // 400, 413 and 415 carry a message written by the route, in the CV's language when it is known (Spanish otherwise); show it as is.
  if ([400, 413, 415].includes(res.status) && typeof data?.error === "string") throw new ScoreError("server", data.error, null, res.headers.get("content-language"));
  if (!res.ok || !data || data.error) throw new ScoreError("unavailable");
  return data;
}
