// Regenerates the PDF fixtures with Chromium (no new dependency): node e2e/fixtures/make-pdfs.mjs
import { chromium } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage();
const withText = `<h1>Camila Prueba Ejemplo</h1><p>Analista de datos. Correo: camila.prueba@example.com. Teléfono: +57 300 000 0001.</p>
<h2>Perfil</h2><p>Analista de datos con dos años de práctica en reportes de ventas y limpieza de bases de datos.</p>
<h2>Experiencia</h2><p>Analista de reportes en Empresa Ficticia S.A., 2022 a 2024. Construí tableros mensuales de ventas y reduje el tiempo de cierre de reportes de cinco días a dos.</p>
<p>Auxiliar de datos en Tienda Inventada, 2020 a 2022. Limpié bases de datos en hojas de cálculo y documenté los procesos del equipo.</p>
<h2>Formación académica</h2><p>Profesional en Estadística, Universidad Imaginaria, 2019.</p>
<h2>Habilidades</h2><p>Excel, SQL, Python, tableros de ventas, documentación de procesos.</p>`;
await page.setContent(withText);
await page.pdf({ path: path.join(dir, "cv-ficticio.pdf"), format: "A4" });
await page.setContent('<div style="width:300px;height:300px;background:#888"></div>');
await page.pdf({ path: path.join(dir, "cv-sin-texto.pdf"), format: "A4" });
await browser.close();
