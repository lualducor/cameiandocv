export type Criterion = {
  id: string;
  name: string;
  points: number;
  max: number;
  summary: string;
  fixes: string[];
};
export type ScoreResult = { total: number; criteria: Criterion[]; error?: string };

export type ScoreErrorKind = "network" | "unavailable" | "server";
export class ScoreError extends Error {
  constructor(public kind: ScoreErrorKind, message?: string) {
    super(message ?? kind);
  }
}

const TIMEOUT_MS = 30_000; // longer than the route's model timeout; shown as the network copy

export async function scoreCv(text: string): Promise<ScoreResult> {
  let res: Response;
  try {
    res = await fetch("/api/score", { method: "POST", headers: { "content-type": "text/plain" }, body: text, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ScoreError("network");
  }
  const data = (await res.json().catch(() => null)) as ScoreResult | null;
  // 400, 413, 415 and 429 carry a Spanish message written by the route; show it as is.
  if ([400, 413, 415, 429].includes(res.status) && typeof data?.error === "string") throw new ScoreError("server", data.error);
  if (!res.ok || !data || data.error) throw new ScoreError("unavailable");
  return data;
}
