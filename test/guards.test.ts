import assert from "node:assert/strict";
import test from "node:test";
import { DELETE, GET, POST } from "../app/api/score/route.ts";
import { POST as interviewRoute } from "../app/api/interview/route.ts";
import { POST as matchRoute } from "../app/api/match/route.ts";
import { readFileSync } from "node:fs";
import { toolReply, withBedrock } from "./helpers.ts";
import { FAILED_MAX, RATE_MAX_KEYS, RATE_WINDOW_MS, clientIp, hit, rateLimit, release } from "../lib/score/rate-limit.ts";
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
  assert.equal(clientIp(h("[2001:db8::1]:5678")), "2001:db8:0:0::/56");
});

test("visitor IP: IPv6 is its /56 in every form; IPv4 inside IPv6 is the IPv4 address", () => {
  const viewer = (v: string) => clientIp(new Headers({ "cloudfront-viewer-address": v }));
  const xff = (v: string) => clientIp(new Headers({ "x-forwarded-for": v }));
  const net = "2001:db8:1:1200::/56";
  for (const v of ["2001:db8:1:1200::1", "2001:0DB8:0001:12ff:ffff:ffff:ffff:ffff", "2001:db8:1:1234:3:4:5:6"]) {
    assert.equal(xff(v), net, v);
    assert.equal(viewer(`${v}:46532`), net, v);
    assert.equal(viewer(`[${v}]:46532`), net, v);
  }
  assert.notEqual(xff("2001:db8:1:1300::1"), net);
  assert.notEqual(xff("2001:db8:1:11ff::1"), net);
  assert.equal(xff("2001:db8:1:ff::1"), "2001:db8:1:0::/56"); // a fourth group of two digits is all low byte
  assert.equal(viewer("2001:db8::5:6:7:8:46532"), "2001:db8:0:0::/56"); // the port does not shift the groups
  for (const v of ["::ffff:1.2.3.4", "::FFFF:0102:0304", "0:0:0:0:0:ffff:1.2.3.4", "0000:0000:0000:0000:0000:ffff:0102:0304"]) {
    assert.equal(xff(v), "1.2.3.4", v);
    assert.equal(viewer(v), "1.2.3.4", v);
    assert.equal(viewer(`${v}:46532`), "1.2.3.4", v);
    assert.equal(viewer(`[${v}]:46532`), "1.2.3.4", v);
  }
  assert.equal(xff("1.2.3.4:5678"), "1.2.3.4");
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

test("route: 429 on the 4th delivered score, with the Spanish body and Retry-After", async () => {
  await withBedrock(async () => GOOD, async () => { for (let i = 0; i < 3; i++) assert.equal((await post("route-a", CV_OK)).status, 200); });
  const res = await post("route-a", CV_OK);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
  assert.deepEqual(await res.json(), { error: "Solo puedes hacer tres análisis por hora. Vuelve en una hora.", retryAfter: 3600 });
});

test("route: content-length over 200 000 gives 413 without reading the body", async () => {
  const req = new Request("http://x/api/score", { method: "POST", body: "x", headers: { "x-forwarded-for": "route-b", "content-length": "200001" } });
  let read = false;
  req.text = async () => { read = true; return ""; };
  assert.equal((await POST(req)).status, 413);
  assert.equal(read, false);
});

test("RATE_LIMIT env: a positive integer is used, anything else gives the limit of the route, 1 when it names none", () => {
  const prev = process.env.RATE_LIMIT;
  try {
    process.env.RATE_LIMIT = "3";
    assert.equal(rateLimit(7), 3);
    const m: RateMap = new Map();
    for (let i = 0; i < 3; i++) assert.equal(hit(m, "env", 0).allowed, true);
    assert.equal(hit(m, "env", 0).allowed, false);
    for (const bad of ["0", "-2", "abc", "1.5", ""]) {
      process.env.RATE_LIMIT = bad;
      assert.equal(rateLimit(3), 3);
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
  try {
    const cv = `${MARK} Ana Prueba analista ficticia ${"con experiencia en reportes y bases de datos. ".repeat(6)}`;
    await post("log-1", ""); // 400
    await post("log-1", `${MARK}${"a".repeat(30001)}`); // 413 chars
    await post("log-1", cv, { "content-length": "200001" }); // 413 bytes
    // no credentials: the error carries the CV text and a key-like value; neither may reach a log or the response
    const noCreds = await withBedrock(async () => { throw Object.assign(new Error(`${MARK} AKIAEXAMPLE`), { name: "CredentialsProviderError" }); }, () => post("log-3", cv));
    assert.equal(noCreds.status, 502);
    assert.ok(!JSON.stringify(await noCreds.json()).includes("AKIA"));
    await withBedrock(async () => toolReply({ x: MARK }), () => post("log-4", cv)); // unusable answer
    for (let i = 0; i < 4; i++) await withBedrock(async () => { throw new Error("down"); }, () => post("log-2", cv)); // the 4th is the 429 path
  } finally {
    names.forEach((n, i) => { console[n] = real[i]; });
  }
  assert.ok(!lines.some((l) => l.includes("AKIA")), "a credential value was logged");
  assert.ok(!lines.some((l) => l.includes(MARK)), "CV text was logged");
});

const CV_OK = readFileSync(new URL("../fixtures/cv-5.txt", import.meta.url), "utf8"); // a real fixture, so the model stub below validates against it
const GOOD = toolReply({
  criteria: [
    { criterion: "keywords", level: "alto", summary: "Usa términos de datos.", quotes: [] },
    { criterion: "achievements", level: "la_mayoria", summary: "Casi todas las líneas traen cifras.", quotes: [] },
    { criterion: "specificity", level: "concreto", summary: "Líneas concretas.", quotes: [] },
  ],
  spelling: { summary: "Sin errores.", errors: [] },
});

test("visitor IP: the bucket key for the headers the route tests send", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "rl-a" })), "rl-a");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "rl-b", "cloudfront-viewer-address": "1.2.3.4:5678" })), "1.2.3.4");
});

test("route: a content-type that is not text/plain gives 415, text/plain and none pass", async () => {
  for (const type of ["application/json", "multipart/form-data; boundary=x"]) {
    const r = await post(`ct-a-${type}`, CV_OK, { "content-type": type }); // one key per request: limit is 3
    assert.equal(r.status, 415);
    assert.deepEqual(await r.json(), { error: "Envía el texto de la hoja de vida como texto plano." });
  }
  assert.notEqual((await post("ct-b", CV_OK, { "content-type": "text/plain; charset=utf-8" })).status, 415);
  const noType = new Request("http://x/api/score", { method: "POST", body: new Blob([CV_OK]), headers: { "x-forwarded-for": "ct-c" } });
  noType.headers.delete("content-type");
  assert.notEqual((await POST(noType)).status, 415);
});

test("route: under 200 characters after cleaning gives 400 and no model call; 200 goes on", async () => {
  let calls = 0;
  await withBedrock(async () => { calls++; throw new Error("down"); }, async () => {
    const short = `${"a".repeat(150)}<b></b><!-- ${"c".repeat(300)} -->\u200B\u200B${"b".repeat(40)}`; // 190 visible characters
    const r = await post("short-a", short); // each request below has its own key: limit is 3
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "El texto es muy corto para ser una hoja de vida. Revisa el archivo." });
    assert.equal(calls, 0);
    assert.equal((await post("short-b", "a".repeat(199))).status, 400);
    assert.equal(calls, 0);
    assert.equal((await post("short-c", "de la el en y los las del que con por ".repeat(6).slice(0, 200))).status, 502); // reaches the (failing) model: Spanish function words, so the language check passes
    assert.equal(calls, 3);
  });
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

const down = <T>(run: () => Promise<T>) => withBedrock(async () => { throw new Error("down"); }, run);

test("route: refused inputs (400, 413, 415, 422) give the slot back, so a good upload still works", async () => {
  const ip = "give-back";
  assert.equal((await post(ip, "")).status, 400);
  assert.equal((await post(ip, "a".repeat(30001))).status, 413);
  assert.equal((await post(ip, CV_OK, { "content-type": "application/json" })).status, 415);
  assert.equal((await post(ip, "o pensamento do desenvolvimento não é uma ideia que também tem mais de uma forma para as pessoas ".repeat(4))).status, 422);
  assert.equal((await withBedrock(async () => GOOD, () => post(ip, CV_OK))).status, 200);
});

test("route: three delivered scores use the hour; the next upload is 429, and RATE_LIMIT still replaces the limit", async () => {
  const ip = "delivered";
  const prev = process.env.RATE_LIMIT;
  await withBedrock(async () => GOOD, async () => {
    for (let i = 0; i < 3; i++) assert.equal((await post(ip, CV_OK)).status, 200);
    assert.equal((await post(ip, CV_OK)).status, 429);
    try {
      process.env.RATE_LIMIT = "4";
      assert.deepEqual([(await post(ip, CV_OK)).status, (await post(ip, CV_OK)).status], [200, 429]);
    } finally { if (prev === undefined) delete process.env.RATE_LIMIT; else process.env.RATE_LIMIT = prev; }
  });
  assert.equal((await post(ip, "")).status, 429); // refused inputs are not looked at once the hour is used
});

test("route: a paid failure keeps its slot, so no more than three fail in an hour, also in parallel", async () => {
  const ip = "paid-fail";
  for (let i = 0; i < 2; i++) assert.equal((await down(() => post(ip, CV_OK))).status, 502, `failure ${i + 1}`);
  const rest = await down(() => Promise.all([1, 2, 3].map(() => post(ip, CV_OK))));
  assert.deepEqual(rest.map((r) => r.status).sort(), [429, 429, 502]);
  const res = await down(() => post(ip, CV_OK));
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get("Retry-After")) > 0);
});

test("route: one paid failure then a good upload is delivered", async () => {
  const ip = "fail-then-ok";
  assert.equal((await down(() => post(ip, CV_OK))).status, 502);
  assert.equal((await withBedrock(async () => GOOD, () => post(ip, CV_OK))).status, 200);
});

test("hit and release: a released slot is free again; paid releases count toward FAILED_MAX; the window clears both", () => {
  const m: RateMap = new Map();
  assert.equal(hit(m, "a", 0).allowed, true);
  release(m, "a", false);
  assert.equal(hit(m, "a", 1).allowed, true);
  release(m, "a", true);
  for (let i = 1; i < FAILED_MAX; i++) { assert.equal(hit(m, "a", 2).allowed, true); release(m, "a", true); }
  assert.equal(hit(m, "a", 3).allowed, false);
  assert.equal(hit(m, "a", RATE_WINDOW_MS).allowed, true);
  release(m, "never-seen", true); // no entry: nothing happens
});

for (const [name, route] of [["score", POST], ["match", matchRoute], ["interview", interviewRoute]] as const) {
  test(`${name}: refused requests are bounded per visitor; past the bound the body is not read`, async () => {
    const send = async (ip: string) => {
      const req = new Request(`http://x/api/${name}`, { method: "POST", body: "{}", headers: { "x-forwarded-for": ip, "content-type": name === "interview" ? "application/json" : "text/plain" } });
      return { req, res: await route(req) };
    };
    for (let i = 0; i < 60; i++) assert.equal((await send("bound")).res.status, 400, `request ${i + 1}`);
    const { req, res } = await send("bound");
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get("Retry-After")) > 0);
    assert.equal(req.bodyUsed, false);
    assert.equal((await send("bound-other")).res.status, 400); // another visitor is not affected
  });
}
