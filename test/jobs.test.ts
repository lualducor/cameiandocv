import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { POST as jobsRoute } from "../app/api/jobs/route.ts";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { checkQuestion } from "../lib/interview/check.ts";
import { NOTE_UNASSESSED } from "../lib/interview/constants.ts";
import { buildFeedback } from "../lib/interview/interview.ts";
import { cvQuery } from "../lib/jobs/query.ts";
import { cityOf, placeGrade } from "../lib/jobs/place.ts";
import type { Seeker } from "../lib/jobs/query.ts";
import { candidates, inTitles, rolesOf, withoutEmployer } from "../lib/jobs/rank.ts";
import { loadSnapshot, setSnapshotSource } from "../lib/jobs/snapshot.ts";
import type { Snapshot } from "../lib/jobs/snapshot.ts";
import { verifyRequirements } from "../lib/match/match.ts";
import { prepare } from "../lib/score/text.ts";
import { withBedrock } from "./helpers.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}.txt`, import.meta.url), "utf8");
let n = 0;
const posting = (title: string, more: Record<string, string> = {}) => ({
  id: String(n++).padStart(16, "0"), url: `https://jobs.example/${n}`, employer: `Employer ${n}`, title, location: "Bogotá, D.C.",
  last_seen_at: "2026-12-21T10:00:00.000Z", text: `Invented posting. ${title}. Requirements and duties of the role.`, ...more,
});
const file = (postings: object[]) => JSON.stringify({ version: 1, snapshot_date: "2026-12-21", postings });
const snap = (postings: ReturnType<typeof posting>[]): Snapshot => ({ snapshot_date: "2026-12-21", sha256: "", postings });
const seeker = (more: Partial<Seeker>): Seeker => ({ text: "", roles: [], skills: [], city: null, abroad: false, ...more });
const thrice = (title: string) => [1, 2, 3].map(() => posting(title));

// every job word the fixtures name, each in three titles
const WORDS = ["Asesor comercial", "Vendedor de tienda", "Analista de datos", "Desarrollador Backend", "Auxiliar administrativo", "Auxiliar de bodega",
  "Jefe de compras", "Asistente", "Coordinador de operaciones", "Practicante", "Técnico electricista"];
const vocabulary = snap(WORDS.flatMap(thrice));

function serve(postings: object[]) {
  setSnapshotSource(() => file(postings));
}

let ips = 0;
async function post(body: unknown, ip = `10.0.0.${ips++}`, type = "application/json") {
  const logs: unknown[][] = [];
  const { info, error } = console;
  console.info = console.error = (...a: unknown[]) => void logs.push(a);
  try {
    // no model answers here: test/rerank.test.ts covers the searches with one
    const res = await withBedrock(async () => { throw new Error("no model"); }, () => jobsRoute(new Request("http://x/api/jobs", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "x-forwarded-for": ip, "content-type": type } })));
    return { status: res.status, headers: res.headers, data: await res.json(), logs: JSON.stringify(logs) };
  } finally {
    console.info = info;
    console.error = error;
  }
}

test("loader: a good file loads once; a bad or missing file is 'no snapshot' and is not read again", () => {
  const info = console.error;
  console.error = () => {};
  try {
    for (const bad of ["not json", JSON.stringify({ version: 2, snapshot_date: "2026-12-21", postings: [] }), file([]), "null",
      ...["2026-99-99", "2026-02-30", "21-12-2026"].map((d) => file([posting("Analista")]).replace("2026-12-21", d))]) {
      let reads = 0;
      setSnapshotSource(() => { reads++; return bad; });
      assert.equal(loadSnapshot(), null);
      assert.equal(loadSnapshot(), null);
      assert.equal(reads, 1);
    }
    setSnapshotSource(() => { throw new Error("ENOENT"); });
    assert.equal(loadSnapshot(), null);
    serve([posting("Analista"), posting("Analista", { url: "javascript:alert(1)" }), posting("Analista", { url: "http://x.example" }), posting("Analista", { url: "https://bank.example@evil.example/login" }), posting("Analista", { url: "https:///bank.example@evil.example/" }),
      posting("Analista", { url: "https:///evil.example/" }), posting("Analista", { url: "https://:pw@evil.example/" }), posting("Analista", { url: "https://" }), posting("  ")]);
    assert.equal(loadSnapshot()?.postings.length, 1);
  } finally {
    console.error = info;
  }
});

test("the invented list of a fresh clone answers both sample CVs with no model, and every row says it is invented", async () => {
  const list = readFileSync(new URL("../fixtures/jobs-invented.json", import.meta.url), "utf8");
  const rows = JSON.parse(list).postings as { url: string; employer: string }[];
  assert.equal(rows.length, 20);
  for (const p of rows) assert.ok(/^https:\/\/jobs\.example\//.test(p.url) && /\(inv/.test(p.employer), p.employer);
  setSnapshotSource(() => list);
  for (const cv of [SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN]) {
    const { status, data } = await post({ cv });
    assert.deepEqual([status, data.jobs.length, data.graded], [200, 5, false]);
    assert.match(data.jobs[0].title, /^(Analista de datos|Data Analyst)/);
  }
});

test("query: the roles of the fixtures and samples; cv-1 and en-1 name none", () => {
  const roles = (cv: string) => rolesOf(cvQuery(prepare(cv)), vocabulary);
  const expected: Record<string, string[]> = {
    "cv-1": [], "en-1": [],
    "cv-3": ["Asesora comercial", "Vendedora"],
    "cv-5": ["Analista de datos", "Analista senior de datos", "Analista junior"],
    "en-3": ["Backend Developer"],
  };
  for (const [name, want] of Object.entries(expected)) {
    const got = roles(fixture(name));
    if (name === "cv-5") assert.ok(got.length === 1 && got[0].startsWith("Analista"), `cv-5: ${got}`); // the three are one role once seniority goes
    else assert.deepEqual(got, want, name);
  }
  for (const name of ["cv-2", "cv-4", "cv-6", "cv-7", "en-2", "en-4", "en-5"]) assert.ok(roles(fixture(name)).length > 0, name);
  for (const cv of [SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN]) assert.ok(roles(cv).length > 0);
  const q = cvQuery(prepare(fixture("cv-3")));
  assert.equal(q.city, "Medellín");
  assert.ok(q.skills.includes("control de inventario"));
});

test("query: a sub-heading inside a job does not hide the older roles, and a certificate after the jobs is not a role", () => {
  for (const h of ["Proyectos:", "Projects:", "Logros:"]) {
    const cv = `Persona\n\nExperiencia\nJefa de datos, 2023 - 2025\n${h}\nPortal de pagos\nAnalista\n2014 - 2022\nCertificaciones\nAWS Practitioner, 2024`;
    assert.deepEqual(cvQuery(cv).roleGroups, [["Jefa de datos"], ["Analista"]], h);
  }
});

test("query: a dated course is not a role; the jobs end at the skills, courses, summary, languages, references and education", () => {
  const roles = (after: string) => cvQuery(`Persona\n\nFormación\nEnfermería, 2008 - 2012\n\nExperiencia\nEnfermera jefe, 2019 - Actualidad\nEnfermera, 2013 - 2019\n${after}`).roleGroups;
  const jobs = [["Enfermera jefe"], ["Enfermera"]];
  assert.deepEqual(roles("Habilidades\nTriage\nCursos\nDiplomado en auditoría en salud, 2020 - 2021\nCurso de ventas, 2016 - 2017\nCurso de sistemas, desde 2024"), jobs);
  for (const h of ["Habilidades", "Skills", "Cursos", "Certificaciones", "Certifications", "Idiomas", "Languages", "Referencias", "References", "Perfil", "Summary", "Educación"]) {
    assert.deepEqual(roles(`${h}\nInglés B2, 2020 - 2021`), jobs, h);
    assert.deepEqual(roles(`${h}\nTriage\nProyectos\nDiplomado, 2020 - 2021`), jobs, h);
  }
});

test("query: a date before the role on the same line does not take the bullet above", () => {
  const cv = "Persona\n\nExperiencia laboral\nApoyo al auxiliar de bodega\n2019 - 2022 | Analista de datos\n";
  assert.deepEqual(cvQuery(cv).roleGroups, [["Analista de datos"]]);
  for (const end of ["Actualmente", "la actualidad", "hasta la fecha", "a la fecha", "Presente"]) assert.deepEqual(cvQuery(`Persona\n\nExperiencia\nAnalista, 2019 - ${end}`).roleGroups, [["Analista"]], end);
});

test("query: only a place line that names a foreign country or US state is abroad", () => {
  const abroad = (...lines: string[]) => cvQuery(["Persona Prueba", ...lines, "", "Experiencia", "Analista, 2020 - 2021"].join("\n")).abroad;
  for (const place of ["Austin, Texas", "Austin, TX", "Miami, Florida", "Bangalore, India", "London, United Kingdom", "Madrid, España", "Lima, Perú", "Córdoba, Argentina", "Washington, D.C.", "Washington, DC", "Denver, Colorado", "London, England"]) {
    assert.equal(abroad(place), true, place);
  }
  for (const place of ["Bogotá, D.C.", "Medellín, Colombia", "Quibdó, Chocó", "Leticia, Amazonas", "Mitú, Vaupés", "Ocaña, Norte de Santander", "Florida, Valle del Cauca",
    "La Argentina, Huila", "Armenia, Quindío", "Bogotá, CO", "Python, SQL", "Ventas, caja",
    "Bogotá, DC", "BOGOTA, DC", "Suba, Bogotá, DC", "Python, SQL, IA", "Persona Prueba, MD", "Ingeniero, MBA, PA", "Cali, VA", "Auditorías, NC"]) {
    assert.equal(abroad(place), false, place);
  }
  assert.equal(abroad("Python, SQL", "Austin, Texas"), true);
  assert.equal(abroad("Cali, Colombia", "Miami, Florida"), false);
  assert.equal(abroad(), false);
  for (const home of ["Medellín, Antioquia", "Bogotá, Cundinamarca", "Cali, Valle"]) {
    for (const other of ["Clientes en Perú, Chile, Ecuador", "MBA, Universidad Inventada, España", "Analista, Banco Inventado, Panamá", "Disponible para viajar, USA"]) {
      assert.equal(abroad(home, other), false, `${home} / ${other}`);
      assert.equal(abroad(other, home), false, `${other} / ${home}`);
    }
  }
  // a home line need not have the shape of a place line
  for (const [home, other] of [
    ["Bogotá", "Clientes en Perú, Chile, Ecuador"], ["Bogotá D.C.", "MBA, Universidad Inventada, España"], ["Medellín", "MBA, Universidad Inventada, España"],
    ["Medellín - Colombia", "Clientes en Perú, Chile, Ecuador"], ["Ciudad: Medellín, Colombia", "Clientes en Perú, Chile, Ecuador"],
    ["Calle 10 # 5-20, Medellín, Colombia", "MBA, Universidad Inventada, España"], ["Tel: 300 000 0009 | Cali, Colombia", "Disponible para viajar, USA"],
  ]) assert.equal(abroad(home, other), false, `${home} / ${other}`);
  for (const [place, other] of [["Austin, Texas", "Clients in, Peru, Chile"], ["London, United Kingdom", "MBA, Invented University, Spain"], ["Denver, Colorado", "Available to travel, USA"]]) {
    assert.equal(abroad(place, other), true, `${place} / ${other}`);
  }
  for (const name of ["en-3", "en-4", "en-5"]) assert.equal(cvQuery(prepare(fixture(name))).abroad, true, name);
});

test("route: a CV from abroad gets cards, remote jobs first, and a typed role is searched as any other; a CV with no place gets cards", async () => {
  serve([...WORDS.flatMap(thrice), posting("Backend Developer (remoto)")]);
  const cv = fixture("en-3");
  assert.equal((await post({ cv })).data.jobs[0].title, "Backend Developer (remoto)");
  assert.ok((await post({ cv, role: "Backend Developer" })).data.jobs.length > 0);
  assert.ok((await post({ cv: fixture("cv-2") })).data.jobs.length > 0);
});

test("role words: anywhere in a title counts, a location word does not; a role can be asked for", () => {
  const s = snap([...thrice("Técnico electricista"), ...thrice("Asesor Bogota")]);
  assert.deepEqual(rolesOf({ roleGroups: [["Electricista"], ["Bogotá"]], skills: [], city: null, abroad: false }, s), ["Electricista"]);
});

test("roles: an employer's name before the role is skipped when it ends in a company suffix and another reading names a role", () => {
  const s = snap([...WORDS, "Operations Analyst", "Retail Manager", "Practicante SAS"].flatMap(thrice));
  const roles = (line: string) => rolesOf(cvQuery(`Persona\n\nExperiencia\n${line}, 2021 - 2022`), s);
  for (const suffix of ["SAS", "S.A.S.", "S.A.S", "S.A.", "SA", "Ltda", "Ltda.", "Ltd", "Limited", "Inc.", "LLC", "Corp", "GmbH", "S.A. E.S.P."]) {
    assert.deepEqual(roles(`Comercial Andina ${suffix}, Analista de compras`), ["Analista de compras"], suffix);
    assert.deepEqual(roles(`Analista de compras, Comercial Andina ${suffix}`), ["Analista de compras"], suffix);
  }
  assert.deepEqual(roles("Lakemont Retail Ltd | Operations Analyst"), ["Operations Analyst"]);
  assert.deepEqual(roles("Comercial Andina SAS"), ["Comercial Andina SAS"]); // nothing else on the line
  assert.deepEqual(roles("Analista de compras en Comercial Andina S.A., Retail Manager"), ["Analista de compras en Comercial Andina S.A."]); // the reading holds a role
  for (const [role, shown] of [["Analista de compras en Empresa Ficticia S.A.", "Analista de compras"], ["Data Analyst at Example Inc.", "Data Analyst"], ["Auxiliar en enfermería en Clínica Ficticia SAS", "Auxiliar en enfermería"],
    ["Auxiliar en enfermería", "Auxiliar en enfermería"], ["Comercial Andina SAS", "Comercial Andina SAS"], ["", ""]]) assert.equal(withoutEmployer(role), shown);
});

test("typed role: whether some title holds a word of it, its translation counts, seniority and function words do not", () => {
  for (const [role, want] of [["astronauta", false], ["senior astronauta", false], ["Jefa de compras", true], ["Data Scientist", true], ["senior", true]] as const) assert.equal(inTitles(role, vocabulary), want, role);
});

test("pair list: common English roles find a Spanish title", () => {
  const found: [string, string][] = [["Accountant", "Contador público"], ["Teacher", "Docente de inglés"], ["Lawyer", "Abogada junior"], ["Driver", "Conductor C2"], ["Cook", "Cocinero"], ["Waiter", "Mesero"], ["Cook", "Auxiliar de cocina"]];
  const s = snap(found.map(([, es]) => posting(es)));
  for (const [en, es] of found) assert.ok(candidates(seeker({ roles: [en] }), s, null).some((p) => p.title === es), en);
});

test("candidates: one card per employer and title, the CV's metropolitan area and remote first, stable order, at most 20", () => {
  const two = snap([posting("Asesor comercial", { employer: "Uno", location: "Medellín" }), posting("Asesor comercial", { employer: "Uno", location: "Soacha, Colombia" }), posting("Asesor comercial remoto", { location: "Cali" })]);
  const places = (city: string | null, abroad = false) => candidates(seeker({ roles: ["Asesor comercial"], city, abroad }), two, null).map((p) => p.location);
  assert.deepEqual(places("bogota").sort(), ["Cali", "Soacha, Colombia"]); // the row kept is the one near home
  assert.deepEqual(places("medellin").sort(), ["Cali", "Medellín"]);
  assert.equal(places(null, true)[0], "Cali"); // from abroad only the remote job can be done
  const many = snap(Array.from({ length: 30 }, () => posting("Asesor comercial")));
  const first = candidates(seeker({ roles: ["Asesor comercial"] }), many, null);
  assert.equal(first.length, 20);
  assert.deepEqual(candidates(seeker({ roles: ["Asesor comercial"] }), many, null), first);
});

test("place: the CV's town comes from its place line or a header line, and never for a CV from abroad", () => {
  const s = snap([posting("Asesor", { location: "Pasto, Nariño, Colombia" })]);
  const city = (line: string) => { const cv = `Persona Prueba\n${line}\n\nExperiencia\nAsesor, 2020 - 2021`; return cityOf(cv, cvQuery(cv), s); };
  for (const [line, want] of [["Bogotá, D.C.", "bogota"], ["Ciudad: Pasto", "pasto"], ["Cali - Colombia", "cali"], ["Python, SQL", null], ["Madrid, España", null]]) assert.equal(city(line!), want, line!);
});

test("place: a title that ends in a far city is a job there; one near the stated place, or that names it, is where it says", () => {
  const bogota = "Bogotá, Colombia";
  const s = snap([
    posting("Ayudante de logística Cali", { location: bogota }), posting("Ayudante de logística Cúcuta", { location: bogota }), posting("Ayudante de logística Soacha", { location: bogota }),
    posting("Ayudante de logística Medellín", { location: "Envigado, Colombia" }), posting("Ayudante de logística Bogotá y Cali", { location: bogota }), posting("Ayudante de logística", { location: bogota }),
  ]);
  const near = (city: string) => s.postings.filter((p) => placeGrade(p, seeker({ city })) === 2).map((p) => p.title.replace("Ayudante de logística", "").trim());
  assert.deepEqual(near("bogota"), ["Soacha", "Bogotá y Cali", ""]);
  assert.deepEqual(near("cali"), ["Cali"]);
  assert.deepEqual(near("medellin"), ["Medellín"]);
  assert.match(candidates(seeker({ roles: ["Ayudante de logística"], city: "cucuta" }), s, null)[0].title, /Cúcuta$/);
});

test("route: cards for a CV with a role, masked, with the role read; cards for cv-1, which names none; a typed role is searched", async () => {
  serve([...WORDS.flatMap(thrice), posting("Persona para todo", { text: fixture("cv-1") })].map((p) => ({ ...p, text: `${p.text} Escribe a rrhh@empleo.example o al 300 123 4567.` })));
  const ok = await post({ cv: fixture("cv-3") });
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.data.role, ok.data.graded], ["Asesora comercial", false]);
  assert.equal(ok.data.date, "2026-12-21");
  assert.ok(ok.data.jobs.length > 0 && ok.data.jobs.length <= 5);
  assert.deepEqual(Object.keys(ok.data.jobs[0]).sort(), ["employer", "id", "last_seen_at", "location", "text", "title", "url"]);
  assert.doesNotMatch(JSON.stringify(ok.data), /rrhh@|300 123 4567/);
  const none = await post({ cv: fixture("cv-1") });
  assert.equal(none.data.role, "");
  assert.equal(none.data.jobs[0].title, "Persona para todo"); // found by the words of the whole CV
  const typed = await post({ cv: fixture("cv-1"), role: "jefe de compras" });
  assert.deepEqual([typed.data.role, typed.data.jobs[0].title, typed.data.noTitle], ["jefe de compras", "Jefe de compras", false]);
  const odd = await post({ cv: fixture("cv-3"), role: "zzqx astronauta" });
  assert.ok(odd.data.jobs.length > 0); // found by the skills of the CV
  assert.deepEqual([odd.data.noTitle, ok.data.noTitle], [true, false]);
  assert.equal((await post({ cv: fixture("cv-3").replace("Asesora comercial", "Asesora comercial en Empresa Ficticia S.A.") })).data.role, "Asesora comercial");
});

test("route: every refusal", async () => {
  serve(thrice("Analista"));
  const cv = fixture("cv-3");
  for (const body of ["not json", "[1]", { cv: 1 }, { cv, id: "job:../../etc/passwd" }, { cv, role: "a" }, { cv, role: "a".repeat(81) }]) {
    const r = await post(body);
    assert.equal(r.status, 400);
    assert.equal(r.data.code, "format");
  }
  assert.equal((await post({ cv: "" })).status, 400);
  assert.equal((await post({ cv: "muy corto" })).status, 400);
  assert.equal((await post({ cv }, undefined, "text/plain")).status, 415);
  assert.equal((await post({ cv: "a".repeat(30001) })).status, 413);
  assert.equal((await post("a".repeat(200001))).status, 413);
  const french = await post({ cv: "Je cherche un poste dans une entreprise à Paris, avec une grande motivation. ".repeat(5) });
  assert.equal(french.status, 422);
  setSnapshotSource(() => { throw new Error("ENOENT"); });
  const gone = await post({ cv });
  assert.equal(gone.status, 503);
  assert.equal(gone.data.code, "no_snapshot");
});

test("route: 10 requests an hour, refused ones included, keyed on the proxy's entry", async () => {
  serve(thrice("Analista"));
  for (let i = 0; i < 10; i++) assert.notEqual((await post("x", `1.1.1.${i}, 9.9.9.9`)).status, 429);
  const last = await post({ cv: fixture("cv-3") }, "2.2.2.2, 9.9.9.9");
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get("retry-after")) > 0);
});

test("route: neither the CV nor the role reaches a log", async () => {
  serve(thrice("Analista de datos"));
  const cv = `${fixture("cv-5")}\nMARCADOR-7F3A`;
  for (const body of [{ cv }, { cv, role: "MARCADOR-7F3A" }, { cv, extra: "MARCADOR-7F3A" }]) assert.doesNotMatch((await post(body)).logs, /MARCADOR|Analista/);
});

test("query: hostile input stays fast", () => {
  for (const unit of ["a", "a,", "2020,", ".", "( ", "a - ", "1 "]) {
    const long = unit.repeat(30000).slice(0, 30000);
    const start = performance.now();
    cvQuery(`x\n${long}\nExperiencia\n${long}\nHabilidades\n${long}`);
    assert.ok(performance.now() - start < 200, JSON.stringify(unit));
  }
});

test("query: a CV that names hundreds of roles gives ranking at most 12 of them", () => {
  const years = Array.from({ length: 556 }, (_, i) => `Analista rol${i} de datos, 2020 - 2021`).join("\n");
  const query = cvQuery(`Persona\n\nExperiencia laboral\n${years}`);
  assert.equal(query.roleGroups.length, 12);
  assert.ok(rolesOf(query, vocabulary).length <= 12); // ranking work is rows times these
});

test("interview feedback with a link, an email or a phone is replaced, and clean feedback is kept", () => {
  const answers = Array.from({ length: 5 }, () => "I answered calls and closed the daily cash count.");
  for (const bad of ["Pay at https://evil.example first.", "Call 300 123 4567 to confirm.", "Write to a@evil.example."]) {
    const [first, second] = buildFeedback([
      { n: 1, quote: "closed the daily cash count", strength: bad, improve: bad },
      { n: 2, quote: "closed the daily cash count", strength: "Clear and concrete.", improve: "Say how often." },
    ] as Parameters<typeof buildFeedback>[0], answers, "en");
    assert.deepEqual([first.strength, first.improve], [NOTE_UNASSESSED.en, NOTE_UNASSESSED.en], bad);
    assert.deepEqual([second.strength, second.improve], ["Clear and concrete.", "Say how often."]);
  }
});

test("a hostile posting: requirement and question lines with a link, an email or a phone are dropped", () => {
  const source = "Experiencia en ventas. Manejo de caja.";
  const req = (text: string, quote: string) => ({ text, quote, kind: "required" as const });
  for (const bad of ["Pay the exam at https://evil.example", "Visit www.evil.example", "WhatsApp 300 123 4567", "Write to a@evil.example"]) {
    assert.deepEqual(verifyRequirements([req(bad, "Experiencia en ventas")], source), [], bad);
    assert.equal(checkQuestion(`Could you confirm this: ${bad}, before the interview?`, "fit", "en"), "contact", bad);
  }
  assert.equal(verifyRequirements([req("5 to 10 years in sales", "Experiencia en ventas")], source).length, 1);
});

test("teardown: the real file again", () => setSnapshotSource());
