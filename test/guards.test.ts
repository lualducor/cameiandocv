import assert from "node:assert/strict";
import test from "node:test";
import { DELETE, GET, POST } from "../app/api/score/route.ts";
import { RATE_MAX_KEYS, RATE_WINDOW_MS, clientIp, hit } from "../lib/score/rate-limit.ts";
import type { RateMap } from "../lib/score/rate-limit.ts";

test("1 allowed, the 2nd refused with Retry-After", () => {
  const m: RateMap = new Map();
  assert.equal(hit(m, "1.1.1.1", 1000).allowed, true);
  const r = hit(m, "1.1.1.1", 2000);
  assert.equal(r.allowed, false);
  assert.equal(r.retryAfter, Math.ceil((1000 + RATE_WINDOW_MS - 2000) / 1000));
});

test("window resets after an hour", () => {
  const m: RateMap = new Map();
  hit(m, "a", 0);
  hit(m, "a", 0);
  assert.equal(hit(m, "a", RATE_WINDOW_MS - 1).allowed, false);
  assert.equal(hit(m, "a", RATE_WINDOW_MS).allowed, true);
});

test("two IPs do not share a count", () => {
  const m: RateMap = new Map();
  hit(m, "a", 0);
  hit(m, "a", 0);
  assert.equal(hit(m, "b", 0).allowed, true);
});

test("visitor IP: cloudfront-viewer-address, else the last x-forwarded-for entry, else x-real-ip, else unknown", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 8.8.8.8", "x-real-ip": "7.7.7.7" })), "8.8.8.8");
  assert.equal(clientIp(new Headers({ "x-real-ip": "7.7.7.7" })), "7.7.7.7");
  assert.equal(clientIp(new Headers()), "unknown");
});

test("visitor IP: a forged first x-forwarded-for entry does not change the bucket", () => {
  const key = (xff: string) => clientIp(new Headers({ "x-forwarded-for": xff }));
  assert.equal(key("1.1.1.1, 5.6.7.8"), key("2.2.2.2, 5.6.7.8"));
  assert.equal(key("forged, 1.1.1.1, 5.6.7.8"), "5.6.7.8");
});

test("visitor IP: cloudfront-viewer-address wins, IPv4 and IPv6 forms", () => {
  const h = (v: string) => new Headers({ "cloudfront-viewer-address": v, "x-forwarded-for": "9.9.9.9, 8.8.8.8", "x-real-ip": "7.7.7.7" });
  assert.equal(clientIp(h("1.2.3.4:5678")), "1.2.3.4");
  assert.equal(clientIp(h("[2001:db8::1]:5678")), "2001:db8::1");
});

test("map is capped at 10 000 keys, oldest dropped", () => {
  const m: RateMap = new Map();
  for (let i = 0; i < RATE_MAX_KEYS + 5; i++) hit(m, `ip${i}`, 0);
  assert.equal(m.size, RATE_MAX_KEYS);
  assert.ok(!m.has("ip0") && m.has(`ip${RATE_MAX_KEYS + 4}`));
});

test("expired entries are dropped when the map is touched", () => {
  const m: RateMap = new Map();
  hit(m, "old", 0);
  hit(m, "new", RATE_WINDOW_MS);
  assert.ok(!m.has("old"));
});

const post = (ip: string, body: string, headers: Record<string, string> = {}) =>
  POST(new Request("http://x/api/score", { method: "POST", body, headers: { "x-forwarded-for": ip, ...headers } }));

test("route: 429 on the 2nd with the Spanish body and Retry-After", async () => {
  assert.equal((await post("route-a", "")).status, 400);
  const res = await post("route-a", "");
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
  assert.deepEqual(await res.json(), { error: "Solo puedes hacer un análisis por hora. Vuelve en una hora." });
});

test("route: content-length over 200 000 gives 413 without reading the body", async () => {
  const req = new Request("http://x/api/score", { method: "POST", body: "x", headers: { "x-forwarded-for": "route-b", "content-length": "200001" } });
  let read = false;
  req.text = async () => { read = true; return ""; };
  assert.equal((await POST(req)).status, 413);
  assert.equal(read, false);
});

test("RATE_LIMIT env: a positive integer is used, anything else gives 1", () => {
  const prev = process.env.RATE_LIMIT;
  try {
    process.env.RATE_LIMIT = "3";
    const m: RateMap = new Map();
    for (let i = 0; i < 3; i++) assert.equal(hit(m, "env", 0).allowed, true);
    assert.equal(hit(m, "env", 0).allowed, false);
    for (const bad of ["0", "-2", "abc", "1.5", ""]) {
      process.env.RATE_LIMIT = bad;
      const k: RateMap = new Map();
      assert.equal(hit(k, "x", 0).allowed, true);
      assert.equal(hit(k, "x", 0).allowed, false, `RATE_LIMIT=${bad}`);
    }
  } finally {
    if (prev === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prev;
  }
});

test("route: other methods answer 405", async () => {
  assert.equal(GET().status, 405);
  assert.equal(DELETE().status, 405);
});

test("no CV text reaches console.* on a scored request or any error path", async () => {
  const MARK = "MARCADOR-LOG-9C1D";
  const lines: string[] = [];
  const names = ["log", "info", "warn", "error", "debug"] as const;
  const real = names.map((n) => console[n]);
  names.forEach((n) => { console[n] = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); }; });
  const realFetch = globalThis.fetch;
  const key = process.env.OPENROUTER_API_KEY;
  try {
    const cv = `${MARK} Ana Prueba analista ficticia ${"con experiencia en reportes y bases de datos. ".repeat(6)}`;
    delete process.env.OPENROUTER_API_KEY;
    await post("log-1", cv); // 503 no key
    await post("log-1", ""); // 400
    await post("log-1", `${MARK}${"a".repeat(30001)}`); // 413 chars
    await post("log-1", cv, { "content-length": "200001" }); // 413 bytes
    process.env.OPENROUTER_API_KEY = "test-key";
    globalThis.fetch = (async () => new Response(`${MARK}`, { status: 500 })) as typeof fetch;
    await post("log-1", cv); // model HTTP failure
    globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: `{"x":"${MARK}"` } }] }))) as typeof fetch;
    await post("log-1", cv); // unparsable answer
    for (let i = 0; i < 2; i++) await post("log-2", cv); // 2nd is the 429 path
  } finally {
    names.forEach((n, i) => { console[n] = real[i]; });
    globalThis.fetch = realFetch;
    if (key === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = key;
  }
  assert.ok(!lines.some((l) => l.includes(MARK)), "CV text was logged");
});

const CV_OK = "Ana Prueba, analista de datos ficticia. ".repeat(8);

test("visitor IP: the bucket key for the headers the route tests send", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "rl-a" })), "rl-a");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "rl-b", "cloudfront-viewer-address": "1.2.3.4:5678" })), "1.2.3.4");
});

test("route: a content-type that is not text/plain gives 415, text/plain and none pass", async () => {
  for (const type of ["application/json", "multipart/form-data; boundary=x"]) {
    const r = await post(`ct-a-${type}`, CV_OK, { "content-type": type }); // one key per request: limit is 1
    assert.equal(r.status, 415);
    assert.deepEqual(await r.json(), { error: "Envía el texto de la hoja de vida como texto plano." });
  }
  assert.notEqual((await post("ct-b", CV_OK, { "content-type": "text/plain; charset=utf-8" })).status, 415);
  const noType = new Request("http://x/api/score", { method: "POST", body: new Blob([CV_OK]), headers: { "x-forwarded-for": "ct-c" } });
  noType.headers.delete("content-type");
  assert.notEqual((await POST(noType)).status, 415);
});

test("route: under 200 characters after cleaning gives 400 and no model call; 200 goes on", async () => {
  const realFetch = globalThis.fetch;
  const key = process.env.OPENROUTER_API_KEY;
  let calls = 0;
  process.env.OPENROUTER_API_KEY = "test-key";
  globalThis.fetch = (async () => { calls++; return new Response("{}", { status: 500 }); }) as typeof fetch;
  try {
    const short = `${"a".repeat(150)}<b></b><!-- ${"c".repeat(300)} -->\u200B\u200B${"b".repeat(40)}`; // 190 visible characters
    const r = await post("short-a", short); // each request below has its own key: limit is 1
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "El texto es muy corto para ser una hoja de vida. Revisa el archivo." });
    assert.equal(calls, 0);
    assert.equal((await post("short-b", "a".repeat(199))).status, 400);
    assert.equal(calls, 0);
    assert.equal((await post("short-c", "a".repeat(200))).status, 502); // reaches the (failing) model
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = realFetch;
    if (key === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = key;
  }
});

test("route: a body that never ends answers 413 without consuming it", async () => {
  let pulls = 0;
  let cancelled = false;
  const chunk = new Uint8Array(65_536).fill(97);
  const body = new ReadableStream<Uint8Array>({
    pull(c) { pulls++; if (pulls > 100_000) c.error(new Error("consumed without a cap")); else c.enqueue(chunk); },
    cancel() { cancelled = true; },
  });
  const req = new Request("http://x/api/score", { method: "POST", body, duplex: "half", headers: { "x-forwarded-for": "cap-a", "content-type": "text/plain" } } as RequestInit);
  const res = await POST(req);
  assert.equal(res.status, 413);
  assert.deepEqual(await res.json(), { error: "El texto es demasiado largo. Revisa que sea solo tu hoja de vida." });
  assert.ok(cancelled, "stream cancelled");
  assert.ok(pulls < 20, `read ${pulls} chunks`);
});
