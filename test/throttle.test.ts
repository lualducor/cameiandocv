import assert from "node:assert/strict";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { readFileSync } from "node:fs";
import { constants, createServer } from "node:http2";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { SAMPLE_POSTING_EN } from "../app/lib/sample-posting.ts";
import { POST as interviewPost } from "../app/api/interview/route.ts";
import { POST as matchPost } from "../app/api/match/route.ts";
import { POST as scorePost } from "../app/api/score/route.ts";
import { askFeedback } from "../lib/interview/model.ts";
import { MATCH_DELIMITER } from "../lib/match/constants.ts";
import { CALL_ROOM_MS } from "../lib/score/constants.ts";
import { DAILY_BUDGET_MICRO as BUDGET, FEEDBACK_WORST_MICRO as HOLD, MAX_HOLDS, actualCost, canAfford, chargeDaily, holdFeedback, undoCharge } from "../lib/score/daily-cap.ts";
import { ScoreError, callModel, embed, takeVotes } from "../lib/score/model.ts";
import { httpError, toolReply, withBedrock } from "./helpers.ts";
import { ANSWERS_EN, interviewSend } from "./interview-mock.ts";
import { SAMPLE_SCRIPTS, matchSend } from "./match-mock.ts";
import { FakeTable, SECRET, withTable } from "./table-mock.ts";

process.env.INTERVIEW_SECRET ??= SECRET;
const CV = readFileSync(new URL("../fixtures/cv-5.txt", import.meta.url), "utf8");
const SCORED = toolReply({
  criteria: [["keywords", "alto"], ["achievements", "la_mayoria"], ["specificity", "concreto"]].map(([criterion, level]) => ({ criterion, level, summary: "Resumen.", quotes: [] })),
  spelling: { summary: "Sin errores.", errors: [] },
});
const throttled = () => httpError("ThrottlingException", 429);
const post = (route: (r: Request) => Promise<Response>, body: string | object, ip: string) =>
  route(new Request("http://x/", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", "x-forwarded-for": ip } }));
const START = { cv: SAMPLE_CV_TEXT_EN, posting: SAMPLE_POSTING_EN, lang: "en" };
const MATCH = SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN;

/** Runs `body` counting on the table and then in memory, without the log. */
async function both(body: (t: FakeTable, shared: boolean) => Promise<void>) {
  for (const shared of [true, false]) {
    const t = new FakeTable();
    await withTable(t, async () => {
      if (!shared) delete process.env.COUNTERS_TABLE;
      await body(t, shared);
    });
  }
}
/** What the day has counted: spent plus held. */
async function used(): Promise<number> {
  let lo = 0, hi = 2 * BUDGET;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (await canAfford(BUDGET - mid)) hi = mid; else lo = mid + 1; }
  return lo;
}

test("a call that Bedrock refused gives its whole charge back; one that may have run keeps it", async () => {
  const cases: [Error, number, boolean][] = [ // error, sends, gives back
    [throttled(), 9, true],
    [httpError("ModelNotReadyException", 429), 9, true],
    [httpError("AccessDeniedException", 403), 1, true],
    [httpError("ValidationException", 400), 1, true],
    [httpError("ServiceQuotaExceededException", 400), 1, true],
    [httpError("ResourceNotFoundException", 404), 1, true],
    [httpError("ModelTimeoutException", 408), 1, false],
    [httpError("ModelErrorException", 424), 1, false],
    [httpError("InternalServerException", 500), 2, false],
    [httpError("ServiceUnavailableException", 503), 2, false],
    [Object.assign(new Error("x"), { code: "ECONNRESET" }), 2, false],
    [new TypeError("fetch failed"), 1, false],
    [new DOMException("t", "TimeoutError"), 3, false], // the score's own retries; one send for the vector
  ];
  for (const [error, sends, back] of cases) await both(async () => {
    for (const [what, call] of [["converse", () => callModel(CV)], ["embed", () => embed("x".repeat(9_000), Date.now() + 3000)]] as const) {
      let n = 0;
      const total = await withBedrock(async () => { n++; throw error; }, async () => { const before = await used(); await assert.rejects(call()); return await used() - before; });
      const name = `${what} ${error.name} ${(error as { code?: unknown }).code}`;
      assert.equal(n, what === "embed" && error.name === "TimeoutError" ? 1 : sends, name);
      const one = total / n;
      assert.ok(back ? total === 0 : what === "embed" ? one === 60 : one > 7_500 && Number.isInteger(one), `${name}: ${total} for ${n}`);
    }
  });
});

test("two votes in: a slow third is waited for a short time, and its answer still counts when it comes in it", async () => {
  const vote = (ms: number) => { let i = 0; return async () => { const n = ++i; if (n === 3) await new Promise((r) => setTimeout(r, ms).unref()); return n; }; };
  const prev = process.env.SCORE_STAGGER_MS;
  process.env.SCORE_STAGGER_MS = "0";
  try {
    const start = performance.now();
    assert.deepEqual(await takeVotes(3, vote(3000), 50), [1, 2]);
    assert.ok(performance.now() - start < 1500);
    assert.deepEqual(await takeVotes(3, vote(20), 2000), [1, 2, 3]);
  } finally {
    if (prev === undefined) delete process.env.SCORE_STAGGER_MS; else process.env.SCORE_STAGGER_MS = prev;
  }
});

test("the SDK never sends a call again by itself: it would be unseen, on one charge", async () => {
  const proto = BedrockRuntimeClient.prototype as unknown as { send: unknown };
  let attempts = 0;
  await withBedrock(async () => SCORED, async () => {
    proto.send = async function (this: BedrockRuntimeClient) { attempts = await this.config.maxAttempts(); return SCORED; };
    await callModel(CV);
  });
  assert.equal(attempts, 1);
});

test("a broken connection: the second send has its own charge, and only that one is settled", async () => {
  await both(async () => {
    let n = 0;
    await withBedrock(async () => { if (++n === 1) throw Object.assign(new Error("x"), { code: "ECONNRESET" }); return SCORED; }, async () => {
      await callModel(CV);
      assert.ok(await used() > 7_500 + actualCost(1, 1));
    });
  });
});

test("a throttled call is sent again only while a call still fits before the deadline, and what waits holds no budget", async () => {
  const prev = process.env.SCORE_RETRY_DELAY_MS;
  process.env.SCORE_RETRY_DELAY_MS = "100";
  try {
    for (const [left, min, max] of [[-50, 1, 1], [500, 2, 4]]) {
      let n = 0;
      const t0 = Date.now();
      await withBedrock(async () => { n++; throw throttled(); }, async () => {
        const run = assert.rejects(callModel(CV, "es", t0 + CALL_ROOM_MS + left), { status: 503, reason: "throttled", refused: true });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(await used(), 0);
        await run;
      });
      assert.ok(n >= min && n <= max, String(n));
      assert.ok(Date.now() - t0 < left + 200);
    }
  } finally { process.env.SCORE_RETRY_DELAY_MS = prev; }
});

test("votes: a throttled third is not waited for once two are in, and a failure that may have been paid decides the error", async () => {
  let n = 0;
  const t0 = Date.now();
  process.env.SCORE_RETRY_DELAY_MS = "2000";
  try {
    const res = await withBedrock(async () => { if (++n === 3) throw throttled(); await new Promise((r) => setTimeout(r, 50)); return SCORED; }, () => post(scorePost, CV, "third"));
    assert.equal(res.status, 200);
    assert.equal(n, 3);
    assert.ok(Date.now() - t0 < 1_000);
  } finally { process.env.SCORE_RETRY_DELAY_MS = "1"; }
  let k = 0;
  const lost = new ScoreError(502, "x", "timeout");
  await assert.rejects(takeVotes(3, async () => { throw ++k === 3 ? lost : new ScoreError(503, "x", "throttled", true); }), (e) => e === lost);
});

test("feedback: a throttled call keeps its place on a full day, inside the call and when the visitor sends it again", async () => {
  await both(async (t, shared) => {
    const ip = `198.51.100.${shared ? 1 : 2}`;
    let fail = 0;
    const iv = interviewSend({ fail: (kind) => (kind === "feedback" && fail-- > 0 ? throttled() : null) });
    await withBedrock(iv.send, async () => {
      const { interview } = await (await post(interviewPost, START, ip)).json();
      const body = { ...START, interview, answers: ANSWERS_EN };
      assert.ok(await chargeDaily(BUDGET - await used())); // only the hold is left
      fail = 100;
      const run = post(interviewPost, body, ip);
      const greedy = Promise.all(Array.from({ length: 30 }, async () => { await new Promise((r) => setTimeout(r, Math.random() * 40)); return chargeDaily(10_000); })); // more than the feedback leaves of its hold
      const no = await run;
      assert.deepEqual([no.status, (await no.json()).code], [503, "crowded"]);
      assert.deepEqual((await greedy).filter(Boolean), []); // nobody took its room
      assert.equal(await used(), BUDGET);
      for (let i = 0; i < 4; i++) { fail = 100; assert.equal((await post(interviewPost, body, ip)).status, 503); } // the visitor's 3 calls of the hour are not used up either
      fail = 3;
      assert.equal((await post(interviewPost, body, ip)).status, 200);
      assert.equal(await used(), BUDGET - HOLD + actualCost(1, 1));
      if (shared) assert.deepEqual(Object.keys([...t.items.values()].find((i) => i.holds)!.holds.M!), []);
      assert.equal((await post(interviewPost, body, ip)).status, 409);
    });
  });
});

test("undoCharge: once, back to a hold only when a hold was taken, for five minutes, and not into the next day", async () => {
  const now = Date.UTC(2026, 11, 23, 10), id = "a".repeat(32);
  await both(async () => withBedrock(async () => SCORED, async () => {
    assert.equal(await holdFeedback(id, now + 60_000, now), "held");
    const c = (await chargeDaily(5_000, id, now))!, plain = (await chargeDaily(7_000, undefined, now))!;
    await Promise.all([undoCharge(c, now), undoCharge(c, now), undoCharge(plain, now), undoCharge(plain, now)]);
    assert.deepEqual([await canAfford(BUDGET - HOLD, now), await canAfford(BUDGET - HOLD + 1, now)], [true, false]);
    assert.equal(await canAfford(BUDGET - HOLD + 1, now + 5 * 60_000 - 1), false);
    assert.equal(await canAfford(BUDGET, now + 5 * 60_000), true);
    assert.equal(await holdFeedback(id, now + 10 * 60_000, now + 6 * 60_000), "held");
    const late = (await chargeDaily(5_000, id, now + 6 * 60_000))!;
    await undoCharge(late, now + 86_400_000);
    assert.equal(await canAfford(BUDGET, now + 86_400_000), true);
  }));
});

test("still throttled at the end: 503 crowded in the visitor's language, and neither the slot nor a paid failure is counted; the calls that did run are", async () => {
  await both(async (_, shared) => {
    const ip = (n: number) => `198.51.101.${n + (shared ? 100 : 0)}`;
    await withBedrock(async () => { throw throttled(); }, async () => {
      for (let i = 0; i < 5; i++) {
        for (const [route, body, text] of [[scorePost, CV, /Muchas personas.*en un minuto/], [matchPost, MATCH, /Many people.*in a minute/], [interviewPost, START, /Many people.*in a minute/], [interviewPost, { ...START, lang: "es" }, /Muchas personas.*en un minuto/]] as const) {
          const res = await post(route, body, ip(1)), data = await res.json();
          assert.deepEqual([res.status, data.code], [503, "crowded"]);
          assert.match(data.error, text);
        }
      }
      assert.equal(await used(), 0);
    });
    await withBedrock(async () => { throw httpError("AccessDeniedException", 403); }, async () => {
      for (let i = 0; i < 5; i++) for (const [route, body] of [[scorePost, CV], [matchPost, MATCH], [interviewPost, START]] as const) assert.equal((await post(route, body, ip(1))).status, 502); // refused too
    });
    await withBedrock(async () => SCORED, async () => assert.equal((await post(scorePost, CV, ip(1))).status, 200));
    await withBedrock(matchSend(SAMPLE_SCRIPTS.en.script).send, async () => assert.equal((await post(matchPost, MATCH, ip(1))).status, 200));
    await withBedrock(interviewSend().send, async () => assert.equal((await post(interviewPost, START, ip(1))).status, 200));
    // the match has the score's rule: a paid failure keeps its slot
    await withBedrock(async () => { throw new Error("down"); }, async () => {
      const got = [];
      for (let i = 0; i < 2; i++) got.push((await post(matchPost, MATCH, ip(2))).status);
      got.push(...(await Promise.all([1, 2, 3].map(() => post(matchPost, MATCH, ip(2))))).map((r) => r.status).sort());
      assert.deepEqual(got, [502, 502, 429, 429, 502]);
    });
  });
});

test("feedback: a hold that comes back does not ask for a free place", async () => {
  const now = Date.now(), id = (n: number) => n.toString(16).padStart(32, "0");
  await both(async () => withBedrock(async () => SCORED, async () => {
    for (let i = 0; i < MAX_HOLDS; i++) await holdFeedback(id(i), now + 60_000);
    const c = (await chargeDaily(HOLD - 100, id(0)))!;
    assert.equal(await holdFeedback(id(99), now + 60_000), "held");
    await undoCharge(c);
    assert.equal(await used(), (MAX_HOLDS + 1) * HOLD);
    await assert.rejects(withBedrock(async () => { throw new Error("down"); }, () => askFeedback("cv", "", "en", [], Date.now() + 9_000, id(0))));
  }));
});

test("a stream that the server refused is sent again on no charge; one that ended in any other way keeps its charge (the real SDK over HTTP/2)", async () => {
  const send = BedrockRuntimeClient.prototype.send as unknown as (command: ConverseCommand, options: unknown) => Promise<unknown>;
  let left = 0, code = 0, n = 0;
  const server = createServer().on("stream", (stream) => {
    stream.on("error", () => {});
    n++;
    if (left-- > 0) return stream.close(code);
    stream.respond({ ":status": 200, "content-type": "application/json" });
    stream.end(JSON.stringify({ output: SCORED.output, stopReason: SCORED.stopReason, usage: SCORED.usage }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const local = new BedrockRuntimeClient({ region: "us-east-2", maxAttempts: 1, endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: { token: "none" }, authSchemePreference: ["httpBearerAuth"] }); // no AWS credentials
  try {
    for (const [name, fails, status, sends, kept] of [["NGHTTP2_REFUSED_STREAM", 3, 200, 6, false], ["NGHTTP2_REFUSED_STREAM", 99, 503, 27, false], ["NGHTTP2_INTERNAL_ERROR", 3, 502, 3, true]] as const) {
      await both(async (_, shared) => {
        left = fails; code = constants[name]; n = 0;
        await withBedrock((input, options) => send.call(local, new ConverseCommand(input), options), async () => {
          const res = await post(scorePost, CV, `198.51.102.${fails + (shared ? 100 : 0) + (kept ? 1 : 0)}`);
          assert.deepEqual([res.status, n], [status, sends], name);
          const cost = await used();
          assert.ok(kept ? cost > 3 * 7_500 : cost === (status === 200 ? 3 * actualCost(1, 1) : 0), `${name}: ${cost}`);
        });
      });
    }
  } finally { local.destroy(); server.close(); }
});

test("the day fills up after a request was admitted: 503 daily_limit, and the slot comes back only when nothing ran", async () => {
  const prev = process.env.SCORE_RETRY_DELAY_MS;
  process.env.SCORE_RETRY_DELAY_MS = "100"; // the day fills while the calls wait
  const reset = () => Object.assign(new Error("x"), { code: "ECONNRESET" });
  const refuse = () => { throw throttled(); };
  const bad = () => toolReply({});
  const extract = matchSend(SAMPLE_SCRIPTS.en.script).send;
  const cases: [string, typeof scorePost, string | object, (n: number, input: Parameters<typeof extract>[0]) => unknown, number, boolean][] = [ // route, body, what each call gets, calls before the day is full, slot back
    ["score: all refused", scorePost, CV, refuse, 3, true],
    ["score: unusable answers", scorePost, CV, bad, 3, false],
    ["score: one vote in", scorePost, CV, (n) => (n === 1 ? SCORED : refuse()), 3, false],
    ["score: broken connections", scorePost, CV, () => { throw reset(); }, 3, false],
    ["match: the first call refused", matchPost, MATCH, refuse, 1, true],
    ["match: the first call ran", matchPost, MATCH, (n, input) => (n === 1 ? extract(input) : refuse()), 4, false],
    ["interview: refused", interviewPost, START, refuse, 1, true],
  ];
  try {
    for (const [i, [name, route, body, reply, calls, back]] of cases.entries()) {
      const got: string[] = [];
      for (let k = 0; k < 4; k++) {
        let n = 0, fill: Promise<Awaited<ReturnType<typeof chargeDaily>>> | undefined;
        await withBedrock(async (input) => {
          if (++n === calls) setTimeout(() => { fill = used().then((u) => chargeDaily(BUDGET - u)); }, 5);
          return reply(n, input);
        }, async () => {
          const res = await post(route, body, `198.51.103.${i}`);
          got.push(res.status === 429 ? "429" : `${res.status} ${(await res.json()).code}`);
          const charge = await fill;
          if (charge) await undoCharge(charge);
        });
      }
      assert.deepEqual(got, Array.from({ length: 4 }, (_, k) => (k === 3 && !back ? "429" : "503 daily_limit")), name);
    }
  } finally { process.env.SCORE_RETRY_DELAY_MS = prev; }
});
