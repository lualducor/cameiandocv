import { MATCH_DELIMITER } from "../../lib/match/constants.ts";
import { ScoreError } from "./score-client";

export type MatchKind = "required" | "nice";
export type MatchResult = {
  lang: "es" | "en";
  percent: number | null; // null: no requirements found in the posting
  met: { requirement: string; kind: MatchKind; cvLine: string }[];
  missing: { requirement: string; kind: MatchKind }[];
  fixes: string[]; // fixes[i] belongs to missing[i]
};

// Longer than the route's 55 s budget and under the platform's 60 s, like the score's.
const TIMEOUT_MS = 58_000;

export async function matchPosting(cv: string, posting: string): Promise<MatchResult> {
  let res: Response;
  try {
    res = await fetch("/api/match", { method: "POST", headers: { "content-type": "text/plain" }, body: cv + MATCH_DELIMITER + posting, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ScoreError("network");
  }
  const data = (await res.json().catch(() => null)) as (MatchResult & { error?: string }) | null;
  if (res.status === 429) {
    const n = Number(res.headers.get("retry-after"));
    throw new ScoreError("rate", undefined, res.headers.get("retry-after") && Number.isFinite(n) && n > 0 ? n : null);
  }
  if (res.status === 503 && (data as { code?: string } | null)?.code === "daily_limit") throw new ScoreError("daily");
  if (res.status === 503 && (data as { code?: string } | null)?.code === "crowded") throw new ScoreError("crowded");
  if (res.status === 422) throw new ScoreError("language");
  // 400, 413 and 415 carry a message written by the route, in the language of the CV when it is known.
  if ([400, 413, 415].includes(res.status) && typeof data?.error === "string") throw new ScoreError("server", data.error, null, res.headers.get("content-language"));
  if (!res.ok || !data || data.error) throw new ScoreError("unavailable");
  return data;
}
