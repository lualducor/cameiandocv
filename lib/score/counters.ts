import { createHmac } from "node:crypto";
import { ConditionalCheckFailedException, DynamoDBClient, GetItemCommand, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import type { AttributeValue } from "@aws-sdk/client-dynamodb";
import { interviewSecret } from "../interview/sign.ts";
import { awsRegion } from "./constants.ts";
import { reasonOf } from "./errors.ts";

// The counts all server instances share: one DynamoDB table (env COUNTERS_TABLE) with string key `k` and TTL attribute `exp` (epoch seconds).
// Two kinds of item: one per visitor, route and clock hour (rate-limit.ts), and one per UTC day (daily-cap.ts).
// Every change is one conditional UpdateItem, so instances cannot pass a limit together. Nothing here holds an address, a CV or text taken from one.

export type Item = Record<string, AttributeValue>;

// An answer inside the Region takes a few ms; the first one of a cold instance also resolves credentials and opens TLS.
// A second covers that, and a table that hangs costs it only once: until it answers again, each operation waits SLOW_MS, so a score still ends before the page gives up.
const ANSWER_MS = 1000;
const SLOW_MS = 250;
const GRACE_MS = 50; // a busy event loop runs the timer before it reads an answer that is already here

let client: DynamoDBClient | undefined;
let slow = false;
let told = false;

/** The table's name, or null when the counts stay in this instance's memory; that is logged once, at the first count of the instance. */
function table(): string | null {
  const name = process.env.COUNTERS_TABLE;
  if (name && interviewSecret()) return name;
  if (!told) console.warn(`counters: in_memory reason=${name ? "secret_unset_or_short" : "table_unset"}`);
  told = true;
  return null;
}

const answered = (e: unknown) => (e as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode !== undefined;

/** One call with a hard time limit (the SDK's own signal does not cover credentials). `again`: may be sent twice when the connection breaks, as a kept
 *  connection does after the instance was frozen. The first may have landed, so it is only for writes that count too much, or nothing, when repeated.
 *  A second send that is refused stays refused: the first is usually lost with its connection, so taking the refusal for its success would let a visitor who waits for a freeze past every limit. */
async function send<T>(call: (db: DynamoDBClient, signal: AbortSignal) => Promise<T>, again: boolean): Promise<T> {
  const db = client ??= new DynamoDBClient({ region: awsRegion(), maxAttempts: 1 });
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timer = setTimeout(() => {
        slow = true;
        reject(new DOMException("", "TimeoutError"));
        stop.abort();
      }, GRACE_MS);
    }, slow ? SLOW_MS : ANSWER_MS);
  });
  const run = async () => {
    try {
      return await call(db, stop.signal);
    } catch (e) {
      if (!again || stop.signal.aborted || answered(e)) throw e;
      return call(db, stop.signal);
    }
  };
  try {
    const out = await Promise.race([run(), late]);
    slow = false;
    return out;
  } catch (e) {
    if (answered(e)) slow = false;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function read(k: string): Promise<Item | undefined> {
  return (await send((db, abortSignal) => db.send(new GetItemCommand({ TableName: table()!, Key: { k: { S: k } }, ConsistentRead: true }), { abortSignal }), true)).Item;
}

/** One conditional UpdateItem. `#name` in an expression is the attribute `name`. When the condition refuses it, `item` is the item as it was. */
export async function write(k: string, update: string, condition: string, values: Record<string, number | AttributeValue>, again = true): Promise<{ ok: boolean; item?: Item }> {
  const command = {
    TableName: table()!, Key: { k: { S: k } }, UpdateExpression: update, ConditionExpression: condition,
    ExpressionAttributeNames: Object.fromEntries([...`${update} ${condition}`.matchAll(/#(\w+)/g)]),
    ExpressionAttributeValues: Object.fromEntries(Object.entries(values).map(([name, v]) => [name, typeof v === "number" ? { N: String(v) } : v])),
    ReturnValuesOnConditionCheckFailure: "ALL_OLD" as const,
  };
  try {
    await send((db, abortSignal) => db.send(new UpdateItemCommand(command), { abortSignal }), again);
    return { ok: true };
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) return { ok: false, item: e.Item };
    throw e;
  }
}

/** For a write inside a map that may not be there: DynamoDB does not document whether it checks the condition or the path first, so an invalid path is read as a refused condition. */
export async function orNoMap(run: Promise<{ ok: boolean; item?: Item }>): Promise<{ ok: boolean; item?: Item }> {
  try {
    return await run;
  } catch (e) {
    if ((e as Error | null)?.name === "ValidationException") return { ok: false };
    throw e;
  }
}

// Short codes only: never a key or an item.
const failed = (e: unknown) => console.error(`counters: table_failed reason=${reasonOf(e)}`);

/** Counts on the table; with no table, or when it fails, on this instance's memory. A write that timed out may still land: it then counts in both, too much and never too little. */
export async function counted<T>(shared: () => Promise<T>, local: () => T): Promise<T> {
  if (!table()) return local();
  try {
    return await shared();
  } catch (e) {
    failed(e);
    return local();
  }
}

/** Corrects something already counted on the table; true when it landed. A correction that fails is only logged, never made in memory. */
export async function corrected(run: () => Promise<{ ok: boolean }>): Promise<boolean> {
  if (!table()) return false;
  try {
    return (await run()).ok;
  } catch (e) {
    failed(e);
    return false;
  }
}

/** Key of a visitor's item. Without the secret it gives back no address, and two hours or two routes of one visitor cannot be linked. */
export const visitorKey = (route: string, hour: number, visitor: string): string =>
  createHmac("sha256", interviewSecret()!).update(`cameiando-visitor-count|${route}|${hour}|${visitor}`).digest("hex");
