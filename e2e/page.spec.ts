import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT } from "./sample-result";

const SAMPLE_BTN = "Probar con una hoja de vida de ejemplo";
const fixture = (n: string) => path.join(__dirname, "fixtures", n);

// No model key on this machine: every test answers /api/score itself.
type Handler = Parameters<Page["route"]>[1];
async function mock(page: Page, fulfill: Handler = (r) => r.fulfill({ json: SAMPLE_RESULT })) {
  const bodies: { body: string | null; type: string | undefined }[] = [];
  await page.route("**/api/score", async (route, request) => {
    bodies.push({ body: request.postData(), type: request.headers()["content-type"] });
    await fulfill(route, request);
  });
  return bodies;
}

test("360x740: no horizontal scroll, sample button above the fold", async ({ page }) => {
  await mock(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const b = await page.getByRole("button", { name: SAMPLE_BTN }).boundingBox();
  expect(b && b.y + b.height <= 740).toBe(true);
});

test("keyboard: upload a DOCX, result heading gets focus", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeFocused();
  await page.keyboard.press("Tab");
  const input = page.locator("#cv-file");
  await expect(input).toBeFocused();
  await input.setInputFiles(fixture("cv-ficticio.docx"));
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toContainText("de 100");
  await expect(h).toBeFocused();
});

test("sample: one click shows the stored 57, seven criteria, the honesty line and makes no request to /api/score", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toHaveText("Tu puntaje: 57 de 100");
  await expect(h).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(/Tu puntaje: 57 de 100/);
  await expect(page.getByText("resultado guardado de la hoja de vida de ejemplo")).toBeVisible();
  await expect(page.locator("li.criterion")).toHaveCount(7);
  expect(calls).toHaveLength(0);
});

test("after a 429 on an upload, the sample button still shows the stored result", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 429, json: { error: "Solo puedes hacer un análisis por hora. Vuelve en una hora." } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".error")).toContainText("Vuelve en una hora");
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu puntaje: 57 de 100");
});

const COPY = {
  rate: "Vuelve en una hora",
  unavailable: "El servicio no está disponible ahora",
  network: "No hay conexión con el servidor",
};
const cases: [string, Handler, string][] = [
  ["429", (r) => r.fulfill({ status: 429, json: { error: "Solo puedes hacer un análisis por hora. Vuelve en una hora." } }), COPY.rate],
  ["503", (r) => r.fulfill({ status: 503, json: { error: "Servicio no configurado." } }), COPY.unavailable],
  ["502", (r) => r.fulfill({ status: 502, json: { error: "Falla del modelo." } }), COPY.unavailable],
  ["aborted request", (r) => r.abort(), COPY.network],
];
for (const [name, handler, copy] of cases) {
  test(`${name}: shows its copy, retry returns to the empty state`, async ({ page }) => {
    await mock(page, handler);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    await expect(page.locator(".error")).toContainText(copy);
    await expect(page.locator(".error")).not.toContainText("{");
    await expect(page.locator(".error")).not.toContainText("un minuto");
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();
    await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeVisible();
    await expect(page.locator(".error")).toHaveCount(0);
  });
}

for (const [status, msg] of [[400, "Tu hoja de vida está vacía."], [413, "Tu hoja de vida es demasiado larga."]] as const) {
  test(`${status}: shows the server message, never raw JSON`, async ({ page }) => {
    await mock(page, (r) => r.fulfill({ status, json: { error: msg } }));
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".error");
    await expect(alert).toContainText(msg);
    await expect(alert).not.toContainText("error");
    await expect(alert).not.toContainText("{");
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();
    await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeVisible();
  });
}

test("files over 2 MB and .txt files are refused without a request", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  const input = page.locator("#cv-file");
  await input.setInputFiles({ name: "grande.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(2_097_153, 1) });
  await expect(page.locator(".error")).toContainText("Ese archivo no sirve");
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await input.setInputFiles({ name: "cv.txt", mimeType: "text/plain", buffer: Buffer.from("hola ".repeat(100)) });
  await expect(page.locator(".error")).toContainText("Ese archivo no sirve");
  expect(calls).toHaveLength(0);
});

test("PDF with a text layer: its text reaches the request", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.pdf"));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("de 100");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toContain("Construí tableros mensuales de ventas");
  expect(calls[0].body).toContain("camila.prueba@example.com");
  for (const h of ["Perfil", "Experiencia", "Formación académica", "Habilidades"]) expect(calls[0].body).toMatch(new RegExp(`^${h}$`, "m"));
});

test("PDF without a text layer shows the unreadable copy and makes no request", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-sin-texto.pdf"));
  await expect(page.locator(".error")).toContainText("No pudimos leer texto en ese archivo");
  expect(calls).toHaveLength(0);
});

test("upload failing with 503 keeps the suggestion to try the sample", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 503, json: { error: "x" } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".error")).toContainText("hoja de vida de ejemplo");
});
