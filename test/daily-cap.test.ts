import assert from "node:assert/strict";
import test from "node:test";
import "./helpers.ts";
import { withBedrock, toolReply } from "./helpers.ts";
import { DAILY_BUDGET_MICRO, FEEDBACK_WORST_MICRO, actualCost, canAfford, chargeDaily, holdFeedback, refundDaily, releaseHold, resetDaily, takeDaily, worstCost } from "../lib/score/daily-cap.ts";
import { callCost, converse, scoreWorstCase } from "../lib/score/model.ts";
import { matchWorstCase } from "../lib/match/model.ts";
import { buildFeedback, createInterview, giveFeedback, resetUsed } from "../lib/interview/interview.ts";
import { FEEDBACK_MAX_TOKENS, MAX_TRANSCRIPT_CHARS } from "../lib/interview/constants.ts";
import { FEEDBACK_SCHEMA, feedbackMessages } from "../lib/interview/model.ts";
import { MAX_CHARS } from "../lib/score/constants.ts";
import { prepare } from "../lib/score/text.ts";
import { STAR_ALL } from "../lib/interview/constants.ts";
import { DICT } from "../app/lib/i18n.ts";
import { POST as score } from "../app/api/score/route.ts";
import { POST as match } from "../app/api/match/route.ts";
import { SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { SAMPLE_POSTING_EN } from "../app/lib/sample-posting.ts";
import { MATCH_DELIMITER } from "../lib/match/constants.ts";

const quiet = () => { const q = [console.info, console.error]; console.info = console.error = () => {}; return () => { [console.info, console.error] = q as [typeof console.info, typeof console.error]; }; };
const call = (holdId?: string) => converse("s", "u", {}, (x) => x, "en", Date.now() + 5000, undefined, "score", undefined, holdId);

// "s" + "u" + schema {} + tool text: a small call, charged by its worst case
const SMALL = callCost("s", "u", {}, "Delivers the evaluation of the CV.", 3000);

test("worst-case charge: integer micro-dollars, input chars / 3 x 0.30 plus maxTokens x 2.50, rounded up", () => {
  assert.equal(worstCost(30_000, 3_000), 10_500); // 10,000 tokens x 0.3 + 3,000 x 2.5
  assert.equal(worstCost(0, 6_000), 15_000);
  assert.equal(worstCost(1, 0), 1); // never rounds down to a free call
  assert.equal(DAILY_BUDGET_MICRO, 480_000); // USD 0.48
});

test("worst-case feedback charge covers the largest feedback call the caps allow", () => {
  const big = "x".repeat(MAX_CHARS);
  const qas = [1, 2, 3, 4, 5].map((n) => ({ n, question: "q".repeat(MAX_TRANSCRIPT_CHARS / 10), answer: "a".repeat(MAX_TRANSCRIPT_CHARS / 10) }));
  const m = feedbackMessages(big, big, "es", qas);
  const real = callCost(m.system, m.user, FEEDBACK_SCHEMA, "Delivers the feedback on the interview answers.", FEEDBACK_MAX_TOKENS);
  assert.ok(real <= FEEDBACK_WORST_MICRO, `${real} > ${FEEDBACK_WORST_MICRO}`);
  assert.ok(FEEDBACK_WORST_MICRO < DAILY_BUDGET_MICRO / 10); // a hold leaves room for other calls
});

test("daily budget: parallel calls pass only what the budget pays for; the rest are refused with 503 before any send", async () => {
  resetDaily();
  const back = quiet();
  try {
    let sent = 0;
    const res = await withBedrock(async () => { sent++; await new Promise((r) => setTimeout(r, 2)); return toolReply({ ok: 1 }); },
      () => Promise.allSettled(Array.from({ length: 400 }, () => call())));
    const allowed = Math.floor(DAILY_BUDGET_MICRO / SMALL);
    assert.equal(sent, allowed);
    const refused = res.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.equal(refused.length, 400 - allowed);
    assert.ok(refused.every((r) => r.reason.status === 503 && r.reason.reason === "daily_limit"));
  } finally { back(); resetDaily(); }
});

test("a call that would pass the budget is refused with 0 sends, and a big call is charged more than a small one", async () => {
  resetDaily();
  const back = quiet();
  try {
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({ ok: 1 }); }, async () => {
      assert.ok(await takeDaily(DAILY_BUDGET_MICRO - SMALL + 1)); // leave one micro-dollar too little
      await assert.rejects(call(), { reason: "daily_limit" });
      assert.equal(sent, 0);
      assert.ok(callCost("s".repeat(30_000), "u", {}, "d", 3000) > SMALL);
    });
  } finally { back(); resetDaily(); }
});

test("midnight reset (UTC, fake clock)", async () => {
  resetDaily();
  const d1 = Date.UTC(2026, 11, 17, 23, 59, 59);
  assert.equal(await takeDaily(DAILY_BUDGET_MICRO, undefined, d1), true);
  assert.equal(await takeDaily(1, undefined, d1), false);
  assert.equal(await takeDaily(1, undefined, d1 + 500), false);
  assert.equal(await takeDaily(1, undefined, d1 + 1000), true); // 00:00:00 UTC of the next day
  resetDaily();
});

test("a clock going backwards does not reset the spend; only the UTC day moving forward does", async () => {
  resetDaily();
  const d1 = Date.UTC(2026, 11, 17, 12);
  assert.equal(await takeDaily(DAILY_BUDGET_MICRO, undefined, d1), true);
  assert.equal(await takeDaily(1, undefined, d1 - 86_400_000), false); // yesterday on the clock: still full
  assert.equal(await takeDaily(1, undefined, d1), false); // back to today: the day key was kept
  assert.equal(await takeDaily(1, undefined, d1 + 86_400_000), true);
  resetDaily();
});

const fbArgs = (id: string, exp: number, now = Date.now()) => ({ id, exp, cv: "c", posting: "", lang: "en" as const, questions: [1, 2, 3, 4, 5].map((n) => ({ n, type: "fit" as const, question: "q" })), answers: ["a", "a", "a", "a", "a"], now, take: () => ({ ok: true, retryAfter: 0 }) });

test("a replayed interview gets 409 interview_used with 0 sends, until its expiry", async () => {
  const back = quiet();
  try {
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({ items: [] }); }, async () => {
      const now = Date.now(), exp = now + 1000;
      await giveFeedback(fbArgs("a".repeat(32), exp, now));
      assert.equal(sent, 1);
      const rep = await Promise.allSettled([1, 2, 3].map(() => giveFeedback(fbArgs("a".repeat(32), exp, now))));
      assert.ok(rep.every((r) => r.status === "rejected" && (r.reason as { status: number; code: string }).status === 409 && (r.reason as { code: string }).code === "interview_used"));
      assert.equal(sent, 1);
      await giveFeedback(fbArgs("b".repeat(32), exp, now)); // another interview is not affected
      assert.equal(sent, 2);
      await giveFeedback(fbArgs("a".repeat(32), exp + 5000, exp + 1)); // pruned on expiry
      assert.equal(sent, 3);
    });
  } finally { back(); resetUsed(); }
});

test("a feedback refused by the visitor's calls of the hour does not burn the interview; parallel replays still make one call", async () => {
  const back = quiet();
  try {
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({ items: [] }); }, async () => {
      const args = fbArgs("e".repeat(32), Date.now() + 1000);
      await assert.rejects(giveFeedback({ ...args, take: async () => ({ ok: false, retryAfter: 60 }) }), { status: 429, code: "budget" });
      const res = await Promise.allSettled([1, 2, 3].map(() => giveFeedback({ ...args, take: async () => ({ ok: true, retryAfter: 0 }) })));
      assert.equal(res.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(sent, 1);
    });
  } finally { back(); resetUsed(); }
});

test("a feedback refused by the daily budget sends nothing and does not burn the interview", async () => {
  const back = quiet();
  try {
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({ items: [] }); }, async () => {
      await takeDaily(DAILY_BUDGET_MICRO);
      const now = Date.now();
      await assert.rejects(giveFeedback(fbArgs("c".repeat(32), now + 1000, now)), { status: 503, code: "feedback_daily_limit" });
      resetDaily();
      await giveFeedback(fbArgs("c".repeat(32), now + 1000, now));
      assert.equal(sent, 1);
    });
  } finally { back(); resetUsed(); resetDaily(); }
});

test("score and match are refused up front with 503 daily_limit and 0 sends when the budget cannot pay their whole worst case; the visitor's slot comes back", async () => {
  const back = quiet();
  try {
    const mk = (path: string, body: string) => new Request(`http://x/${path}`, { method: "POST", headers: { "content-type": "text/plain", "x-forwarded-for": "7.7.7.7" }, body });
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({}); }, async () => {
      const sw = scoreWorstCase(prepare(SAMPLE_CV_TEXT_EN), "en"), mw = matchWorstCase(prepare(SAMPLE_CV_TEXT_EN), prepare(SAMPLE_POSTING_EN), "en"); // the routes size the prepared text
      assert.ok(sw > 5 * SMALL && mw > 5 * SMALL); // 9 and 12 calls, at their sizes
      const room = DAILY_BUDGET_MICRO;
      for (let i = 0; i < 2; i++) { // twice from the same IP: a refused request keeps no hourly slot
        resetDaily();
        await takeDaily(room - sw + 1); // one micro-dollar short for the score
        const s = await score(mk("api/score", SAMPLE_CV_TEXT_EN));
        assert.equal(s.status, 503);
        assert.equal((await s.json()).code, "daily_limit");
        resetDaily();
        await takeDaily(room - mw + 1); // one micro-dollar short for the match
        const m = await match(mk("api/match", SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN));
        assert.equal(m.status, 503);
        assert.equal((await m.json()).code, "daily_limit");
      }
      assert.equal(sent, 0);
    });
  } finally { back(); resetDaily(); }
});

test("routes: score and match answer 503 daily_limit in the CV language; the interview too, and its feedback uses its hold", async () => {
  resetDaily();
  const back = quiet();
  try {
    const mk = (path: string, body: string) => new Request(`http://x/${path}`, { method: "POST", headers: { "content-type": "text/plain", "x-forwarded-for": `9.9.${path.length}.${body.length % 200}` }, body });
    await withBedrock(async () => toolReply({ items: [] }), async () => {
    await takeDaily(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO);
    await holdFeedback("d".repeat(32), Date.now() + 1000);
    const s = await score(mk("api/score", SAMPLE_CV_TEXT_EN));
    assert.equal(s.status, 503);
    const sj = await s.json();
    assert.equal(sj.code, "daily_limit");
    assert.match(sj.error, /tomorrow/);
    const m = await match(mk("api/match", SAMPLE_CV_TEXT_EN + MATCH_DELIMITER + SAMPLE_POSTING_EN));
    assert.equal(m.status, 503);
    assert.equal((await m.json()).code, "daily_limit");
    // interview call 1 is refused with 503; no template fallback on the first attempt
    await assert.rejects(createInterview({ cv: "c", posting: "", lang: "en", ctx: "x", secret: "s", now: Date.now(), take: () => ({ ok: true, retryAfter: 0 }) }),
      (e: { status: number; code: string }) => e.status === 503 && e.code === "daily_limit");
    // the held feedback still works
      const items = await giveFeedback({ id: "d".repeat(32), exp: Date.now() + 1000, cv: "c", posting: "", lang: "en", questions: [1, 2, 3, 4, 5].map((n) => ({ n, type: "fit" as const, question: "q" })), answers: ["a", "a", "a", "a", "a"], now: Date.now(), take: () => ({ ok: true, retryAfter: 0 }) });
      assert.equal(items.length, 5);
    });
  } finally { back(); resetDaily(); resetUsed(); }
});

test("503 card text, EN and ES, comes from the site dictionary", () => {
  assert.match(DICT.en.states.daily.body("Monday", "7:00 PM"), /Come back after 7:00 PM on Monday \(your time\)/);
  assert.match(DICT.es.states.daily.body("lunes", "7:00 p. m."), /Vuelve a partir del lunes a las 7:00 p\. m\. \(tu hora\)/);
  assert.match(DICT.es.states.daily.body("martes", "1:00 a. m."), /del martes a la 1:00 a\. m\./);
  assert.match(DICT.es.states.daily.body("martes", "12:00 a. m."), /del martes a las 12:00 a\. m\./);
});

test("429 card text: minutes left, and the card text points to the example", () => {
  assert.match(DICT.en.states.rate.body(42), /in 42 minutes.*example/);
  assert.match(DICT.es.states.rate.body(1), /en 1 minuto\..*ejemplo/);
});

const STAR_ANSWER = "Last year the report took two days. My task was to make it faster. I wrote SQL queries. Now it takes two hours.";
const raw = (star: Record<string, string | null>) => [{ n: 3, quote: "I wrote SQL queries", strength: "The result was an impact", improve: "More.", star: { situation: null, task: null, action: null, result: null, ...star } }];
const third = (star: Record<string, string | null>, lang: "en" | "es" = "en") => buildFeedback(raw(star), ["a", "b", STAR_ANSWER, "d", "e"], lang)[2];

test("STAR line: all four found, some found, none found", () => {
  const all = third({ situation: "Last year the report took two days", task: "My task was to make it faster", action: "I wrote SQL queries", result: "Now it takes two hours" });
  assert.equal(all.strength, STAR_ALL.en);
  assert.equal(third({ situation: "Last year the report took two days", action: "I wrote SQL queries" }).strength, "Your answer covers situation and action.");
  assert.equal(third({ action: "I wrote SQL queries" }, "es").strength, "Tu respuesta cubre acción.");
  assert.equal(third({ situation: "Last year the report took two days", task: "My task was to make it faster", action: "I wrote SQL queries" }).strength, "Your answer covers situation, task and action.");
  assert.equal(third({}).strength, "We could not assess this answer."); // none found: no claim
  assert.equal(buildFeedback(raw({ action: "I wrote SQL queries" }).map((i) => ({ ...i, strength: "Clear and short." })), ["a", "b", STAR_ANSWER, "d", "e"], "en")[2].strength, "Clear and short."); // a model strength without claim words is kept
});

// --- refund and per-interview feedback hold ---
const CALL_COST = 10_000;

test("refund math: actual cost = ceil(in x 0.30 + out x 2.50), refund = charge - actual, never below 0 or above the charge", async () => {
  resetDaily();
  assert.equal(actualCost(1_000, 950), 2_675); // 300 + 2,375
  assert.equal(actualCost(1, 1), 3); // 0.3 + 2.5 = 2.8, rounded up
  const c = (await chargeDaily(CALL_COST))!;
  assert.equal(await refundDaily(c, actualCost(1_000, 950)), CALL_COST - 2_675);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - 2_675), true);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - 2_675 + 1), false);
  resetDaily();
  const big = (await chargeDaily(CALL_COST))!;
  assert.equal(await refundDaily(big, CALL_COST * 5), -CALL_COST * 4); // real cost above the charge: the difference is booked
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - CALL_COST * 5), true);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - CALL_COST * 5 + 1), false);
  assert.equal(await refundDaily(big, CALL_COST * 5), 0); // booked once
  const over = (await chargeDaily(CALL_COST))!;
  await refundDaily(over, DAILY_BUDGET_MICRO * 2);
  assert.equal(await takeDaily(1), false); // past the budget: everything is refused
  resetDaily();
  const free = (await chargeDaily(CALL_COST))!;
  assert.equal(await refundDaily(free, 0), CALL_COST); // at most the whole charge
  assert.equal(await refundDaily(free, NaN), 0);
  resetDaily();
});

test("a double refund of one charge is ignored", async () => {
  resetDaily();
  const c = (await chargeDaily(CALL_COST))!;
  assert.equal(await refundDaily(c, 1_000), 9_000);
  assert.equal(await refundDaily(c, 0), 0);
  assert.equal(await refundDaily({ ...c }, 0), 0); // a copy of the charge is the same charge id
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - 1_000), true);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - 1_000 + 1), false);
  resetDaily();
});

test("a refund after midnight is a no-op for the new day; the same day still gets it", async () => {
  resetDaily();
  const d1 = Date.UTC(2026, 11, 17, 23, 59, 59);
  const c = (await chargeDaily(CALL_COST, undefined, d1))!;
  assert.equal(await refundDaily(c, 0, d1 + 500), CALL_COST); // same UTC day: credited
  const c2 = (await chargeDaily(CALL_COST, undefined, d1))!;
  assert.equal((await chargeDaily(DAILY_BUDGET_MICRO - 2 * CALL_COST, undefined, d1 + 1))!.cost > 0, true);
  assert.equal(await refundDaily(c2, 0, d1 + 1000), 0); // the call crossed midnight: the new day is not credited
  assert.equal(await canAfford(DAILY_BUDGET_MICRO, d1 + 1000), true); // new day starts at 0
  assert.equal(await canAfford(DAILY_BUDGET_MICRO + 1, d1 + 1000), false); // and was not credited beyond 0
  resetDaily();
});

test("converse refunds from res.usage; no usage or a failed call keeps the full charge", async () => {
  const back = quiet();
  try {
    const c = (usage: unknown) => ({ ...toolReply({ ok: 1 }), usage });
    await withBedrock(async () => c({ inputTokens: 1_000, outputTokens: 950 }), async () => {
      await call();
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - actualCost(1_000, 950)), true);
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - actualCost(1_000, 950) + 1), false);
    });
    await withBedrock(async () => c(undefined), async () => {
      await call();
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - SMALL), true);
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - SMALL + 1), false);
    });
    await withBedrock(async () => c({ inputTokens: 5 }), async () => { // one count missing
      await call();
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - SMALL + 1), false);
    });
    await withBedrock(async () => { throw new Error("boom"); }, async () => {
      await assert.rejects(call());
      assert.equal(await canAfford(DAILY_BUDGET_MICRO - SMALL + 1), false);
    });
  } finally { back(); resetDaily(); }
});

test("90 parallel calls with refunds interleaved never pass the budget", async () => {
  const back = quiet();
  try {
    const n = 90, sys = "s".repeat(60_000); // about 35 fit by worst case, more once refunds come back, never all 90: each real cost is at least 6,000
    const each = callCost(sys, "u", {}, "Delivers the evaluation of the CV.", 3000);
    const real: number[] = [];
    const res = await withBedrock(async () => {
      const usage = { inputTokens: 20_000, outputTokens: Math.floor(Math.random() * 3_000) };
      real.push(actualCost(usage.inputTokens, usage.outputTokens));
      await new Promise((r) => setTimeout(r, Math.random() * 5));
      return { ...toolReply({ ok: 1 }), usage };
    }, () => Promise.allSettled(Array.from({ length: n }, async (_, i) => {
      await new Promise((r) => setTimeout(r, i % 7)); // charges and refunds interleave
      return converse(sys, "u", {}, (x) => x, "en", Date.now() + 5000);
    })));
    const sent = res.filter((r) => r.status === "fulfilled").length;
    assert.equal(sent, real.length);
    assert.ok(sent < n && sent > Math.floor(DAILY_BUDGET_MICRO / each) - 1);
    assert.ok(res.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.reason === "daily_limit"));
    const spent = real.reduce((t, c) => t + Math.min(c, each), 0); // a charge ends at min(real cost, charge)
    assert.ok(spent <= DAILY_BUDGET_MICRO);
    assert.equal(await canAfford(DAILY_BUDGET_MICRO - spent), true);
    assert.equal(await canAfford(DAILY_BUDGET_MICRO - spent + 1), false); // the counter equals charges minus refunds, exactly
  } finally { back(); resetDaily(); }
});

test("hold: taken before call 1, released when feedback is charged, on failure, and on expiry; it lowers what other calls can use", async () => {
  resetDaily();
  const now = Date.now();
  assert.equal(await holdFeedback("h1", now + 1000, now), "held");
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO, now), true);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO + 1, now), false);
  await releaseHold("h1"); // call 1 failed
  assert.equal(await canAfford(DAILY_BUDGET_MICRO, now), true);
  assert.equal(await holdFeedback("h2", now + 1000, now), "held");
  const c = (await chargeDaily(FEEDBACK_WORST_MICRO, "h2", now))!; // feedback sent: the hold turns into the charge
  assert.ok(c);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO, now), true);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO + 1, now), false); // not held twice
  resetDaily();
  await holdFeedback("h3", now + 1000, now);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO, now + 999), false);
  assert.equal(await canAfford(DAILY_BUDGET_MICRO, now + 1000), true); // expired: pruned
  resetDaily();
});

test("call 1 is refused 503 daily_limit when its hold does not fit, with 0 sends; feedback is always admitted for a held interview", async () => {
  const back = quiet();
  try {
    let sent = 0;
    await withBedrock(async () => { sent++; return toolReply({ items: [] }); }, async () => {
      const now = Date.now();
      const a = { cv: "c", posting: "", lang: "en" as const, ctx: "x", secret: "s", now, take: () => ({ ok: true, retryAfter: 0 }) };
      // fill the budget with other calls, leaving less than one hold
      await takeDaily(DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO + 1);
      await assert.rejects(createInterview(a), { status: 503, code: "daily_limit" });
      assert.equal(sent, 0);
      resetDaily();
      // exactly one hold plus the call-1 worst case fits; the next interview does not
      let admitted = 0;
      const ids: string[] = [];
      for (let i = 0; i < 40; i++) {
        try { const iv = await createInterview(a); ids.push(iv.id); admitted++; } catch (e) { assert.equal((e as { status: number }).status, 503); }
      }
      assert.ok(admitted >= 2 && admitted < 40);
      // other calls fill what is left; every held interview still gets its feedback
      while (await takeDaily(1_000)) { /* fill */ }
      for (const id of ids) {
        const items = await giveFeedback({ ...fbArgs(id, now + 600_000, now) });
        assert.equal(items.length, 5);
      }
    });
  } finally { back(); resetDaily(); resetUsed(); }
});

test("a held feedback is still sent after other calls cost more than the cap; nothing else is", async () => {
  resetDaily();
  const now = Date.now();
  assert.equal(await holdFeedback("late", now + 1000, now), "held");
  await refundDaily((await chargeDaily(1_000, undefined, now))!, DAILY_BUDGET_MICRO * 2, now);
  assert.equal(await holdFeedback("new", now + 1000, now), "full"); // no new interview
  assert.equal(await chargeDaily(1, undefined, now), null);
  assert.ok(await chargeDaily(FEEDBACK_WORST_MICRO, "late", now));
  assert.equal(await chargeDaily(1, "late", now), null); // the hold is used up: a retry is refused
  resetDaily();
});
