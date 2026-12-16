// Checks the oversize and rate-limit guards on SCORE_URL; never prints CV text.
// Needs a fresh server with the default limit (RATE_LIMIT unset).
const url = process.env.SCORE_URL;
if (!url) {
  console.error("Set SCORE_URL, for example http://localhost:3000/api/score");
  process.exit(2);
}
const post = (body) => fetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body });

const big = await post("a".repeat(40000));
const oversize = big.status === 413;
if (oversize) console.log("oversize refused");

const cv = "MARCADOR-GUARDA-7F3A Ana Prueba, analista de datos ficticia con tres años de experiencia en reportes.";
const second = (await post(cv)).status; // request 1 was the oversize one and it counted
console.log(`rate 2nd=${second}`);
process.exit(oversize && second === 429 ? 0 : 1);
