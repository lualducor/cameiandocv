// Checks the oversize and rate-limit guards on SCORE_URL, on the match route, the interview route and the jobs route next to it; never prints CV text.
// Needs a fresh server with the default limit (RATE_LIMIT unset) and, for the interview route, INTERVIEW_SECRET set (a dummy value is enough locally).
// With credentials this makes 3 scored requests (3 model calls each), up to 3 matches (4 calls each), up to 3 interview calls and 9 job searches (a vector call each, 3 of them graded by the model); without, up to 3 failing ones of each, and no model call.
const url = process.env.SCORE_URL;
if (!url) {
  console.error("Set SCORE_URL, for example http://localhost:3000/api/score");
  process.exit(2);
}
const post = (body) => fetch(url, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body });

const big = await post("a".repeat(40000));
const oversize = big.status === 413;
if (oversize) console.log("oversize refused");

// A refused input must not use the hour; a valid CV then runs until the 429 (after 3 delivered scores, or after 3 failures that made model calls).
const cv = `MARCADOR-GUARDA-7F3A ${"Ana Prueba, analista de datos ficticia, con experiencia en la preparación de los reportes de ventas para la empresa y el equipo. ".repeat(3)}`;
const short = (await post("muy corto")).status; // 400, gives the slot back
const statuses = [];
for (let i = 0; i < 5 && statuses.at(-1) !== 429; i++) statuses.push((await post(cv)).status);
console.log(`short=${short} then ${statuses.join(",")}`);
const scoreOk = oversize && short === 400 && statuses.at(-1) === 429 && statuses[0] !== 429;

// The match route (MATCH_URL, default: the same host with /api/match) has its own limit, so it is checked on its own.
// The delimiter is MATCH_DELIMITER of lib/match/constants.ts.
const matchUrl = process.env.MATCH_URL ?? url.replace(/\/score$/, "/match");
const DELIM = "\n<<<CAMEIANDO-POSTING>>>\n";
const postMatch = (body) => fetch(matchUrl, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body });
const posting = "Buscamos una persona para el equipo comercial, con experiencia en SQL y en Excel, y con buena comunicación con los equipos de la empresa. ".repeat(3);
const mShort = (await postMatch(cv + DELIM + "muy corto")).status; // 400, gives the slot back
const mFormat = (await postMatch(cv)).status; // no delimiter: 400, gives the slot back
const mForged = (await postMatch(cv + DELIM + "job:0000000000000000")).status; // a posting id is not a posting: 400, no model call
const mStatuses = [];
for (let i = 0; i < 5 && mStatuses.at(-1) !== 429; i++) mStatuses.push((await postMatch(cv + DELIM + posting)).status);
console.log(`match: short=${mShort} format=${mFormat} forged=${mForged} then ${mStatuses.join(",")}`);
const matchOk = mShort === 400 && mFormat === 400 && mForged === 400 && mStatuses.at(-1) === 429 && mStatuses[0] !== 429;

// The interview route (INTERVIEW_URL, default: the same host with /api/interview) takes JSON and has its own limits:
// one new interview per hour, and 3 model calls per visitor per hour, counted before each call (failed calls too), one kept free for the feedback.
const interviewUrl = process.env.INTERVIEW_URL ?? url.replace(/\/score$/, "/interview");
const postInterview = (body) => fetch(interviewUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const iShort = (await postInterview({ cv: "muy corto", lang: "es" })).status; // 400, no model call
const forged = { id: "0".repeat(32), exp: Date.now() + 3_600_000, sig: "0".repeat(64), questions: ["fit", "skill", "star", "gap", "scenario"].map((type, i) => ({ n: i + 1, type, question: `Invented question ${i + 1} of the guard check?` })) };
const iForged = (await postInterview({ cv, lang: "es", interview: forged, answers: ["a", "b", "c", "d", "e"] })).status; // 400 invalid_transcript, no model call
const iStatuses = [];
for (let i = 0; i < 5 && iStatuses.at(-1) !== 429; i++) iStatuses.push((await postInterview({ cv, lang: "es" })).status);
const iLang = (await postInterview({ cv, lang: "fr" })).status; // 400: only "en" and "es", no model call
console.log(`interview: badlang=${iLang} short=${iShort} forged=${iForged} then ${iStatuses.join(",")}`);
const interviewOk = iLang === 400 && iShort === 400 && iForged === 400 && iStatuses.at(-1) === 429 && iStatuses[0] !== 429;

// The jobs route (JOBS_URL, default: the same host with /api/jobs): 10 requests per hour, refused ones included; it answers 200 with or without the models.
const jobsUrl = process.env.JOBS_URL ?? url.replace(/\/score$/, "/jobs");
const postJobs = (body) => fetch(jobsUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const jForged = (await postJobs({ cv, id: "job:../../etc/passwd" })).status; // unknown key: 400
const jStatuses = [];
for (let i = 0; i < 12 && jStatuses.at(-1) !== 429; i++) jStatuses.push((await postJobs({ cv })).status);
console.log(`jobs: forged=${jForged} then ${jStatuses.join(",")}`);
const jobsOk = jForged === 400 && jStatuses.length === 10 && jStatuses.at(-1) === 429;
process.exit(scoreOk && matchOk && interviewOk && jobsOk ? 0 : 1);
