import { ConditionalCheckFailedException, DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { resetRefused } from "../lib/score/rate-limit.ts";
import type { AttributeValue, UpdateItemCommandInput } from "@aws-sdk/client-dynamodb";

type Item = Record<string, AttributeValue>;
const answered = { httpStatusCode: 400 };
/** An error the service answered with, such as ThrottlingException. */
export const awsError = (name: string) => Object.assign(new Error(name), { name, $metadata: answered });
/** A connection that broke before any answer. */
export const reset = () => Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
const invalid = (why: string) => Object.assign(awsError("ValidationException"), { message: why });

/** What a call does in place of its normal answer; `land` applies the write. Return undefined for the normal answer. */
export type Fault = (input: UpdateItemCommandInput, n: number, land: () => unknown) => Promise<unknown> | undefined;

/** A DynamoDB table in memory that parses and evaluates the expressions it is sent, with the rules of the service that a wrong expression would break:
 *  names and values all defined and all used, no bare attribute name (it could be a reserved word), no path into a map that is not there, no two clauses on one path. */
export class FakeTable {
  items = new Map<string, Item>();
  sent: UpdateItemCommandInput[] = [];
  reads = 0;
  fault: Fault = () => undefined;
  delay: (input: UpdateItemCommandInput) => number = () => 0;
  pathFirst = false; // check the paths of the update before the condition: AWS does not document the order
  pending = 0; // calls not answered yet
  maxAttempts = 0; // of the client that called last

  async send(command: { input: UpdateItemCommandInput }): Promise<unknown> {
    this.pending++;
    try { return await this.answer(command); } finally { this.pending--; }
  }

  private async answer(command: { input: UpdateItemCommandInput }): Promise<unknown> {
    const input = structuredClone(command.input), write = command instanceof UpdateItemCommand;
    this.sent.push(input);
    if (!write) this.reads++;
    const run = () => (write ? this.update(input) : { Item: structuredClone(this.items.get(input.Key!.k.S!)) });
    const other = this.fault(input, this.sent.length, run);
    if (other) return other;
    await new Promise((r) => setTimeout(r, this.delay(input)));
    return run(); // one synchronous step: as atomic as the service
  }

  private update(input: UpdateItemCommandInput) {
    const names = input.ExpressionAttributeNames ?? {}, values = input.ExpressionAttributeValues ?? {};
    const used = new Set<string>();
    const old = this.items.get(input.Key!.k.S!);
    const item: Item = structuredClone(old ?? input.Key!);
    let tokens: string[] = [];
    const lex = (s: string) => {
      tokens = s.match(/[#:]?\w+|<=|>=|<>|[()<>=,.]|\S/g) ?? [];
    };
    const next = (want?: string) => {
      const t = tokens.shift();
      if (t === undefined || (want && t !== want)) throw invalid(`expected ${want ?? "a token"}, got ${t}`);
      return t;
    };
    const path = (): string[] => {
      const out: string[] = [];
      do {
        const t = next();
        if (!t.startsWith("#") || !(t in names)) throw invalid(`attribute ${t}`);
        used.add(t);
        out.push(names[t]);
      } while (tokens[0] === "." && next("."));
      return out;
    };
    const value = (): AttributeValue => {
      const t = next();
      if (!t.startsWith(":") || !(t in values)) throw invalid(`value ${t}`);
      used.add(t);
      return values[t];
    };
    const get = (from: Item | undefined, p: string[]): AttributeValue | undefined => p.slice(1).reduce((v: AttributeValue | undefined, key) => v?.M?.[key], from?.[p[0]]);
    const parent = (p: string[]): Item => {
      const into = p.length === 1 ? item : get(item, p.slice(0, -1))?.M;
      if (!into) throw invalid("The document path provided in the update expression is invalid for update");
      return into;
    };
    // condition: OR of ANDs of terms
    const term = (): boolean => {
      const t = tokens[0];
      if (t === "(") { next(); const r = or(); next(")"); return r; }
      if (t === "attribute_exists" || t === "attribute_not_exists") {
        next(); next("(");
        const there = get(old, path()) !== undefined;
        next(")");
        return there === (t === "attribute_exists");
      }
      let a: AttributeValue | undefined;
      if (t === "size") {
        next(); next("(");
        const map = get(old, path())?.M;
        next(")");
        a = map && { N: String(Object.keys(map).length) };
      } else a = get(old, path());
      const op = next(), b = value();
      if (a?.N === undefined || b.N === undefined) return false;
      const x = Number(a.N), y = Number(b.N);
      if (op === "<") return x < y;
      if (op === "<=") return x <= y;
      if (op === ">") return x > y;
      throw invalid(`operator ${op}`);
    };
    const and = (): boolean => { let r = term(); while (tokens[0] === "AND") { next(); const b = term(); r = r && b; } return r; };
    const or = (): boolean => { let r = and(); while (tokens[0] === "OR") { next(); const b = and(); r = r || b; } return r; };
    lex(input.ConditionExpression!);
    const pass = or();
    if (tokens.length) throw invalid(`left over: ${tokens.join(" ")}`);

    const changes: (() => void)[] = [], touched: string[] = [], clauses = new Set<string>();
    const claim = (p: string[]) => {
      const at = p.join(".");
      if (touched.some((o) => o === at || o.startsWith(`${at}.`) || at.startsWith(`${o}.`))) throw invalid(`two document paths overlap: ${at}`);
      touched.push(at);
      return p;
    };
    lex(input.UpdateExpression!);
    while (tokens.length) {
      const clause = next();
      if (!["SET", "ADD", "REMOVE"].includes(clause) || clauses.has(clause)) throw invalid(`clause ${clause}`);
      clauses.add(clause);
      do {
        const p = claim(path()), key = p.at(-1)!;
        if (this.pathFirst) parent(p);
        if (clause === "SET") {
          next("=");
          const v = value();
          changes.push(() => { parent(p)[key] = v; });
        } else if (clause === "ADD") {
          const v = value();
          if (v.N === undefined) throw invalid("ADD takes a number");
          changes.push(() => { parent(p)[key] = { N: String(Number(parent(p)[key]?.N ?? 0) + Number(v.N)) }; });
        } else changes.push(() => { delete parent(p)[key]; });
      } while (tokens[0] === "," && next(","));
    }
    for (const t of [...Object.keys(names), ...Object.keys(values)]) if (!used.has(t)) throw invalid(`unused ${t}`);
    if (!pass) {
      throw new ConditionalCheckFailedException({ message: "The conditional request failed", $metadata: answered, ...(input.ReturnValuesOnConditionCheckFailure === "ALL_OLD" && { Item: old && structuredClone(old) }) });
    }
    changes.forEach((c) => c());
    this.items.set(input.Key!.k.S!, item);
    return { $metadata: { httpStatusCode: 200 } };
  }
}

export const SECRET = "dev-only-not-a-secret-of-32-bytes!"; // dummy value, local tests only

/** Runs `run` with the table configured and answered by `fake`: no network. Returns what the counters logged. */
export async function withTable(fake: FakeTable, run: () => Promise<unknown>): Promise<string[]> {
  const proto = DynamoDBClient.prototype as unknown as { send: unknown }, real = proto.send;
  const saved = { COUNTERS_TABLE: process.env.COUNTERS_TABLE, INTERVIEW_SECRET: process.env.INTERVIEW_SECRET };
  const { info, warn, error } = console, lines: string[] = [];
  process.env.COUNTERS_TABLE = "counters-test";
  process.env.INTERVIEW_SECRET = SECRET;
  resetRefused();
  proto.send = async function (this: DynamoDBClient, command: { input: UpdateItemCommandInput }) {
    fake.maxAttempts = await this.config.maxAttempts();
    return fake.send(command);
  };
  console.info = console.warn = console.error = (line: unknown) => { if (String(line).startsWith("counters:")) lines.push(String(line)); };
  try {
    await run();
    return lines;
  } finally {
    proto.send = real;
    Object.assign(console, { info, warn, error });
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}
