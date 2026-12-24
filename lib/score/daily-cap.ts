import { corrected, counted, orNoMap, read, write } from "./counters.ts";
import type { Item } from "./counters.ts";

// Site-wide DAILY COST budget of Bedrock calls (score, match, interview and jobs share it), in micro-dollars (1 USD = 1,000,000). ESTIMATES, not measured per call.
//
// Each send is charged its WORST-CASE cost before it goes out, never the average: the prompt size (actual input chars / 3, a deliberately high
// estimate of tokens) x USD 0.30 per million input tokens, plus the call's maxTokens x USD 2.50 per million output tokens. A send that would pass the budget is refused.
// Prices (Nova 2 Lite, on-demand, us-east-2): input USD 0.30 and output USD 2.50 per million tokens.
//   Source: https://aws.amazon.com/blogs/machine-learning/pair-nova-2-lite-with-claude-for-cost-optimized-document-processing/ (table "Rate").
//   Confirm on the Bedrock pricing page (https://aws.amazon.com/bedrock/pricing/): the blog is not the official list.
// Cost Explorer, Amazon Bedrock, 2026-12-01..17: USD 10.262 spent of the USD 20 cap (IncludeCredit false).
// December: (20 - 10.262) x 0.75 (25% margin) / 15 days left (17..31 Dec) = USD 0.487 a day.
// January:  20 x 0.75 / 31 days = USD 0.484 a day.
// Smaller of the two, rounded down to the cent: USD 0.48 a day.
//
// Counted once for all server instances, in the table of counters.ts. When the table is unset or fails, each instance counts what it could not write there
// in its own memory, so the budget multiplies for that time; the budget action, hours late, is the last stop.
export const DAILY_BUDGET_MICRO = 480_000;

const CHARS_PER_TOKEN = 3;
const IN_TENTH_MICRO = 3; // USD 0.30 per million tokens = 0.3 micro-dollars a token
const OUT_TENTH_MICRO = 25; // USD 2.50 per million tokens = 2.5 micro-dollars a token

/** Worst-case cost in micro-dollars of one call: `chars` of input (everything sent) and `maxTokens` of output. Integer math, rounded up. */
export const worstCost = (chars: number, maxTokens: number): number =>
  Math.ceil((Math.ceil(chars / CHARS_PER_TOKEN) * IN_TENTH_MICRO + maxTokens * OUT_TENTH_MICRO) / 10);

// Largest feedback call: CV and posting at their caps, a full transcript, about 8,000 chars of system prompt, schema and delimiters.
// The numbers are repeated here (not imported) so this module has no import cycle; test/daily-cap.test.ts checks them against the real constants.
export const FEEDBACK_WORST_MICRO = worstCost(2 * 30_000 + 12_000 + 8_000, 6_000);

/** Real cost in micro-dollars from the token counts Bedrock reports, rounded up. */
export const actualCost = (inputTokens: number, outputTokens: number): number => Math.ceil((inputTokens * IN_TENTH_MICRO + outputTokens * OUT_TENTH_MICRO) / 10);

/** Cost in micro-dollars of a Titan Text Embeddings V2 call (USD 0.02 per million tokens), rounded up. */
export const embedCost = (tokens: number): number => Math.ceil(tokens / 50);
export const worstEmbedCost = (chars: number): number => embedCost(Math.ceil(chars / CHARS_PER_TOKEN));

// Interviews that wait for their feedback at one time, all visitors together: each keeps FEEDBACK_WORST_MICRO of the day for 20 minutes (HOLD_MS), so without a limit unused ones close scores and matches.
export const MAX_HOLDS = 8;

export const RERANKS_PER_DAY = 30; // job searches ordered by the model, all visitors together

export interface Charge { id: number; day: number; cost: number; shared: boolean; hold?: string } // shared: taken on the table, and settled there; hold: the interview whose hold it took

const DAY_MS = 86_400_000;
let nextId = 0;
const refunded = new Set<number>(); // ids of the charges this instance settled

// --- the shared count: one item per UTC day. `used` = spent plus held, `reranks`, and `holds`: interview id -> expiry (ms) ---
const dayOf = (now: number) => Math.floor(now / DAY_MS); // 00:00 UTC
const keyOf = (d: number) => `day#${d}`;
const ttl = (d: number) => (d + 2) * (DAY_MS / 1000); // a day more than needed: a call that crosses midnight settles on its own day

/** Gives back the expired holds that `item` shows and returns how many. All or none, and only while the entries are still there, so two instances cannot return one twice. */
async function giveBackExpired(d: number, item: Item | undefined, now: number): Promise<number> {
  const paths = Object.entries(item?.holds?.M ?? {}).filter(([, exp]) => Number(exp.N) <= now).map(([id]) => `#holds.#${id}`);
  if (paths.length) await write(keyOf(d), `REMOVE ${paths.join(", ")} ADD #used :back`, paths.map((p) => `attribute_exists(${p})`).join(" AND "), { ":back": -FEEDBACK_WORST_MICRO * paths.length });
  return paths.length;
}

// The last refusal for lack of room, and the last one for MAX_HOLDS. For a second this instance refuses, without a write, what needs as much room or more, or any hold: a flood on a full day would otherwise
// throttle the day's item, and a throttled operation counts in memory, where the budget starts at zero. Room given back is seen up to a second late.
const FULL_MS = 1000;
let full = { day: -1, max: -1, until: 0 };
let busy = { day: -1, until: 0 };

/** Adds `cost` to the day if `used` is at most `max` before it, and takes `hold` if fewer than MAX_HOLDS are there. Refused with expired holds in the item: they are given back and it tries again. */
async function add(d: number, now: number, cost: number, max: number, hold?: { id: string; exp: number }): Promise<{ ok: boolean; full: boolean; item?: Item }> {
  if (max < 0) return { ok: false, full: true }; // the condition lets the first charge of a day through
  if (full.day === d && max <= full.max && performance.now() < full.until) return { ok: false, full: true };
  if (hold && busy.day === d && performance.now() < busy.until) return { ok: false, full: false };
  const path = hold && `#holds.#${hold.id}`;
  let made = !hold;
  for (let tries = 3; ; tries--) {
    const run = write(keyOf(d), `SET #exp = :exp${path ? `, ${path} = :until` : ""} ADD #used :cost`,
      `(attribute_not_exists(#used) OR #used <= :max)${path ? ` AND attribute_exists(#holds) AND attribute_not_exists(${path}) AND size(#holds) < :most` : ""}`,
      { ":exp": ttl(d), ":cost": cost, ":max": max, ...(hold && { ":until": hold.exp, ":most": MAX_HOLDS }) });
    const r = await (made ? run : orNoMap(run));
    if (r.ok) return { ok: true, full: false };
    const noRoom = Number(r.item?.used?.N ?? 0) > max;
    if (tries > 1) {
      if (!made && !r.item?.holds && !noRoom) {
        made = true;
        await write(keyOf(d), "SET #exp = :exp, #holds = :none", "attribute_not_exists(#holds)", { ":exp": ttl(d), ":none": { M: {} } }); // an entry needs its map
        continue;
      }
      if (await giveBackExpired(d, r.item, now)) continue;
    }
    if (noRoom) full = { day: d, max, until: performance.now() + FULL_MS };
    else if (Object.keys(r.item?.holds?.M ?? {}).length >= MAX_HOLDS) busy = { day: d, until: performance.now() + FULL_MS };
    return { ok: false, full: noRoom, item: r.item };
  }
}

// --- the count in this instance's memory, for local runs and for what the table could not take ---
let day = -1; // UTC day number; only moves forward, so a clock stepping back does not reset the spend
let spent = 0;
let reranks = 0;
// Per-interview feedback holds: id -> expiry. Each holds one worst-case feedback charge from the budget until the feedback is sent or the hold expires.
const holds = new Map<string, number>();
let held = 0;

export const resetDaily = () => { day = -1; spent = 0; reranks = 0; held = 0; holds.clear(); refunded.clear(); full = { day: -1, max: -1, until: 0 }; busy = { day: -1, until: 0 }; };

function roll(now: number): void {
  const today = dayOf(now);
  if (today > day) { day = today; spent = 0; reranks = 0; held = 0; holds.clear(); } // a new day drops yesterday's holds too
  for (const [k, exp] of holds) if (exp <= now) { holds.delete(k); held -= FEEDBACK_WORST_MICRO; }
}

/** True when `cost` still fits (nothing is charged). For the up-front check of a whole sequence. */
export const canAfford = (cost: number, now: number = Date.now()): Promise<boolean> =>
  counted(async () => {
    const d = dayOf(now), item = await read(keyOf(d));
    const back = await giveBackExpired(d, item, now) * FEEDBACK_WORST_MICRO;
    return Number(item?.used?.N ?? 0) - back + cost <= DAILY_BUDGET_MICRO;
  }, () => {
    roll(now);
    return spent + held + cost <= DAILY_BUDGET_MICRO;
  });

/** Takes one of the day's searches ordered by the model; false when none is left. The function it returns gives the place back where it was taken: the call did not run. */
export const takeRerank = (now: number = Date.now()): Promise<false | (() => Promise<void>)> =>
  counted<false | (() => Promise<void>)>(async () => {
    const d = dayOf(now);
    const { ok } = await write(keyOf(d), "SET #exp = :exp ADD #reranks :one", "attribute_not_exists(#reranks) OR #reranks < :max", { ":exp": ttl(d), ":one": 1, ":max": RERANKS_PER_DAY });
    return ok && (async () => void await corrected(() => write(keyOf(d), "ADD #reranks :back", "#reranks > :zero", { ":back": -1, ":zero": 0 }, false)));
  }, () => {
    roll(now);
    if (reranks >= RERANKS_PER_DAY) return false;
    reranks++;
    const d = day;
    return async () => { if (day === d && reranks > 0) reranks--; };
  });

/** Charges `cost` and returns the charge, or null when it would pass the budget or leave less than `reserve` of it. Check and charge are one step, so parallel calls cannot pass it together.
 *  With `holdId` (the interview's feedback) the interview's hold is released first and the charge takes its place, so a held feedback is always admitted,
 *  even after other calls cost more than their charge. The hold is gone after that one send: a retry is checked like any call, and so is a feedback whose expired hold was given back. */
export async function chargeDaily(cost: number, holdId?: string, now: number = Date.now(), reserve = 0): Promise<Charge | null> {
  roll(now);
  const local = (): Charge | null => {
    const own = holdId !== undefined && holds.has(holdId);
    if (!own && spent + held + cost + reserve > DAILY_BUDGET_MICRO) return null;
    if (own) { holds.delete(holdId); held -= FEEDBACK_WORST_MICRO; }
    spent += cost;
    return { id: ++nextId, day, cost, shared: false, ...(own && { hold: holdId }) };
  };
  if (holdId !== undefined && holds.has(holdId)) return local(); // held in memory while the table failed: its place is there
  return counted(async () => {
    const d = dayOf(now);
    const own = holdId !== undefined && (await orNoMap(write(keyOf(d), `REMOVE #holds.#${holdId} ADD #used :more`, `attribute_exists(#holds.#${holdId})`, { ":more": cost - FEEDBACK_WORST_MICRO }))).ok;
    return own || (await add(d, now, cost, DAILY_BUDGET_MICRO - cost - reserve)).ok ? { id: ++nextId, day: d, cost, shared: true, ...(own && { hold: holdId }) } : null;
  }, local);
}
export const takeDaily = async (cost: number, holdId?: string, now: number = Date.now()): Promise<boolean> => (await chargeDaily(cost, holdId, now)) !== null;

/** Settles a charge to the real cost, once, where it was taken and on the day of the charge (in memory a no-op when that day is over): gives back what was not used (at most the charge)
 *  or books what it cost above the charge, which may pass the budget and so refuses later calls. Returns what it gave back, negative when it booked more. */
export async function refundDaily(c: Charge, actual: number, now: number = Date.now()): Promise<number> {
  roll(now);
  if (!Number.isFinite(actual) || refunded.has(c.id) || (!c.shared && c.day !== day)) return 0;
  refunded.add(c.id);
  const r = Math.min(c.cost - actual, c.cost);
  if (c.shared) {
    if (r === 0) return 0;
    const book = () => corrected(() => write(keyOf(c.day), "ADD #used :more", "attribute_exists(#used)", { ":more": -r }, r < 0));
    return await book() || (r < 0 && await book()) ? r : 0; // only an extra cost is tried again: a refund that landed unseen would be given twice
  }
  spent = Math.max(0, spent - r);
  return r;
}

const REHOLD_MS = 5 * 60_000; // the visitor is asked to try again in a minute
/** Gives back the whole charge of a call that did not run. One that took an interview's hold becomes the hold again, for REHOLD_MS, so the next try is admitted like this one.
 *  That can put `used` above the budget by what the hold keeps beyond the charge: only a feedback can spend it. MAX_HOLDS is not asked: the place was this interview's. */
export async function undoCharge(c: Charge, now: number = Date.now()): Promise<void> {
  if (!c.hold) return void await refundDaily(c, 0, now);
  roll(now);
  if (refunded.has(c.id) || (!c.shared && c.day !== day)) return;
  refunded.add(c.id);
  const more = FEEDBACK_WORST_MICRO - c.cost, path = `#holds.#${c.hold}`, until = now + REHOLD_MS;
  if (c.shared) await corrected(() => write(keyOf(c.day), `SET ${path} = :until ADD #used :more`, `attribute_exists(#holds) AND attribute_not_exists(${path})`, { ":until": until, ":more": more }));
  else { spent -= c.cost; holds.set(c.hold, until); held += FEEDBACK_WORST_MICRO; }
}

/** Holds one worst-case feedback charge for interview `id` until `exp`. Nothing is held when the day has no room for it ("full") or MAX_HOLDS interviews wait ("busy"). */
export const holdFeedback = (id: string, exp: number, now: number = Date.now()): Promise<"held" | "busy" | "full"> =>
  counted(async () => {
    const r = await add(dayOf(now), now, FEEDBACK_WORST_MICRO, DAILY_BUDGET_MICRO - FEEDBACK_WORST_MICRO, { id, exp });
    if (r.ok || r.item?.holds?.M?.[id] !== undefined) return "held";
    return r.full ? "full" : "busy";
  }, () => {
    roll(now);
    if (holds.has(id)) return "held";
    if (spent + held + FEEDBACK_WORST_MICRO > DAILY_BUDGET_MICRO) return "full";
    if (holds.size >= MAX_HOLDS) return "busy";
    holds.set(id, exp);
    held += FEEDBACK_WORST_MICRO;
    return "held";
  });
/** `now`: the time the hold was taken with, which names its day. */
export async function releaseHold(id: string, now: number = Date.now()): Promise<void> {
  if (holds.delete(id)) held -= FEEDBACK_WORST_MICRO;
  else await corrected(() => write(keyOf(dayOf(now)), `REMOVE #holds.#${id} ADD #used :back`, `attribute_exists(#holds.#${id})`, { ":back": -FEEDBACK_WORST_MICRO }));
}
