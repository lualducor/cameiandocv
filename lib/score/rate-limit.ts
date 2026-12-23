import { isIP } from "node:net";

// The RATE_LIMIT override exists so the stability and guard scripts can run locally; production leaves it unset.
export function rateLimit(): number {
  const n = Number(process.env.RATE_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : 1;
}
export const RATE_WINDOW_MS = 3_600_000;
export const RATE_MAX_KEYS = 10_000;

// Paid failures (a 502 after model calls) per visitor per hour; they give the slot back but count here, so nobody loops paid calls for free.
export const FAILED_MAX = 3;

export type RateMap = Map<string, { start: number; count: number; failed: number }>;

// shortcut: per-instance memory, best effort; the provider's daily spend cap is the hard limit, move to a shared store if instances multiply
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

/** Gives the slot back: the request was refused or failed. `paid` = model calls were made, which count toward FAILED_MAX. */
export function release(map: RateMap, ip: string, paid: boolean): void {
  const entry = map.get(ip);
  if (!entry) return;
  if (entry.count > 0) entry.count--;
  if (paid) entry.failed++;
}

// The visitor's key: IPv4 written inside IPv6 is that IPv4; other IPv6 is its /64, since one line holds a whole one.
function network(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const short = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1); // canonical: hex groups, one "::"
  const [head, tail] = short.split("::").map((part) => (part ? part.split(":") : []));
  const g = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail] : head;
  if (g.slice(0, 6).join(":") !== "0:0:0:0:0:ffff") return `${g.slice(0, 4).join(":")}::/64`;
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
