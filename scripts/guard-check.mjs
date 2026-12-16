// Checks the oversize and rate-limit guards on SCORE_URL; never prints CV text.
// Needs a fresh server with the default limit (RATE_LIMIT unset). With credentials this makes one scored request (3 model calls); without, up to 3 failing ones.
const url = process.env.SCORE_URL;
if (!url) {
  console.error("Set SCORE_URL, for example http://localhost:3000/api/score");
  process.exit(2);
}
const post = (body) => fetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body });

const big = await post("a".repeat(40000));
const oversize = big.status === 413;
if (oversize) console.log("oversize refused");

// A refused input must not use the hour; a valid CV then runs until the 429 (after a delivered score, or after 3 failures that made model calls).
const cv = `MARCADOR-GUARDA-7F3A ${"Ana Prueba, analista de datos ficticia, con experiencia en la preparación de los reportes de ventas para la empresa y el equipo. ".repeat(3)}`;
const short = (await post("muy corto")).status; // 400, gives the slot back
const statuses = [];
for (let i = 0; i < 5 && statuses.at(-1) !== 429; i++) statuses.push((await post(cv)).status);
console.log(`short=${short} then ${statuses.join(",")}`);
process.exit(oversize && short === 400 && statuses.at(-1) === 429 && statuses[0] !== 429 ? 0 : 1);
