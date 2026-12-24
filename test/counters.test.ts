import assert from "node:assert/strict";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { SAMPLE_POSTING_EN } from "../app/lib/sample-posting.ts";
import { setSnapshotSource } from "../lib/jobs/snapshot.ts";
import { setVectorsSource } from "../lib/jobs/vectors.ts";
import { MATCH_DELIMITER } from "../lib/match/constants.ts";
import * as here from "../lib/score/daily-cap.ts";
import * as rates from "../lib/score/rate-limit.ts";
import { embed } from "../lib/score/model.ts";
import { visitorKey, write } from "../lib/score/counters.ts";
import type { RateMap } from "../lib/score/rate-limit.ts";
import { toolReply, withBedrock } from "./helpers.ts";
import { HOLD_MS } from "../lib/interview/constants.ts";
import { ANSWERS_EN, interviewSend } from "./interview-mock.ts";
import { SAMPLE_SCRIPTS, matchSend } from "./match-mock.ts";
import { FakeTable, awsError, reset, withTable as onTable } from "./table-mock.ts";
import type { Fault } from "./table-mock.ts";

const { DAILY_BUDGET_MICRO: BUDGET, FEEDBACK_WORST_MICRO: HOLD, MAX_HOLDS, RERANKS_PER_DAY } = here;
const { takeSlot } = rates;
type Route = { POST: (r: Request) => Promise<Response> };
/** Another server instance: the same module loaded again, with its own memory. */
const second = async <T>(path: string): Promise<T> => await import(`${path}?instance=2`) as T;
const there = await second<typeof here>("../lib/score/daily-cap.ts");
const both = [here, there];
const ratesThere = await second<typeof rates>("../lib/score/rate-limit.ts");

const HOUR = 3_600_000, DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 23, 10, 20);
const day = (t: FakeTable, now = NOW) => t.items.get(`day#${Math.floor(now / DAY)}`);
const used = (t: FakeTable, now = NOW) => Number(day(t, now)?.used?.N ?? 0);
const holdsOf = (t: FakeTable, now = NOW) => Object.keys(day(t, now)?.holds?.M ?? {});
const never = () => new Promise<never>(() => {});
const jitter = () => Math.random() * 4;
const id = (n: number) => n.toString(16).padStart(32, "0");
const clean = () => { both.forEach((d) => d.resetDaily()); [rates, ratesThere].forEach((r) => r.resetRefused()); };
const withTable = (t: FakeTable, run: () => Promise<unknown>) => { clean(); return onTable(t, run); };
const isDay = (i: { Key?: Record<string, { S?: string }> }) => i.Key!.k.S!.startsWith("day#");
const dayWrites = (t: FakeTable) => t.sent.filter((i) => i.UpdateExpression && isDay(i)).length;
/** The monotonic clock of the instance, moved `ms` ahead. */
async function later<T>(ms: number, run: () => Promise<T>): Promise<T> {
  const real = performance.now;
  performance.now = () => real.call(performance) + ms;
  try { return await run(); } finally { performance.now = real; }
}
/** The clock of the routes, held at `now`. */
async function at<T>(now: number, run: () => Promise<T>): Promise<T> {
  const real = Date.now;
  Date.now = () => now;
  try { return await run(); } finally { Date.now = real; }
}

test("the fake table refuses what the service refuses", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    const bad = (update: string, condition: string, values = {}) => assert.rejects(write("x", update, condition, values), { name: "ValidationException" });
    await bad("ADD used :a", "attribute_not_exists(#used)", { ":a": 1 }); // a bare name
    await bad("ADD #used :a", "attribute_not_exists(#used)", { ":a": 1, ":b": 1 }); // an unused value
    await bad("SET #holds.#a = :a", "attribute_not_exists(#used)", { ":a": 1 }); // no map to put it in
    await bad("SET #holds = :m, #holds.#a = :a", "attribute_not_exists(#used)", { ":a": 1, ":m": { M: {} } }); // overlapping paths
    assert.equal(t.items.size, 0);
  });
});

// --- visitors ---

test("visitor slots: two instances share the count, parallel requests cannot pass it, and the clock hour resets it", async () => {
  const t = new FakeTable();
  t.delay = jitter;
  const maps: RateMap[] = [new Map(), new Map()];
  await withTable(t, async () => {
    const res = await Promise.all(Array.from({ length: 40 }, (_, i) => [rates, ratesThere][i % 2].takeSlot("match", maps[i % 2], "1.2.3.4", NOW, 3)));
    assert.equal(res.filter((r) => r.allowed).length, 3);
    assert.ok(res.filter((r) => !r.allowed).every((r) => r.retryAfter === 40 * 60)); // 10:20 to 11:00
    assert.ok((await takeSlot("match", maps[0], "1.2.3.5", NOW, 3)).allowed); // another visitor
    assert.ok((await takeSlot("score", maps[0], "1.2.3.4", NOW, 1)).allowed); // another route
    assert.equal((await takeSlot("match", maps[1], "1.2.3.4", NOW + 40 * 60_000 - 1, 3)).retryAfter, 1);
    assert.ok((await takeSlot("match", maps[1], "1.2.3.4", NOW + 40 * 60_000, 3)).allowed);
    assert.equal(maps[0].size + maps[1].size, 0);
  });
  for (const item of t.items.values()) assert.ok(Number(item.exp.N) * 1000 > NOW + 40 * 60_000 && Number(item.exp.N) * 1000 <= NOW + 3 * HOUR);
});

test("visitor slots: a slot given back is free on the other instance; paid failures stop at three on both together", async () => {
  await withTable(new FakeTable(), async () => {
    const take = (n: number) => takeSlot("score", new Map(), "a", NOW + n, 1);
    await (await take(0)).giveBack(false);
    for (let i = 0; i < 3; i++) {
      const s = await take(i);
      assert.ok(s.allowed);
      await s.giveBack(true);
    }
    assert.equal((await take(9)).allowed, false);
  });
});

// --- the day ---

test("budget: parallel charges of two instances, a reserve included, take exactly what fits", async () => {
  const t = new FakeTable();
  t.delay = jitter;
  await withTable(t, async () => {
    const res = await Promise.all(Array.from({ length: 200 }, (_, i) => both[i % 2].chargeDaily(7_000, undefined, NOW)));
    assert.equal(res.filter(Boolean).length, Math.floor(BUDGET / 7_000));
    assert.equal(used(t), 7_000 * Math.floor(BUDGET / 7_000));
    const left = BUDGET - used(t);
    assert.deepEqual([await here.canAfford(left, NOW), await there.canAfford(left + 1, NOW)], [true, false]);
    assert.equal(await here.chargeDaily(1, undefined, NOW, left), null);
    assert.ok(await here.chargeDaily(1, undefined, NOW, left - 1));
    assert.equal(await here.chargeDaily(BUDGET + 1, undefined, NOW + DAY), null); // the first of a day has no `used` to compare
    assert.equal(day(t, NOW + DAY), undefined);
    assert.ok(await there.chargeDaily(BUDGET, undefined, NOW + DAY)); // a new day starts at zero
  });
});

test("budget: 30 graded searches a day for both instances, also in parallel", async () => {
  const t = new FakeTable();
  t.delay = jitter;
  await withTable(t, async () => {
    const res = await Promise.all(Array.from({ length: 80 }, (_, i) => both[i % 2].takeRerank(NOW)));
    assert.equal(res.filter(Boolean).length, RERANKS_PER_DAY);
    assert.ok(await here.takeRerank(NOW + DAY));
  });
});

test("settle: once per charge, on the charge's own day, lower or higher than the charge", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    const [a, b, c] = [(await here.chargeDaily(10_000, undefined, NOW))!, (await here.chargeDaily(10_000, undefined, NOW))!, (await here.chargeDaily(10_000, undefined, NOW))!];
    assert.equal(used(t), 30_000);
    assert.deepEqual(await Promise.all([here.refundDaily(a, 4_000, NOW), here.refundDaily({ ...a }, 4_000, NOW)]), [6_000, 0]);
    assert.equal(used(t), 24_000);
    assert.equal(await here.refundDaily(b, 11_000, NOW + DAY), -1_000); // after midnight
    assert.equal(await here.refundDaily(b, 0, NOW + DAY), 0);
    assert.equal(used(t), 25_000);
    assert.equal(day(t, NOW + DAY), undefined);
    assert.equal(await here.refundDaily(c, NaN, NOW), 0);
  });
});

test("holds: taken on one instance, spent by the feedback on the other, even when the budget is full; one feedback only", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    assert.equal(await here.holdFeedback(id(1), NOW + HOUR, NOW), "held");
    assert.equal(await there.holdFeedback(id(1), NOW + HOUR, NOW), "held"); // already there: not held twice
    assert.equal(used(t), HOLD);
    assert.ok(await there.chargeDaily(BUDGET - HOLD, undefined, NOW));
    assert.equal(await here.holdFeedback(id(2), NOW + HOUR, NOW), "full");
    const res = await Promise.all([here, there, here, there].map((d) => d.chargeDaily(HOLD - 500, id(1), NOW)));
    assert.equal(res.filter(Boolean).length, 1);
    assert.equal(used(t), BUDGET - 500);
    assert.deepEqual(holdsOf(t), []);
  });
});

test("holds: parallel holds of two instances never pass the budget or MAX_HOLDS; each release gives back one hold, once", async () => {
  const t = new FakeTable();
  t.delay = jitter;
  assert.equal(MAX_HOLDS, 8); // docs/design.md says eight
  await withTable(t, async () => {
    const res = await Promise.all(Array.from({ length: 60 }, (_, i) => both[i % 2].holdFeedback(id(i), NOW + HOUR, NOW)));
    assert.deepEqual([res.filter((r) => r === "held").length, res.filter((r) => r === "busy").length], [MAX_HOLDS, 60 - MAX_HOLDS]);
    assert.equal(used(t), MAX_HOLDS * HOLD);
    const mine = id(res.indexOf("held"));
    await Promise.all([here, there, here].map((d) => d.releaseHold(mine, NOW)));
    assert.equal(used(t), (MAX_HOLDS - 1) * HOLD);
  });
  const tight = new FakeTable();
  tight.delay = jitter;
  await withTable(tight, async () => {
    assert.ok(await here.chargeDaily(BUDGET - 3 * HOLD - 1_000, undefined, NOW)); // room for three
    const res = await Promise.all(Array.from({ length: 60 }, (_, i) => both[i % 2].holdFeedback(id(i), NOW + HOUR, NOW)));
    assert.deepEqual([res.filter((r) => r === "held").length, res.filter((r) => r === "full").length], [3, 57]);
    assert.equal(used(tight), BUDGET - 1_000);
  });
});

test("holds: expired ones come back once, whoever sees them: on a refused charge, on a read, or on both instances together", async () => {
  for (const see of [
    async () => { assert.ok(await here.chargeDaily(BUDGET, undefined, NOW + HOUR)); return BUDGET; },
    async () => { assert.deepEqual(await Promise.all(both.map((d) => d.canAfford(BUDGET, NOW + HOUR))), [true, true]); return 0; },
    async () => { const res = await Promise.all(Array.from({ length: 12 }, (_, i) => both[i % 2].chargeDaily(BUDGET / 4, undefined, NOW + HOUR))); assert.equal(res.filter(Boolean).length, 4); return BUDGET; },
  ]) {
    const t = new FakeTable();
    t.delay = jitter;
    await withTable(t, async () => {
      for (let i = 0; i < 5; i++) assert.equal(await here.holdFeedback(id(i), NOW + HOUR - i, NOW), "held");
      assert.equal(await here.canAfford(BUDGET, NOW), false);
      const left = await see();
      assert.equal(used(t), left);
      assert.deepEqual(holdsOf(t), []);
    });
  }
});

test("holds: expired ones do not count against MAX_HOLDS, on the table and in memory", async () => {
  const fill = async () => {
    for (let i = 0; i < MAX_HOLDS; i++) assert.equal(await here.holdFeedback(id(i), NOW + 10 + i, NOW), "held");
    assert.equal(await here.holdFeedback(id(99), NOW + HOUR, NOW), "busy");
  };
  const t = new FakeTable();
  await withTable(t, async () => {
    await fill();
    assert.equal(await there.holdFeedback(id(99), NOW + HOUR, NOW + 11), "held"); // two are over
    assert.deepEqual([holdsOf(t).length, used(t)], [MAX_HOLDS - 1, (MAX_HOLDS - 1) * HOLD]);
  });
  clean();
  await fill();
  assert.equal(await here.holdFeedback(id(99), NOW + HOUR, NOW + 11), "held");
  assert.equal(await here.canAfford(BUDGET - (MAX_HOLDS - 1) * HOLD + 1, NOW + 11), false);
  clean();
});

test("a refusal is repeated for a second without a write, for what needs as much room or more; less room, a feedback with its hold, and the next second ask the table", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    await here.holdFeedback(id(1), NOW + HOUR, NOW);
    assert.ok(await here.chargeDaily(BUDGET - HOLD - 5_000, undefined, NOW));
    assert.equal(await here.chargeDaily(6_000, undefined, NOW), null);
    let n = t.sent.length;
    for (let i = 0; i < 20; i++) {
      assert.equal(await here.chargeDaily(6_000 + i, undefined, NOW), null);
      assert.equal(await here.chargeDaily(1_000, undefined, NOW, 5_000), null); // the reserve is room too
      assert.equal(await here.holdFeedback(id(2), NOW + HOUR, NOW), "full");
    }
    assert.equal(t.sent.length, n);
    assert.ok(await here.chargeDaily(5_000, undefined, NOW));
    assert.ok(await here.chargeDaily(HOLD, id(1), NOW));
    assert.ok(await here.chargeDaily(6_000, undefined, NOW + DAY)); // another day
    n = t.sent.length;
    await later(1_001, () => here.chargeDaily(6_000, undefined, NOW));
    assert.equal(t.sent.length, n + 1);
  });
  const busy = new FakeTable();
  await withTable(busy, async () => {
    for (let i = 0; i <= MAX_HOLDS; i++) await here.holdFeedback(id(i), NOW + HOUR, NOW);
    const n = busy.sent.length;
    for (let i = 0; i < 20; i++) assert.equal(await here.holdFeedback(id(50 + i), NOW + HOUR, NOW), "busy");
    assert.equal(busy.sent.length, n);
    assert.ok(await here.chargeDaily(6_000, undefined, NOW)); // only holds are refused
    await here.releaseHold(id(0), NOW);
    assert.equal(await later(1_001, () => here.holdFeedback(id(80), NOW + HOUR, NOW)), "held");
  });
});

test("holds: a table that checks the path before the condition still gets its map, and a feedback without a hold is an ordinary charge", async () => {
  const t = new FakeTable();
  t.pathFirst = true;
  const lines = await withTable(t, async () => {
    assert.equal(await here.holdFeedback(id(1), NOW + HOUR, NOW), "held");
    assert.deepEqual(holdsOf(t), [id(1)]);
    assert.equal((await here.chargeDaily(5_000, id(1), NOW + DAY))!.shared, true); // past midnight: that day has no map
  });
  assert.deepEqual(lines, []);
  const broken = new FakeTable();
  broken.fault = () => Promise.reject(awsError("ValidationException")); // always: once more, then memory
  const said = await withTable(broken, async () => { assert.equal(await here.holdFeedback(id(1), NOW + HOUR, NOW), "held"); });
  assert.deepEqual([said, broken.sent.length], [["counters: table_failed reason=ValidationException"], 2]);
  clean();
});

test("visitor slots: a refusal is repeated for three seconds without a write; a larger limit, a slot given back here and the fourth second ask the table; the memory of refusals is bounded", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    const take = (max: number) => takeSlot("interview-calls", new Map(), "a", NOW, max);
    const first = await take(2);
    await take(2);
    assert.equal((await take(2)).allowed, false);
    const n = t.sent.length;
    for (let i = 0; i < 20; i++) assert.deepEqual([(await take(2)).allowed, (await take(1)).retryAfter], [false, 2400]);
    assert.equal(t.sent.length, n);
    assert.ok((await take(3)).allowed); // the call kept for the feedback
    assert.equal((await take(3)).allowed, false);
    await first.giveBack(false);
    assert.ok((await take(3)).allowed);
    assert.equal((await take(3)).allowed, false);
    const m = t.sent.length;
    assert.equal((await later(3_001, () => take(3))).allowed, false);
    assert.equal(t.sent.length, m + 1);
    t.items.set("x", { k: { S: "x" } });
    t.fault = () => Promise.reject(new ConditionalCheckFailedException({ message: "", $metadata: { httpStatusCode: 400 } }));
    for (let i = 0; i < 101; i++) await Promise.all(Array.from({ length: 100 }, (_, j) => takeSlot("score", new Map(), `v${i}.${j}`, NOW, 1)));
    assert.equal(rates.refusedSize(), rates.RATE_MAX_KEYS);
  });
});

// --- the table fails ---

const faults: [string, string, Fault][] = [
  ["an error", "AccessDeniedException", () => Promise.reject(awsError("AccessDeniedException"))],
  ["throttling", "ThrottlingException", () => Promise.reject(awsError("ThrottlingException"))],
  ["a broken connection, twice", "network", () => Promise.reject(reset())],
  ["no answer", "timeout", () => never()],
  ["a write that lands after its timeout", "timeout", (_, _n, land) => { try { land(); } catch { /* refused by its condition */ } return never(); }],
];
for (const [name, code, fault] of faults) {
  test(`fallback, ${name}: memory counts, one short code per operation, and what was taken in memory is settled in memory`, async () => {
    clean();
    const t = new FakeTable(), landed = name.includes("lands"), map: RateMap = new Map();
    t.fault = fault;
    const lines = await withTable(t, async () => {
      const t0 = performance.now();
      const slot = await takeSlot("score", map, "1.2.3.4", NOW, 1);
      assert.ok(performance.now() - t0 < 1_300);
      assert.ok(slot.allowed);
      assert.equal((await takeSlot("score", map, "1.2.3.4", NOW, 1)).allowed, false); // the memory still limits
      const charge = (await here.chargeDaily(10_000, undefined, NOW))!;
      assert.equal(charge.shared, false);
      assert.equal(await here.holdFeedback(id(1), NOW + HOUR, NOW), "held");
      for (let i = 0; i < RERANKS_PER_DAY; i++) if (i < 2 || code !== "timeout") assert.ok(await here.takeRerank(NOW));
      assert.equal(await here.canAfford(BUDGET - 10_000 - HOLD, NOW), true);
      assert.equal(await here.canAfford(BUDGET - 10_000 - HOLD + 1, NOW), false);
      // the table is back: these belong to the memory, so it is not touched
      t.fault = () => undefined;
      const calls = t.sent.length, before = used(t);
      await slot.giveBack(false);
      assert.equal(map.get("1.2.3.4")!.count, 0);
      assert.equal(await here.refundDaily(charge, 1_000, NOW), 9_000);
      assert.ok(await here.chargeDaily(HOLD, id(1), NOW));
      await here.releaseHold(id(9), NOW); // nobody's hold
      assert.equal(used(t), before);
      assert.equal(t.sent.length, calls + 1);
      if (landed) {
        assert.ok(before >= 10_000); // counted in both places: too much, never too little
        assert.equal((await takeSlot("score", new Map(), "1.2.3.4", NOW, 1)).allowed, false);
      } else assert.equal(t.items.size, 0);
    });
    assert.ok(lines.length >= 7 && lines.every((l) => l === `counters: table_failed reason=${code}`), lines.join("\n"));
    clean();
  });
}

test("fallback: after one timeout the next operations wait less, until the table answers again", async () => {
  const t = new FakeTable();
  const took = async () => { const t0 = performance.now(); await here.canAfford(1, NOW); return performance.now() - t0; };
  await withTable(t, async () => {
    await took(); // an answer
    t.fault = never;
    assert.ok(await took() >= 950);
    assert.ok(await took() < 600);
    t.fault = () => undefined;
    await took();
    t.fault = never;
    assert.ok(await took() >= 950);
  });
  clean();
});

test("a busy event loop does not take an answer that is already here for a timeout", async () => {
  const t = new FakeTable();
  const lines = await withTable(t, async () => {
    await here.canAfford(1, NOW);
    t.fault = (_, _n, land) => new Promise((r) => {
      setImmediate(() => { // the limit of the wait is running by now
        for (const t0 = performance.now(); performance.now() - t0 < 1_050;);
        setTimeout(() => r(land()), 20); // read some turns after the loop is free, as a socket with work before it is
      });
    });
    assert.equal(await here.canAfford(1, NOW), true);
  });
  assert.deepEqual(lines, []);
});

test("a limit that is reached stays reached when the connection broke before the refusal", async () => {
  const t = new FakeTable();
  await withTable(t, async () => {
    const take = () => takeSlot("score", new Map(), "a", NOW, 1);
    assert.ok((await take()).allowed);
    assert.ok(await here.chargeDaily(BUDGET, undefined, NOW));
    const n = t.sent.length;
    t.fault = (_, i) => (i === n + 1 || i === n + 3 ? Promise.reject(reset()) : undefined); // the first send of each is lost, as after a freeze
    assert.equal((await take()).allowed, false);
    assert.equal(await here.chargeDaily(1, undefined, NOW), null);
    assert.equal(t.sent.length, n + 4);
  });
});

test("fallback: a broken connection is opened again once, but a refund or a slot given back is never sent twice", async () => {
  clean();
  const t = new FakeTable();
  const breaks = (land: boolean): Fault => { const n = t.sent.length + 1; return (_, i, apply) => { if (i !== n) return undefined; if (land) apply(); return Promise.reject(reset()); }; };
  const lines = await withTable(t, async () => {
    t.fault = breaks(false); // the usual case: a connection kept through a freeze
    const slot = await takeSlot("score", new Map(), "a", NOW, 1);
    assert.ok(slot.allowed);
    assert.equal(t.items.size, 1);
    t.fault = breaks(true); // it landed, and only the answer was lost
    const c = (await here.chargeDaily(10_000, undefined, NOW))!;
    assert.deepEqual([c.shared, used(t)], [true, 20_000]); // too much
    t.fault = breaks(true);
    assert.equal(await here.holdFeedback(id(1), NOW + HOUR, NOW), "held"); // no map yet: this one was refused, and the refusal was lost
    assert.equal(used(t), 20_000 + HOLD);
    t.fault = breaks(true);
    assert.equal(await here.refundDaily(c, 1_000, NOW), 0);
    assert.equal(used(t), 11_000 + HOLD); // given back once
    t.fault = breaks(true);
    await slot.giveBack(false);
    assert.equal(t.items.get(visitorKey("score", Math.floor(NOW / HOUR), "a"))!.n.N, "0");
  });
  assert.equal(lines.length, 2);
  clean();
});

test("fallback: a charge of the table is never settled in memory; a lost refund stays counted, a lost extra cost is tried again", async () => {
  clean();
  const t = new FakeTable();
  await withTable(t, async () => {
    const [a, b] = [(await here.chargeDaily(10_000, undefined, NOW))!, (await here.chargeDaily(10_000, undefined, NOW))!];
    const n = t.sent.length;
    t.fault = (_, i) => (i <= n + 2 ? Promise.reject(awsError("InternalServerError")) : undefined);
    assert.equal(await here.refundDaily(a, 0, NOW), 0);
    assert.equal(await here.refundDaily(b, 12_000, NOW), -2_000);
    assert.equal(used(t), 22_000);
    delete process.env.COUNTERS_TABLE;
    assert.equal(await here.canAfford(BUDGET, NOW), true); // nothing in memory
  });
  clean();
});

test("table or secret unset, or a short secret in production: memory only, no call, said once with the reason", async () => {
  const env = process.env as Record<string, string | undefined>, node = env.NODE_ENV;
  for (const [i, [unset, reason]] of ([
    [() => { delete env.COUNTERS_TABLE; }, "table_unset"],
    [() => { delete env.INTERVIEW_SECRET; }, "secret_unset_or_short"],
    [() => { env.INTERVIEW_SECRET = "short"; env.NODE_ENV = "production"; }, "secret_unset_or_short"],
  ] as [() => void, string][]).entries()) {
    const c = await import(`../lib/score/counters.ts?fresh=${i}`) as typeof import("../lib/score/counters.ts");
    const t = new FakeTable();
    try {
      const lines = await withTable(t, async () => {
        unset();
        for (let n = 0; n < 3; n++) assert.equal(await c.counted(async () => "table", () => "memory"), "memory");
      });
      assert.deepEqual(lines, [`counters: in_memory reason=${reason}`]);
      assert.equal(t.sent.length, 0);
    } finally {
      if (node === undefined) delete env.NODE_ENV; else env.NODE_ENV = node;
    }
  }
});

// --- the four routes, two instances of each ---

const CV = readFileSync(new URL("../fixtures/cv-5.txt", import.meta.url), "utf8");
const IP = "203.0.113.77";
const SCORED = toolReply({
  criteria: [["keywords", "alto"], ["achievements", "la_mayoria"], ["specificity", "concreto"]].map(([criterion, level]) => ({ criterion, level, summary: "Resumen.", quotes: [] })),
  spelling: { summary: "Sin errores.", errors: [] },
});
const send = (route: Route, body: string | object, ip = IP) =>
  route.POST(new Request("http://x/", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": typeof body === "string" ? "text/plain" : "application/json", "x-forwarded-for": ip } }));
const routes = async (name: string) => [await import(`../app/api/${name}/route.ts`) as Route, await second<Route>(`../app/api/${name}/route.ts`)];

test("routes: two instances give three scores, three matches, one interview with its feedback, ten searches and three graded ones an hour; no address or CV text reaches the table", async () => {
  const t = new FakeTable();
  const lines = await withTable(t, () => at(NOW, async () => {
    const [score, score2] = await routes("score");
    await withBedrock(async () => SCORED, async () => {
      assert.equal((await send(score2, "corto")).status, 400); // gives the slot back
      const n = t.sent.length;
      assert.equal((await send(score, CV)).status, 200);
      assert.equal(t.sent.length - n, 8); // slot, budget read, three charges, three settlements
      assert.deepEqual([(await send(score2, CV)).status, (await send(score, CV)).status], [200, 200]);
    });
    const refused = await send(score2, CV);
    assert.deepEqual([refused.status, refused.headers.get("Retry-After")], [429, "2400"]);

    const match = await routes("match"), m = matchSend(SAMPLE_SCRIPTS.en.script);
    await withBedrock(m.send, async () => {
      const got = [];
      for (let i = 0; i < 4; i++) got.push((await send(match[i % 2], SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN)).status);
      assert.deepEqual(got, [200, 200, 200, 429]);
    });

    const [ask, ask2] = await routes("interview"), iv = interviewSend(), start = { cv: SAMPLE_CV_TEXT_EN, posting: SAMPLE_POSTING_EN, lang: "en" };
    await withBedrock(iv.send, async () => {
      const first = await send(ask, start);
      assert.equal(first.status, 200);
      assert.equal(holdsOf(t).length, 1);
      assert.equal((await send(ask2, start)).status, 429);
      const { interview } = await first.json();
      assert.equal((await send(ask2, { ...start, interview, answers: ANSWERS_EN })).status, 200);
      assert.deepEqual(holdsOf(t), []);
    });

    const titles = Array.from({ length: 20 }, (_, i) => `Analista de datos ${String.fromCharCode(97 + i).repeat(3)}`);
    setSnapshotSource(() => JSON.stringify({ version: 1, snapshot_date: "2026-12-21", postings: titles.map((title, i) => ({ id: String(i).padStart(16, "0"), url: `https://jobs.example/${i}`, employer: "E", title, location: "Medellín", last_seen_at: "2026-12-21T10:00:00.000Z", text: "Invented." })) }));
    setVectorsSource(() => { throw new Error("ENOENT"); });
    const jobs = await routes("jobs"), graded: boolean[] = [];
    const cards = Array.from({ length: 20 }, (_, i) => ({ id: `p${i + 1}`, occupation: 2, level: 2, place: 2, order: i + 1 }));
    await withBedrock(async () => ({ ...SCORED, output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t", name: "grade_postings", input: { cards } } }] } } }), async () => {
      for (let i = 0; i < 5; i++) graded.push((await (await send(jobs[i % 2], { cv: CV })).json()).graded);
      assert.deepEqual(graded, [true, true, true, false, false]);
      for (let i = 0; i < 5; i++) assert.equal((await send(jobs[i % 2], { bad: 1 })).status, 400);
      assert.equal((await send(jobs[0], { cv: CV })).status, 429);
    });
  })).finally(() => { setSnapshotSource(); setVectorsSource(); });
  assert.deepEqual(lines, []);
  assert.equal(t.maxAttempts, 1); // the SDK sends nothing again by itself
  assert.ok(t.sent.every((i) => i.UpdateExpression || (i as { ConsistentRead?: boolean }).ConsistentRead));

  const all = JSON.stringify([t.sent, [...t.items]]);
  assert.ok(!all.includes(IP) && !all.includes("203.0"));
  for (const word of new Set(`${CV} ${SAMPLE_CV_TEXT_EN} ${SAMPLE_POSTING_EN} ${ANSWERS_EN.join(" ")}`.match(/\p{L}{6,}/gu))) assert.ok(!all.includes(word), word);
  const keys = [...t.items.keys()];
  assert.equal(keys.filter((k) => /^[0-9a-f]{64}$/.test(k)).length, 6); // score, match, interview, its calls, searches, graded searches
  assert.deepEqual(keys.filter((k) => !/^[0-9a-f]{64}$/.test(k)), [`day#${Math.floor(NOW / DAY)}`]);
  for (const [k, item] of t.items) assert.deepEqual(Object.keys(item).filter((a) => !["k", "exp", "n", "failed", "used", "reranks", "holds"].includes(a)), [], k);
});

test("routes: with a table that never answers, a score is still delivered", async () => {
  const t = new FakeTable();
  t.fault = never;
  await withTable(t, async () => {
    const t0 = performance.now(), [score] = await routes("score");
    const res = await withBedrock(async () => SCORED, () => score.POST(new Request("http://x/", { method: "POST", body: CV, headers: { "x-forwarded-for": "203.0.113.99" } })));
    assert.equal(res.status, 200);
    assert.ok(performance.now() - t0 < 2_500); // the slot, the budget read, then the three charges side by side
  });
  clean();
});

const START = { cv: SAMPLE_CV_TEXT_EN, posting: SAMPLE_POSTING_EN, lang: "en" };
const prefix = (n: number) => `2001:db8:${n.toString(16)}::1`; // a visitor of its own: IPv6 counts by /56

test("attack: interviews from many addresses, never answered, leave scores and matches open; the refused ones say why and keep their slot", async () => {
  const t = new FakeTable();
  await withTable(t, () => at(NOW, async () => {
    const [ask, ask2] = await routes("interview"), [score] = await routes("score"), [match] = await routes("match"), iv = interviewSend();
    await withBedrock(iv.send, async () => {
      const got: number[] = [];
      for (let i = 0; i < 17; i++) got.push((await send(i % 2 ? ask : ask2, START, prefix(i))).status);
      assert.deepEqual([got.filter((s) => s === 200).length, got.filter((s) => s === 503).length, iv.seen.length], [MAX_HOLDS, 17 - MAX_HOLDS, MAX_HOLDS]);
      for (const [lang, text] of [["en", /Try again later/], ["es", /Intenta más tarde/]] as const) {
        const no = await (await send(ask, { ...START, lang }, prefix(16))).json();
        assert.equal(no.code, "busy");
        assert.match(no.error, text);
        assert.doesNotMatch(no.error, /tomorrow|mañana|daily|diario/);
      }
      day(t)!.holds.M![Object.keys(day(t)!.holds.M!)[0]] = { N: String(NOW) }; // one runs out
      assert.equal((await later(1_001, () => send(ask, START, prefix(16)))).status, 200);
    });
    await withBedrock(async () => SCORED, async () => assert.equal((await send(score, CV)).status, 200));
    await withBedrock(matchSend(SAMPLE_SCRIPTS.en.script).send, async () => assert.equal((await send(match, SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN)).status, 200));
  }));
});

for (const [name, prepare] of [
  ["a full day", async () => { assert.ok(await there.chargeDaily(BUDGET, undefined, NOW)); }],
  ["all interview places taken", async () => { for (let i = 0; i < MAX_HOLDS; i++) await there.holdFeedback(id(i), NOW + HOUR, NOW); }],
] as [string, () => Promise<void>][]) {
  test(`attack: a flood of interviews on ${name} does not throttle the day's item, so no budget starts in memory`, async () => {
    const t = new FakeTable(), iv = interviewSend();
    let writes = 0, throttled = 0, visitor = 100;
    const lines = await withTable(t, () => at(NOW, async () => {
      const [ask] = await routes("interview");
      await prepare();
      t.fault = (i) => (i.UpdateExpression && isDay(i) && ++writes > 40 ? (throttled++, Promise.reject(awsError("ThrottlingException"))) : undefined);
      const end = performance.now() + 400;
      await withBedrock(iv.send, () => Promise.all(Array.from({ length: 30 }, async () => {
        while (performance.now() < end) assert.equal((await send(ask, START, prefix(visitor++))).status, 503); // each a new visitor: one alone would meet the bound of its requests
      })));
    }));
    assert.deepEqual([throttled, iv.seen.length, lines], [0, 0, []]);
  });
}

test("interview: once the calls of the hour are used up, a visitor who insists holds no more budget; the next hour is free", async () => {
  const t = new FakeTable(), [ask] = await routes("interview");
  await withTable(t, async () => {
    const down = interviewSend({ fail: () => Object.assign(new Error("x"), { name: "TimeoutError" }) });
    await at(NOW, () => withBedrock(down.send, async () => {
      assert.equal((await send(ask, START)).status, 502);
      assert.equal(down.seen.length, 2);
      const n = dayWrites(t);
      for (let i = 0; i < 50; i++) assert.equal((await send(ask, START)).status, 429); // under the 60 requests an instance reads
      assert.equal(dayWrites(t) - n, 2); // one hold, given back
      assert.equal(down.seen.length, 2);
    }));
    await at(NOW + HOUR, () => withBedrock(interviewSend().send, async () => assert.equal((await send(ask, START)).status, 200)));
  });
});

test("interview: its hold ends after 20 minutes, not at the expiry; a later feedback is an ordinary charge that leaves no hold, and a full day refuses it with its own text", async () => {
  assert.equal(HOLD_MS, 20 * 60_000);
  const [ask, ask2] = await routes("interview");
  for (const [k, shared] of [true, false].entries()) for (const [j, [name, late, before, status]] of ([
    ["the last moment of the hold, full day", HOLD_MS - 1, BUDGET - HOLD, 200],
    ["the hold is over, room", HOLD_MS, 0, 200],
    ["the hold is over and was given back, room", HOLD_MS, HOLD, 200],
    ["the hold is over and its room was taken", HOLD_MS, BUDGET, 503],
  ] as const).entries()) {
    const t = new FakeTable(), iv = interviewSend(), ip = `198.51.100.${10 * (k + 2) + j}`;
    await withTable(t, async () => {
      if (!shared) delete process.env.COUNTERS_TABLE;
      await withBedrock(iv.send, async () => {
        const first = await at(NOW, () => send(ask, START, ip));
        const { interview } = await first.json();
        assert.equal(interview.exp, NOW + HOUR); // the interview itself keeps its hour
        const now = NOW + late, spent = here.actualCost(1, 1);
        if (before) assert.ok(await here.chargeDaily(before - spent, undefined, now), name);
        const n = iv.seen.length;
        const res = await at(now, () => send(shared ? ask2 : ask, { ...START, interview, answers: ANSWERS_EN }, ip));
        assert.equal(res.status, status, name);
        assert.equal(iv.seen.length - n, status === 200 ? 1 : 0);
        const total = (before || spent) + (status === 200 ? spent : 0);
        assert.deepEqual([await here.canAfford(BUDGET - total, now), await here.canAfford(BUDGET - total + 1, now)], [true, false], name);
        if (shared) assert.deepEqual([holdsOf(t), used(t)], [[], total], name);
        if (status === 503) {
          const body = await res.json();
          assert.equal(body.code, "feedback_daily_limit");
          assert.match(body.error, /no room for your feedback right now\. Try again in 20 minutes/);
          assert.doesNotMatch(body.error, /tomorrow/);
          here.resetDaily();
          t.items.delete(`day#${Math.floor(NOW / DAY)}`);
          assert.equal((await at(now, () => send(ask2, { ...START, interview, answers: ANSWERS_EN }, ip))).status, 200); // nothing was sent, so it is not used up
        }
      });
    });
    clean();
  }
});

test("holds: a feedback and the give-back of its expired hold at the same moment count it once, in every order, room or no room", async () => {
  const over = NOW + HOLD_MS;
  let ordinary = 0;
  for (let round = 0; round < 60; round++) {
    const t = new FakeTable(), cost = HOLD - 500, others = round % 2 ? BUDGET - 2 * HOLD : 0;
    await withTable(t, async () => {
      if (others) assert.ok(await here.chargeDaily(others, undefined, NOW));
      for (const n of [1, 2]) assert.equal(await here.holdFeedback(id(n), over, NOW), "held");
      t.delay = jitter;
      const start = t.sent.length;
      const [paid, , , extra] = await Promise.all([
        here.chargeDaily(cost, id(1), over), there.canAfford(1, over), here.canAfford(1, over),
        others ? there.chargeDaily(2 * HOLD, undefined, over) : null, // wants all the room of the two holds
      ]);
      await here.canAfford(1, over); // whatever is still there goes back
      assert.deepEqual(holdsOf(t), []);
      assert.equal(used(t), others + (paid ? cost : 0) + (extra ? 2 * HOLD : 0));
      assert.ok(used(t) <= BUDGET);
      assert.ok(others ? paid || extra : paid);
      if (t.sent.slice(start).some((i) => i.ExpressionAttributeValues?.[":cost"]?.N === String(cost))) ordinary++; // the give-back came first
      assert.equal(await there.chargeDaily(BUDGET, id(1), over), null); // the hold cannot be taken again
    });
  }
  assert.ok(ordinary > 0 && ordinary < 60, String(ordinary)); // both orders ran
});

test("every settlement and every give-back is on the table when the answer leaves; a failed interview leaves no hold", async () => {
  const t = new FakeTable();
  t.delay = (i) => (isDay(i) ? 20 : 5); // a release of the day that is not awaited is still open when the slot is back
  await withTable(t, () => at(NOW, async () => {
    const [score] = await routes("score"), [match] = await routes("match"), [ask] = await routes("interview");
    const boom = async () => { throw new Error("down"); };
    const slotOf = (route: string, ip: string) => t.items.get(visitorKey(route, Math.floor(NOW / HOUR), ip))!;
    await withBedrock(async () => SCORED, async () => assert.equal((await send(score, CV, "198.51.100.1")).status, 200));
    assert.deepEqual([t.pending, used(t)], [0, 3 * here.actualCost(1, 1)]);
    await withBedrock(boom, async () => assert.equal((await send(score, CV, "198.51.100.2")).status, 502));
    assert.equal(t.pending, 0);
    assert.equal(slotOf("score", "198.51.100.2").n.N, "1"); // a paid failure keeps its slot
    await withBedrock(boom, async () => assert.equal((await send(match, SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN, "198.51.100.2")).status, 502));
    assert.deepEqual([t.pending, slotOf("match", "198.51.100.2").n.N], [0, "1"]);
    const before = used(t);
    await withBedrock(boom, async () => assert.equal((await send(ask, START, "198.51.100.3")).status, 502));
    assert.equal(t.pending, 0);
    assert.deepEqual(holdsOf(t), []);
    assert.ok(used(t) > before && used(t) - before < HOLD); // the lost call stays charged, the hold does not
    assert.equal(slotOf("interview", "198.51.100.3").n.N, "0");
    const full = used(t);
    await withBedrock(async () => ({ body: new TextEncoder().encode(JSON.stringify({ embedding: Array(512).fill(1), inputTextTokenCount: 100 })) }), () => embed("x".repeat(9_000), Date.now() + 1000));
    assert.deepEqual([t.pending, used(t) - full], [0, here.embedCost(100)]);
  }));
});
