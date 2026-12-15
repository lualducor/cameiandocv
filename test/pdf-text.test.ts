import assert from "node:assert/strict";
import test from "node:test";
import { pageText } from "../app/lib/read-cv.ts";
import type { PdfItem } from "../app/lib/read-cv.ts";
import { scoreCv } from "../lib/score/score.ts";
import { answer } from "./helpers.ts";

// Items shaped like pdfjs getTextContent(): str, hasEOL, transform[5] = vertical position.
const item = (str: string, y: number, hasEOL = false): PdfItem => ({ str, hasEOL, transform: [1, 0, 0, 1, 40, y] });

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
  const items = LINES.flatMap(([s, y]) => { const [a, ...b] = s.split(" "); return [item(a, y), item(b.join(" "), y + 0.5)]; });
  assert.deepEqual(pageText(items).split("\n"), LINES.map(([s]) => s));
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
