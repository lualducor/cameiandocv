import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { MIN_SECRET_BYTES } from "./constants.ts";
import type { QuestionType } from "./constants.ts";
import type { CvLang } from "../score/lang.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** The secret must exist; in production it must also hold at least 32 bytes. Never read at module load, never logged. */
export function interviewSecret(): string | null {
  const s = process.env.INTERVIEW_SECRET ?? "";
  return !s || (process.env.NODE_ENV === "production" && Buffer.byteLength(s) < MIN_SECRET_BYTES) ? null : s;
}

export interface SignedQuestion { n: number; type: QuestionType; question: string }

/** Hash of the two masked texts the interview was written from. */
export const contextHash = (cv: string, posting: string) => sha(`${cv}\n${posting}`);

export const newInterviewId = () => randomBytes(16).toString("hex"); // 128 bits

/** HMAC-SHA256(secret, interviewId | exp | lang | contextHash | (n:type:sha256(question)) x 5): one signature for the five questions and the interview language. */
export function sign(secret: string, id: string, exp: number, lang: CvLang, ctx: string, questions: SignedQuestion[]): string {
  const parts = [id, String(exp), lang, ctx, ...questions.map((q) => `${q.n}:${q.type}:${sha(q.question)}`)];
  return createHmac("sha256", secret).update(parts.join("|")).digest("hex");
}

export function verify(secret: string, sig: unknown, id: string, exp: number, lang: CvLang, ctx: string, questions: SignedQuestion[]): boolean {
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) return false;
  return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(sign(secret, id, exp, lang, ctx, questions), "hex"));
}
