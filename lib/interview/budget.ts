import { CALLS_PER_HOUR } from "./constants.ts";
import { RATE_MAX_KEYS, RATE_WINDOW_MS } from "../score/rate-limit.ts";

// shortcut: in-memory per instance; a restart or a second instance resets it; move to a shared store if traffic grows
// Real worst case per visitor per hour = 3 x (number of instances + restarts in that hour). Amplify Gen 3 compute scales instances on its own, so this count is not a hard bound:
// the USD 20 Bedrock budget with the APPLY_IAM_POLICY deny at 100% is.
const calls = new Map<string, { start: number; count: number }>();

/** Takes one model call of the visitor's hour BEFORE the call is made, so failed and retried calls count too. `keep` calls stay free for later (the feedback). */
export function takeCall(ip: string, now: number, keep = 0): { ok: boolean; retryAfter: number } {
  for (const [k, v] of calls) {
    if (now - v.start >= RATE_WINDOW_MS) calls.delete(k);
    else break; // insertion order is window-start order
  }
  let e = calls.get(ip);
  if (!e) {
    while (calls.size >= RATE_MAX_KEYS) calls.delete(calls.keys().next().value as string);
    e = { start: now, count: 0 };
    calls.set(ip, e);
  }
  if (e.count + keep >= CALLS_PER_HOUR) return { ok: false, retryAfter: Math.max(1, Math.ceil((e.start + RATE_WINDOW_MS - now) / 1000)) };
  e.count++;
  return { ok: true, retryAfter: 0 };
}
