import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT } from "./sample-result";
import { SAMPLE_RESULT as STORED } from "../app/lib/sample-result";

const SAMPLE_BTN = "See an example";
const RETRY = "Try again";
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
  await page.getByRole("button", { name: SAMPLE_BTN }).focus();
  await page.keyboard.press("Tab");
  const input = page.locator("#cv-file");
  await expect(input).toBeFocused();
  await input.setInputFiles(fixture("cv-ficticio.docx"));
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toContainText("out of 100");
  await expect(h).toBeFocused();
});

test("default language is English; the selector switches to Spanish and the choice survives a reload", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle("cameiandocv");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How strong is your CV?");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Qué tan fuerte es tu hoja de vida?");
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CO");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Qué tan fuerte es tu hoja de vida?");
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CO");
  await page.getByRole("button", { name: "EN" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

for (const lang of ["en", "es"] as const) {
  test(`375 wide, ${lang}: no horizontal scroll on the start page, the result and an error`, async ({ page }) => {
    await mock(page, (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.setViewportSize({ width: 375, height: 800 });
    const width = () => page.evaluate(() => document.documentElement.scrollWidth);
    await page.goto("/");
    expect(await width()).toBeLessThanOrEqual(375);
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    await expect(page.locator(".state-card[role=alert]")).toBeVisible();
    expect(await width()).toBeLessThanOrEqual(375);
    await page.getByRole("button").filter({ hasText: lang === "en" ? "See the example" : "Ver el ejemplo" }).click();
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
    expect(await width()).toBeLessThanOrEqual(375);
  });
}

test("sample: one click shows the stored 57, seven criteria, the honesty line and makes no request to /api/score", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toHaveText("Your score: 57 out of 100");
  await expect(h).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(/Your score: 57 out of 100/);
  await expect(page.getByText("stored result for the sample CV")).toBeVisible();
  await expect(page.getByText("Corrections are written in Spanish, the language of the CV")).toBeVisible();
  await expect(page.locator("[data-criterion]")).toHaveCount(7);
  expect(calls).toHaveLength(0);
});

test("result: correction marks, hidden identical fix, quoted sentences, checkbox count", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  const spelling = page.locator('[data-criterion="spelling"]');
  await expect(spelling.locator("del")).toHaveText(["analisis", "gestion"]);
  await expect(spelling.locator("ins")).toHaveText(["análisis", "gestión"]);
  await expect(spelling.locator('input[type="checkbox"]')).toHaveCount(3); // the fix whose before and after are equal is not shown
  await expect(page.locator('[data-criterion="achievements"]')).toContainText("Apoyé en la gestion de reportes mensuales para el área comercial.");
  await expect(page.locator('[data-criterion="achievements"] .fix-note').first()).toHaveText("Agrega el resultado, con una cifra o alcance");
  await expect(page.getByText("0 of 17 done")).toBeVisible();
  await spelling.locator('input[type="checkbox"]').first().check();
  await expect(page.getByText("1 of 17 done")).toBeVisible();
  const total = STORED.criteria.reduce((n, c) => n + c.points, 0);
  expect(total).toBe(57);
});

test("after a 429 on an upload, the sample button still shows the stored result", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "Solo puedes hacer un análisis por hora. Vuelve en una hora." } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".state-card[role=alert]")).toContainText("You can try again in 42 minutes");
  await page.getByRole("button", { name: "See the example" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your score: 57 out of 100");
});

const COPY = {
  rate: "You can try again in about an hour",
  unavailable: "The analysis service did not respond",
  network: "Check your internet",
};
const cases: [string, Handler, string][] = [
  ["429 without retry-after", (r) => r.fulfill({ status: 429, json: { error: "Solo puedes hacer un análisis por hora. Vuelve en una hora." } }), COPY.rate],
  ["503", (r) => r.fulfill({ status: 503, json: { error: "Servicio no configurado." } }), COPY.unavailable],
  ["502", (r) => r.fulfill({ status: 502, json: { error: "Falla del modelo." } }), COPY.unavailable],
  ["aborted request", (r) => r.abort(), COPY.network],
];
for (const [name, handler, copy] of cases) {
  test(`${name}: shows its copy and offers the example`, async ({ page }) => {
    await mock(page, handler);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(copy);
    await expect(alert).not.toContainText("{");
    await expect(alert.getByRole("button", { name: /example/ })).toBeVisible();
    if (!name.startsWith("429")) {
      await alert.getByRole("button", { name: RETRY }).click();
      await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeVisible();
      await expect(page.locator(".state-card[role=alert]")).toHaveCount(0);
    }
  });
}

for (const [status, msg] of [[400, "Tu hoja de vida está vacía."], [413, "Tu hoja de vida es demasiado larga."]] as const) {
  test(`${status}: shows the server message, never raw JSON`, async ({ page }) => {
    await mock(page, (r) => r.fulfill({ status, json: { error: msg } }));
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(msg);
    await expect(alert).not.toContainText("error");
    await expect(alert).not.toContainText("{");
    await alert.getByRole("button", { name: RETRY }).click();
    await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeVisible();
  });
}

test("files over 2 MB and .txt files are refused without a request, each with its own card", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles({ name: "grande.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(2_097_153, 1) });
  await expect(page.locator(".state-card[role=alert]")).toContainText("Your file is over 2 MB");
  await page.locator(".state-card[role=alert]").getByRole("button", { name: "See the example" }).click();
  await page.getByRole("button", { name: "Analyze another CV" }).click();
  await page.locator("#cv-file").setInputFiles({ name: "cv.txt", mimeType: "text/plain", buffer: Buffer.from("hola ".repeat(100)) });
  await expect(page.locator(".state-card[role=alert]")).toContainText("That file will not work");
  expect(calls).toHaveLength(0);
});

test("PDF with a text layer: its text reaches the request", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.pdf"));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toContain("Construí tableros mensuales de ventas");
  expect(calls[0].body).toContain("camila.prueba@example.com");
  for (const h of ["Perfil", "Experiencia", "Formación académica", "Habilidades"]) expect(calls[0].body).toMatch(new RegExp(`^${h}$`, "m"));
});

test("PDF without a text layer shows the unreadable copy and makes no request", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-sin-texto.pdf"));
  await expect(page.locator(".state-card[role=alert]")).toContainText("We could not read the text");
  expect(calls).toHaveLength(0);
});

test("a failed upload keeps offering the stored example", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 503, json: { error: "x" } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await page.locator(".state-card[role=alert]").getByRole("button", { name: "See the example" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your score: 57 out of 100");
});
