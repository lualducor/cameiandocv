// Posts each fixture 3 times to SCORE_URL; prints totals only, never CV text.
// Start the server with RATE_LIMIT=100 for this script (it sends 15 posts).
import { readFileSync } from "node:fs";

const url = process.env.SCORE_URL;
if (!url) {
  console.error("Set SCORE_URL, for example http://localhost:3000/api/score");
  process.exit(2);
}

let stable = 0;
for (let n = 1; n <= 5; n++) {
  const text = readFileSync(new URL(`../fixtures/cv-${n}.txt`, import.meta.url), "utf8");
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: text });
    const body = await res.json();
    runs.push({ total: body.total ?? `HTTP${res.status}`, points: (body.criteria ?? []).map((c) => c.points).join("/") });
  }
  const ok = runs.every((r) => r.total === runs[0].total && r.points === runs[0].points && typeof r.total === "number");
  if (ok) stable++;
  console.log(`cv-${n} totals ${runs.map((r) => r.total).join(",")} ${ok ? "ok" : "FLIP"}`);
}
console.log(`stable ${stable}/5`);
process.exit(stable === 5 ? 0 : 1);
