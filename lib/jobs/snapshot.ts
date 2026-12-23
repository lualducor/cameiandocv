import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface Posting { id: string; url: string; employer: string; title: string; location: string; last_seen_at: string; text: string }
/** `sha256`: of the file, in hex; the vectors file names the snapshot it belongs to by it. */
export interface Snapshot { snapshot_date: string; sha256: string; postings: Posting[] }

// One constant path: no request value ever reaches a file path.
const readFile = () => readFileSync(join(process.cwd(), "data", "snapshot.json"), "utf8");
let read = readFile;
let cached: Snapshot | null | undefined;

/** Test hook: another source of the file's text, or the real file again. */
export function setSnapshotSource(source: () => string = readFile): void {
  read = source;
  cached = undefined;
}

// https with the host right after the two slashes and no user name, so the link opens the site it seems to name.
function plainLink(url: string): boolean {
  if (!/^https:\/\/[^/\\\s@]/.test(url)) return false;
  try {
    const { username, password } = new URL(url);
    return !username && !password;
  } catch {
    return false;
  }
}

// The file is written by our gated exporter, so only what could hurt a visitor is checked (a `javascript:` link, a card with no title).
function parse(json: string): Snapshot | null {
  const data = JSON.parse(json);
  if (new Date(data?.snapshot_date).toISOString().slice(0, 10) !== data.snapshot_date) return null; // 2026-02-30; an unreadable date throws
  if (data?.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(data.snapshot_date) || !Array.isArray(data.postings)) return null;
  const postings = (data.postings as Partial<Posting>[])
    .filter((p) => plainLink(String(p?.url)) && String(p?.title ?? "").trim())
    .map((p) => ({
      id: String(p.id), url: String(p.url), employer: String(p.employer ?? ""), title: String(p.title),
      location: String(p.location ?? ""), last_seen_at: String(p.last_seen_at ?? ""), text: String(p.text ?? ""),
    }));
  return postings.length ? { snapshot_date: data.snapshot_date, sha256: createHash("sha256").update(json).digest("hex"), postings } : null;
}

/** The snapshot, read once per instance; null (also kept) when the file is missing or unusable. */
export function loadSnapshot(): Snapshot | null {
  if (cached !== undefined) return cached;
  try {
    cached = parse(read());
  } catch {
    cached = null;
  }
  if (!cached) console.error("jobs: snapshot_unavailable");
  return cached;
}
