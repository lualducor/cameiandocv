import { CALLS_PER_HOUR } from "./constants.ts";
import { takeSlot } from "../score/rate-limit.ts";
import type { RateMap } from "../score/rate-limit.ts";

const calls: RateMap = new Map(); // used only when the shared table is unset or fails

/** Takes one model call of the visitor's hour BEFORE the call is made, so failed and retried calls count too. `keep` calls stay free for later (the feedback). */
export async function takeCall(ip: string, now: number, keep = 0): Promise<{ ok: boolean; retryAfter: number }> {
  const { allowed, retryAfter } = await takeSlot("interview-calls", calls, ip, now, CALLS_PER_HOUR - keep);
  return { ok: allowed, retryAfter };
}
