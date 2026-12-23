import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EMBED_DIMENSIONS } from "../score/constants.ts";
import { best } from "./rank.ts";
import type { Posting, Snapshot } from "./snapshot.ts";

// data/vectors.bin: version, dimension and count (uint32, little endian), the 32 bytes of the snapshot's sha256, then one int8 row per posting
// in snapshot order. A row is its vector scaled so that the largest number is 127; a row of zeros is a posting with no vector.
const VERSION = 1;
const HEADER_BYTES = 44;

const readFile = (): Buffer => readFileSync(join(process.cwd(), "data", "vectors.bin"));
let read = readFile;
let loaded = new WeakMap<Snapshot, Vectors | null>();

/** Test hook: another source of the file's bytes, or the real file again. */
export function setVectorsSource(source: () => Buffer = readFile): void {
  read = source;
  loaded = new WeakMap();
}

/** The file for `snap`. `rows[i]` belongs to `snap.postings[i]`. Used by scripts/build-vectors.mjs. */
export function encodeVectors(snap: Snapshot, rows: (number[] | undefined)[]): Buffer {
  const out = Buffer.alloc(HEADER_BYTES + rows.length * EMBED_DIMENSIONS);
  [VERSION, EMBED_DIMENSIONS, rows.length].forEach((n, i) => out.writeUInt32LE(n, i * 4));
  out.write(snap.sha256, 12, "hex");
  rows.forEach((row, d) => {
    if (!row) return;
    const scale = 127 / Math.max(...row.map(Math.abs));
    row.forEach((x, i) => out.writeInt8(Math.round(x * scale), HEADER_BYTES + d * EMBED_DIMENSIONS + i));
  });
  return out;
}

export interface Vectors { rows: Int8Array; norms: Float32Array }

function parse(file: Buffer, snap: Snapshot): Vectors {
  const count = snap.postings.length;
  const header = [0, 4, 8].map((at) => file.readUInt32LE(at));
  if (header[0] !== VERSION || header[1] !== EMBED_DIMENSIONS || file.length !== HEADER_BYTES + header[2] * EMBED_DIMENSIONS) throw new Error("vectors_invalid");
  if (header[2] !== count || file.toString("hex", 12, HEADER_BYTES) !== snap.sha256) throw new Error("vectors_stale");
  const rows = new Int8Array(file.buffer, file.byteOffset + HEADER_BYTES, count * EMBED_DIMENSIONS);
  const norms = Float32Array.from({ length: count }, (_, d) => {
    let sum = 0;
    for (let i = d * EMBED_DIMENSIONS; i < (d + 1) * EMBED_DIMENSIONS; i++) sum += rows[i] * rows[i];
    return Math.sqrt(sum);
  });
  return { rows, norms };
}

/** The vectors of this snapshot, read once per instance; null (also kept) when the file is missing, unusable or built from another snapshot. */
export function loadVectors(snap: Snapshot): Vectors | null {
  let vectors = loaded.get(snap);
  if (vectors === undefined) {
    try {
      vectors = parse(read(), snap);
    } catch (e) {
      vectors = null;
      console.error(`jobs: ${e instanceof Error && e.message.startsWith("vectors_") ? e.message : "vectors_unavailable"}`);
    }
    loaded.set(snap, vectors);
  }
  return vectors;
}

/** The postings closest to `query` by cosine, best first. */
export function nearest(query: number[], { rows, norms }: Vectors, snap: Snapshot): Posting[] {
  return best(Float64Array.from(norms, (norm, d) => {
    if (norm === 0) return -Infinity;
    let sum = 0;
    for (let i = 0, at = d * EMBED_DIMENSIONS; i < EMBED_DIMENSIONS; i++) sum += query[i] * rows[at + i];
    return sum / norm;
  }), snap, -Infinity);
}
