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
// Counted per server instance (in memory, a restart resets it); lowers the risk, does not remove it; the budget action is the hard stop.
// shortcut: N instances = N x the budget; upgrade to a shared store (DynamoDB counter) if Amplify runs more than one.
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

export const RERANKS_PER_DAY = 30; // job searches ordered by the model, all visitors together; like the budget, per server instance

export interface Charge { id: number; day: number; cost: number }

const DAY_MS = 86_400_000;
let day = -1; // UTC day number; only moves forward, so a clock stepping back does not reset the spend
let spent = 0;
let reranks = 0;
let nextId = 0;
const refunded = new Set<number>(); // charge ids already settled today
// Per-interview feedback holds: id -> expiry. Each holds one worst-case feedback charge from the budget until the feedback is sent or the interview expires.
const holds = new Map<string, number>();
let held = 0;

export const resetDaily = () => { day = -1; spent = 0; reranks = 0; held = 0; holds.clear(); refunded.clear(); };

function roll(now: number): void {
  const today = Math.floor(now / DAY_MS); // 00:00 UTC
  if (today > day) { day = today; spent = 0; reranks = 0; held = 0; holds.clear(); refunded.clear(); } // a new day drops yesterday's holds too
  for (const [k, exp] of holds) if (exp <= now) { holds.delete(k); held -= FEEDBACK_WORST_MICRO; }
}

/** True when `cost` still fits (nothing is charged). For the up-front check of a whole sequence. */
export function canAfford(cost: number, now: number = Date.now()): boolean {
  roll(now);
  return spent + held + cost <= DAILY_BUDGET_MICRO;
}

/** Takes one of the day's searches ordered by the model; false when none is left. */
export function takeRerank(now: number = Date.now()): boolean {
  roll(now);
  if (reranks >= RERANKS_PER_DAY) return false;
  reranks++;
  return true;
}

/** Charges `cost` and returns the charge, or null when it would pass the budget. Check and charge in one synchronous step, so parallel calls cannot pass it together.
 *  With `holdId` (the interview's feedback) the interview's hold is released first and the charge takes its place, so a held feedback is always admitted,
 *  even after other calls cost more than their charge. The hold is gone after that one send: a retry is checked like any call. */
export function chargeDaily(cost: number, holdId?: string, now: number = Date.now()): Charge | null {
  roll(now);
  const own = holdId !== undefined && holds.has(holdId);
  if (!own && spent + held + cost > DAILY_BUDGET_MICRO) return null;
  if (own) { holds.delete(holdId); held -= FEEDBACK_WORST_MICRO; }
  spent += cost;
  return { id: ++nextId, day, cost };
}
export const takeDaily = (cost: number, holdId?: string, now: number = Date.now()): boolean => chargeDaily(cost, holdId, now) !== null;

/** Settles a charge to the real cost, once, on the day of the charge (a no-op when that day is over): gives back what was not used (at most the charge)
 *  or books what it cost above the charge, which may pass the budget and so refuses later calls. Returns what it gave back, negative when it booked more. */
export function refundDaily(c: Charge, actual: number, now: number = Date.now()): number {
  roll(now);
  if (!Number.isFinite(actual) || c.day !== day || refunded.has(c.id)) return 0;
  refunded.add(c.id);
  const r = Math.min(c.cost - actual, c.cost);
  spent = Math.max(0, spent - r);
  return r;
}

/** Holds one worst-case feedback charge for interview `id` until `exp`. False (nothing held) when it does not fit. */
export function holdFeedback(id: string, exp: number, now: number = Date.now()): boolean {
  roll(now);
  if (holds.has(id)) return true;
  if (spent + held + FEEDBACK_WORST_MICRO > DAILY_BUDGET_MICRO) return false;
  holds.set(id, exp);
  held += FEEDBACK_WORST_MICRO;
  return true;
}
export function releaseHold(id: string): void {
  if (holds.delete(id)) held -= FEEDBACK_WORST_MICRO;
}
