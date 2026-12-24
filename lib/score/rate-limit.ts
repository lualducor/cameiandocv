import { isIP } from "node:net";
import { corrected, counted, visitorKey, write } from "./counters.ts";

// The RATE_LIMIT override exists so the stability and guard scripts can run locally; production leaves it unset, and each route keeps its own `limit`.
export function rateLimit(limit = 1): number {
  const n = Number(process.env.RATE_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : limit;
}
export const RATE_WINDOW_MS = 3_600_000;
export const RATE_MAX_KEYS = 10_000;

// Paid failures (a 502 after model calls) per visitor per hour that give the slot back but count here, so nobody loops paid calls for free: the interview, which has one slot. A paid score or match keeps its slot.
export const FAILED_MAX = 3;

export type RateMap = Map<string, { start: number; count: number; failed: number }>;

export interface Slot { allowed: boolean; retryAfter: number; giveBack: (paid: boolean) => Promise<void> }

// Refusals of the last seconds: key -> until, and the `max` it was refused with. A visitor who insists costs no write, and cannot throttle the item to be counted in memory.
const REFUSED_MS = 3000;
const refused = new Map<string, { until: number; max: number }>();
export const resetRefused = () => refused.clear();
export const refusedSize = () => refused.size;
function remember(k: string, max: number): false {
  refused.delete(k); // so the oldest refusal stays first
  if (refused.size >= RATE_MAX_KEYS) refused.delete(refused.keys().next().value as string);
  refused.set(k, { until: performance.now() + REFUSED_MS, max });
  return false;
}

/** Takes one of the visitor's `max` slots of the clock hour on `route`, counted once for all instances; `map` counts instead when the table is unset or fails.
 *  `giveBack` returns the slot where it was taken: the request was refused or failed. `paid` = model calls were made, which count toward FAILED_MAX. */
export const takeSlot = (route: string, map: RateMap, ip: string, now: number, max = rateLimit()): Promise<Slot> =>
  counted(async () => {
    const hour = Math.floor(now / RATE_WINDOW_MS);
    const k = visitorKey(route, hour, ip), known = refused.get(k);
    const ok = known && performance.now() < known.until && max <= known.max ? false : (await write(k, "SET #exp = :exp ADD #n :one",
      "(attribute_not_exists(#n) OR #n < :max) AND (attribute_not_exists(#failed) OR #failed < :failures)",
      { ":exp": (hour + 2) * 3600, ":one": 1, ":max": max, ":failures": Math.max(FAILED_MAX, max) })).ok || remember(k, max);
    return {
      allowed: ok, retryAfter: ok ? 0 : Math.ceil(((hour + 1) * RATE_WINDOW_MS - now) / 1000),
      giveBack: async (paid) => {
        await corrected(() => write(k, `ADD #n :back${paid ? ", #failed :one" : ""}`, "#n > :zero", { ":back": -1, ":zero": 0, ...(paid && { ":one": 1 }) }, false));
        refused.delete(k);
      },
    };
  }, () => ({ ...hit(map, ip, now, max), giveBack: async (paid) => release(map, ip, paid) }));

// The count in this instance's memory, for local runs and for when the table fails.
// Fixed window per IP. Returns seconds to wait when refused, else 0. A request takes its slot here (so parallel requests cannot all pass); `release` gives it back when no score was delivered.
export function hit(map: RateMap, ip: string, now: number, max = rateLimit()): { allowed: boolean; retryAfter: number } {
  for (const [k, v] of map) {
    if (now - v.start >= RATE_WINDOW_MS) map.delete(k);
    else break; // insertion order is window-start order, so the rest are live
  }
  let entry = map.get(ip);
  if (!entry) {
    while (map.size >= RATE_MAX_KEYS) map.delete(map.keys().next().value as string);
    entry = { start: now, count: 0, failed: 0 };
    map.set(ip, entry);
  }
  if (entry.count < max && entry.failed < Math.max(FAILED_MAX, max)) {
    entry.count++;
    return { allowed: true, retryAfter: 0 };
  }
  return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.start + RATE_WINDOW_MS - now) / 1000)) };
}

// Every request of a visitor to a score, match or interview route, refused ones included, in this instance's memory: a refused one gives its slot back, so without this it could repeat its CPU cost without end.
// Far above what a few people behind one address send. shortcut: each instance counts alone, count on the shared table if refused floods are seen across many.
const REQUESTS_PER_HOUR = 60;
export const takeRequest = (map: RateMap, ip: string, now: number) => hit(map, ip, now, Math.max(REQUESTS_PER_HOUR, rateLimit()));

/** Gives the slot back: the request was refused or failed. `paid` = model calls were made, which count toward FAILED_MAX. */
export function release(map: RateMap, ip: string, paid: boolean): void {
  const entry = map.get(ip);
  if (!entry) return;
  if (entry.count > 0) entry.count--;
  if (paid) entry.failed++;
}

// The visitor's key: IPv4 written inside IPv6 is that IPv4; other IPv6 is its /56, since one home line can hold a whole one.
function network(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const short = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1); // canonical: hex groups, one "::"
  const [head, tail] = short.split("::").map((part) => (part ? part.split(":") : []));
  const g = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail] : head;
  if (g.slice(0, 6).join(":") !== "0:0:0:0:0:ffff") return `${g.slice(0, 3).join(":")}:${(parseInt(g[3], 16) & 0xff00).toString(16)}::/56`;
  return g.slice(6).flatMap((x) => [parseInt(x, 16) >> 8, parseInt(x, 16) & 255]).join(".");
}

// "1.2.3.4:5678", "[2001:db8::1]:5678" or "2001:db8::1:5678" -> the visitor's key.
function viewerIp(v: string): string {
  if (v.startsWith("[") && v.includes("]")) return network(v.slice(1, v.indexOf("]")));
  const whole = network(v);
  if (isIP(v) === 6 && isIP(whole) === 4) return whole; // "::ffff:102:304" ends in digits but has no port
  const address = /^(.*):\d+$/.exec(v)?.[1];
  return address && isIP(address) ? network(address) : whole;
}

// The client can write the first x-forwarded-for entry; the proxy appends the last one.
export function clientIp(headers: Headers): string {
  const viewer = headers.get("cloudfront-viewer-address")?.trim();
  if (viewer) return viewerIp(viewer);
  const ip = headers.get("x-forwarded-for")?.split(",").pop()?.trim() || headers.get("x-real-ip")?.trim();
  return ip ? viewerIp(ip) : "unknown";
}
