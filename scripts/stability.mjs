// Posts each fixture 3 times to SCORE_URL; prints totals only, never CV text. Runs the Spanish set (cv-1..cv-7) and the English set (en-1..en-5).
// Start the server with RATE_LIMIT=1000 for this script (12 fixtures x 3 posts = 36 posts, 108 model calls).
// LANGS=es or LANGS=en runs one set; ONLY=2,3 runs some fixtures of the chosen set (diagnosis). FIXTURE_DIR + ONLY=name runs other files (probes).
import { readFileSync } from "node:fs";

const url = process.env.SCORE_URL;
if (!url) {
  console.error("Set SCORE_URL, for example http://localhost:3000/api/score");
  process.exit(2);
}

const SETS = { es: { names: [1, 2, 3, 4, 5, 6, 7].map((n) => `cv-${n}`), lang: "es" }, en: { names: [1, 2, 3, 4, 5].map((n) => `en-${n}`), lang: "en" } };
const wanted = (process.env.LANGS ?? "es,en").split(",");
const file = (n) => new URL(`../fixtures/${n}.txt`, import.meta.url);
let allOk = true;
let posts = 0;
const t0 = Date.now();
for (const key of wanted) {
  const set = SETS[key];
  let names = set.names;
  if (process.env.ONLY) names = process.env.ONLY.split(",").map((x) => (process.env.FIXTURE_DIR ? x : /^\d+$/.test(x) ? `${key === "en" ? "en" : "cv"}-${x}` : x));
  let stable = 0;
  for (const n of names) {
    const text = readFileSync(process.env.FIXTURE_DIR ? `${process.env.FIXTURE_DIR}/${n}.txt` : file(n), "utf8");
    const runs = [];
    for (let i = 0; i < 3; i++) {
      posts++;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: text });
      const body = await res.json();
      runs.push({ total: body.total ?? `HTTP${res.status}`, lang: body.lang, points: (body.criteria ?? []).map((c) => c.points).join("/") });
    }
    const ok = runs.every((r) => r.total === runs[0].total && r.points === runs[0].points && r.lang === set.lang && typeof r.total === "number");
    if (ok) stable++;
    console.log(`${n} lang ${runs.map((r) => r.lang).join(",")} totals ${runs.map((r) => r.total).join(",")} ${ok ? "ok" : "FLIP " + runs.map((r) => r.points).join(" | ")} points ${runs[0].points} keywords ${runs.map((r) => String(r.points).split("/")[0]).join(",")} spelling ${runs.map((r) => String(r.points).split("/")[5]).join(",")}`);
  }
  console.log(`stable ${stable}/${names.length} (${key})`);
  if (stable !== names.length) allOk = false;
}
console.log(`seconds per score ${((Date.now() - t0) / 1000 / posts).toFixed(1)} over ${posts} posts`);
process.exit(allOk ? 0 : 1);
