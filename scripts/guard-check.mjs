// Checks the oversize and rate-limit guards on SCORE_URL; never prints CV text.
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
let eleventh = 0;
for (let i = 2; i <= 11; i++) eleventh = (await post(cv)).status; // request 1 was the oversize one
console.log(`rate 11th=${eleventh}`);
process.exit(oversize && eleventh === 429 ? 0 : 1);
