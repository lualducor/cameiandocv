import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { docxHeader, pageText, readCv, isValidCvFile, MAX_BYTES } from "../app/lib/read-cv.ts";
import type { PdfItem } from "../app/lib/read-cv.ts";
import { prepare } from "../lib/score/text.ts";
import { scoreCv } from "../lib/score/score.ts";
import { answer } from "./helpers.ts";

// Items shaped like pdfjs getTextContent(): str, hasEOL, transform[4] and [5] = position, width and height in the same unit.
const item = (str: string, y: number, hasEOL = false, x = 40): PdfItem => ({ str, hasEOL, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10 });

/** The text the app reads from a one-page PDF whose page draws `content`: F1 is Helvetica, F2 Helvetica-Bold. */
async function pdfText(content: string): Promise<string> {
  const font = (name: string) => `<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>>>",
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`, font("Helvetica"), font("Helvetica-Bold"),
  ];
  let pdf = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const offset = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return offset; });
  const xref = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 7/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  const doc = await getDocument({ data: new Uint8Array(Buffer.from(pdf, "latin1")), verbosity: 0 }).promise;
  return pageText((await (await doc.getPage(1)).getTextContent()).items as PdfItem[]);
}

const LINES: [string, number][] = [
  ["Camila Prueba Ejemplo", 800], ["Correo: camila.prueba@example.com. Teléfono: +57 300 000 0001.", 780],
  ["Perfil", 750], ["Analista de datos con dos años de práctica en reportes de ventas y limpieza de bases de datos.", 730],
  ["Experiencia", 700], ["Analista de reportes en Empresa Ficticia S.A., 2022 a 2024. Construí tableros mensuales de ventas.", 680],
  ["Auxiliar de datos en Tienda Inventada, 2020 a 2022. Limpié bases de datos en hojas de cálculo.", 660],
  ["Formación académica", 630], ["Profesional en Estadística, Universidad Imaginaria, 2019.", 610],
  ["Habilidades", 580], ["Excel, SQL, Python, tableros de ventas, documentación de procesos.", 560],
];

test("pageText breaks lines at hasEOL", () => {
  const items = LINES.map(([s, y]) => item(s, y, true));
  assert.deepEqual(pageText(items).split("\n"), LINES.map(([s]) => s));
});

test("pageText breaks lines where the vertical position changes, and keeps one line together", () => {
  const items = LINES.flatMap(([s, y]) => { const [a, ...b] = s.split(" "); return [item(a, y), item(b.join(" "), y + 0.5, false, 40 + a.length * 5 + 3)]; });
  assert.deepEqual(pageText(items).split("\n"), LINES.map(([s]) => s));
});

test("lines closer than two lines of text but apart stay apart", () => {
  assert.equal(pageText([item("Experiencia", 700), item("Analista", 692)]), "Experiencia\nAnalista");
});

test("a real PDF: a change of font or size inside a word adds no space", async () => {
  assert.equal(await pdfText("BT /F1 16 Tf 40 700 Td (E) Tj /F1 12 Tf (XPERIENCIA) Tj ET"), "EXPERIENCIA");
  assert.equal(await pdfText("BT /F1 12 Tf 40 700 Td (Formaci) Tj /F2 12 Tf (\xf3) Tj /F1 12 Tf (n) Tj ET"), "Formación");
  assert.equal(await pdfText("BT /F1 12 Tf 40 700 Td (Correo: ) Tj /F2 12 Tf (ana) Tj /F1 12 Tf (@example.com) Tj ET"), "Correo: ana@example.com");
});

test("a real PDF: slanted text that starts inside a word stays on the line; one that starts apart is read as before", async () => {
  assert.equal(await pdfText("BT /F1 12 Tf 1 0 0 1 40 700 Tm (ana.prueba@e) Tj 1 0 0.33 1 119.6 700 Tm (xample.com) Tj ET"), "ana.prueba@example.com");
  assert.equal(await pdfText("BT /F1 12 Tf 1 0 0 1 40 700 Tm (Cargo:) Tj 1 0 0.33 1 90 700 Tm (Analista) Tj ET"), "Cargo:\nAnalista");
  // pdfjs may send that line end as an empty item with no height: this is what Chrome's PDFs give
  assert.equal(pageText([{ str: "ana@e", transform: [12, 0, 0, 12, 40, 700], width: 30, height: 12 }, { str: "", hasEOL: true, transform: [12, 0, 3, 12, 70.1, 700], width: 0, height: 0 }, { str: "xample.com", transform: [12, 0, 3, 12, 70.1, 700], width: 60, height: 12.6 }]), "ana@example.com");
  // rotated lines share their vertical position: they are lines, not pieces of a word
  assert.equal(pageText([{ str: "SQL", hasEOL: true, transform: [0, 12, -12, 0, 40, 100], width: 22, height: 12 }, { str: "Excel", transform: [0, 12, -12, 0, 55, 100], width: 28, height: 12 }]), "SQL\nExcel");
});

test("a real PDF: words that are apart keep a space, with or without a space character between them", async () => {
  assert.equal(await pdfText("BT /F2 12 Tf 40 700 Td (Cargo:) Tj /F1 12 Tf ( Analista) Tj ET"), "Cargo: Analista");
  assert.equal(await pdfText("BT /F2 12 Tf 1 0 0 1 40 700 Tm (Cargo:) Tj /F1 12 Tf 1 0 0 1 85 700 Tm (Analista) Tj ET"), "Cargo: Analista");
  // 2.2 points after a 24 point letter, before 8 point text: pdfjs sends no space item
  assert.equal(await pdfText("BT /F1 24 Tf 1 0 0 1 40 700 Tm (Ana) Tj /F1 8 Tf 1 0 0 1 84.9 700 Tm (Analista) Tj ET"), "Ana Analista");
  // the dates of the right column are drawn before the role of the left one
  assert.equal(await pdfText("BT /F1 12 Tf 1 0 0 1 300 700 Tm (2020 - 2022) Tj 1 0 0 1 40 700 Tm (Analista) Tj ET"), "2020 - 2022 Analista");
});

test("headings extracted from a PDF cost no section points with a stubbed model", async () => {
  const text = pageText(LINES.map(([s, y]) => item(s, y, true)));
  for (const h of ["Perfil", "Experiencia", "Formación académica", "Habilidades"]) assert.match(text, new RegExp(`^${h}$`, "m"));
  const r = await scoreCv(text, { callModel: async () => answer() });
  const sections = r.criteria.find((c) => c.id === "sections");
  assert.equal(sections?.points, sections?.max);
  assert.deepEqual(sections?.fixes, []);
  // the old join (one line per page) is what cost the points
  const flat = LINES.map(([s]) => s).join(" ");
  const old = await scoreCv(flat, { callModel: async () => answer() });
  assert.ok((old.criteria.find((c) => c.id === "sections")?.points ?? 10) < 10);
});

/** A zip with these files, deflated, as Word writes a DOCX. */
function zip(files: Record<string, string>): ArrayBuffer {
  const parts: Buffer[] = [], index: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(Buffer.byteLength(text), 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data); index.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22), size = index.reduce((n, b) => n + b.length, 0);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...index, end])).buffer;
}

test("DOCX: the page headers are read once each, and masked like the rest; a broken or huge one is left out", async () => {
  const p = (...runs: string[]) => `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${runs.map((r) => `<w:r><w:t xml:space="preserve">${r}</w:t></w:r>`).join("")}</w:p>`;
  const header = `<w:hdr>${p("Ana &amp; Prueba")}${p("Correo: ", "ana@exam", "ple.com")}${p("(601) 000 0006")}</w:hdr>`;
  const text = await docxHeader(zip({ "word/document.xml": p("Cuerpo"), "word/header1.xml": header, "word/header2.xml": header, "word/footer1.xml": p("Página 1") }));
  assert.equal(text, "Ana & Prueba\nCorreo: ana@example.com\n(601) 000 0006");
  assert.equal(prepare(text), "Ana & Prueba\nCorreo: [CORREO]\n[TELÉFONO]");
  assert.equal(await docxHeader(zip({ "word/header1.xml": p("a".repeat(5_000_000)) })), "");
  assert.equal(await docxHeader(zip({ "word/document.xml": p("Cuerpo") })), "");
  assert.equal(await docxHeader(new ArrayBuffer(10)), "");
});

const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
const box = `<w:r><w:pict><v:shape><v:textbox><w:txbxContent><w:p>${run("6012345678")}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"';

test("DOCX header: two numbers that a tab, a break or a text box separates stay two", async () => {
  const header = async (inner: string) => prepare(await docxHeader(zip({ "word/header1.xml": `<w:hdr><w:p>${inner}</w:p></w:hdr>` })));
  assert.equal(await header(`${run("C.C. 1020345678")}<w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/></w:r>${run("3001234567")}`), "C.C. [TELÉFONO] [TELÉFONO]");
  for (const gap of ["<w:r><w:cr/></w:r>", "<w:r><w:br/></w:r>", '<w:r><w:br w:type="textWrapping" w:clear="all"/></w:r>']) {
    assert.equal(await header(run("3001234567") + gap + run("6012345678")), "[TELÉFONO]\n[TELÉFONO]", gap);
  }
  assert.equal(await header(run("3001234567") + box), "[TELÉFONO]\n[TELÉFONO]");
  assert.equal(await header(`${run("300")}<w:r><w:noBreakHyphen/></w:r>${run("1234567")}`), "[TELÉFONO]");
});

test("DOCX header: only the first 20 are read", async () => {
  const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`word/header${i + 1}.xml`, `<w:hdr><w:p>${run(`Línea ${i + 1}`)}</w:p></w:hdr>`]));
  assert.equal((await docxHeader(zip(files))).split("\n").length, 20);
});

test("DOCX body: a break or a text box between two numbers keeps them apart, and the rest reads as before", async () => {
  const filler = `<w:p>${run("Texto de prueba. ".repeat(15).trim())}</w:p>`;
  const body = async (inner: string) => {
    const document = `<w:document ${NS}><w:body>${filler}<w:p>${inner}</w:p><w:p>${run("Uno")}<w:r><w:tab/></w:r>${run("dos")}</w:p></w:body></w:document>`;
    return prepare(await readCv(new File([zip({ "word/document.xml": document })], "cv.docx"))).split(/\n+/).slice(1);
  };
  for (const gap of ["<w:r><w:br/></w:r>", '<w:r><w:br w:type="page"/></w:r>']) {
    assert.deepEqual(await body(run("3001234567") + gap + run("6012345678")), ["[TELÉFONO]", "[TELÉFONO]", "Uno dos"], gap);
  }
  assert.deepEqual(await body(run("3001234567") + box), ["[TELÉFONO]", "[TELÉFONO]", "Uno dos"]);
});

test("a file is accepted by its name and size, whatever type the phone gives it", () => {
  const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });
  for (const type of ["", "application/pdf", "application/octet-stream", "application/x-pdf", "application/zip"]) for (const name of ["cv.pdf", "CV.PDF", "cv.docx"]) assert.ok(isValidCvFile(file(name, type)), `${name} ${type}`);
  assert.ok(isValidCvFile(file("cv.pdf", "", MAX_BYTES)));
  for (const f of [file("cv.pdf", "", 0), file("cv.pdf", "application/pdf", MAX_BYTES + 1), file("cv.txt", "application/pdf"), file("cvpdf", "application/pdf"), file("cv.pdf.zip", "")]) assert.ok(!isValidCvFile(f), f.name);
});
