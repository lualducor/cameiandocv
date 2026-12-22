import { ScoreError } from "./score-client";

export type Job = { id: string; title: string; employer: string; location: string; url: string; last_seen_at: string; text: string };
export type JobsResult = { kind: "jobs"; date: string; jobs: Job[] } | { kind: "question"; date: string; abroad?: boolean };

export async function searchJobs(cv: string, role?: string): Promise<JobsResult> {
  let res: Response;
  try {
    res = await fetch("/api/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cv, role }), signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ScoreError("network");
  }
  if (res.status === 429) {
    const n = Number(res.headers.get("retry-after"));
    throw new ScoreError("rate", undefined, Number.isFinite(n) && n > 0 ? n : null);
  }
  const data = (await res.json().catch(() => null)) as JobsResult | null;
  if (!res.ok || !data) throw new ScoreError("unavailable");
  return data;
}

/** The posting as it goes into the match and interview text boxes. */
export const postingText = (job: Job): string => `${[job.title, job.employer, job.location].filter(Boolean).join("\n")}\n\n${job.text}`;
