// Turns stored Titan vectors plus a snapshot into data/vectors.bin (int8, snapshot order). Reads files only: no model call.
// node scripts/build-vectors.mjs <vectors.jsonl> [snapshot.json] [out.bin]; a line of the jsonl is {"key": <posting url>, "v": [512 numbers]}.
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { EMBED_DIMENSIONS } from "../lib/score/constants.ts";
import { loadSnapshot, setSnapshotSource } from "../lib/jobs/snapshot.ts";
import { encodeVectors } from "../lib/jobs/vectors.ts";

const [vectors, snapshot = "data/snapshot.json", out = "data/vectors.bin"] = process.argv.slice(2);
if (!vectors) {
  console.error("usage: node scripts/build-vectors.mjs <vectors.jsonl> [snapshot.json] [out.bin]");
  process.exit(2);
}
setSnapshotSource(() => readFileSync(snapshot, "utf8"));
const snap = loadSnapshot(); // the app's own reading, so the rows match the postings it serves
if (!snap) process.exit(1);

const byUrl = new Map();
for await (const line of createInterface({ input: createReadStream(vectors), crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  const { key, v } = JSON.parse(line);
  if (Array.isArray(v) && v.length === EMBED_DIMENSIONS) byUrl.set(key, v);
}
const rows = snap.postings.map((p) => byUrl.get(p.url));
const found = rows.filter(Boolean).length;
console.log(`${found}/${rows.length} postings have a vector`);
if (found < 0.99 * rows.length) {
  console.error("under 99%: nothing written");
  process.exit(1);
}
const file = encodeVectors(snap, rows);
writeFileSync(out, file);
console.log(`${out}: ${file.length} bytes, snapshot ${snap.sha256.slice(0, 16)}`);
