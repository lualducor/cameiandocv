import assert from "node:assert/strict";
import test from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pageText } from "../app/lib/read-cv.ts";
import type { PdfItem } from "../app/lib/read-cv.ts";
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
