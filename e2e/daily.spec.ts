import { test, expect } from "@playwright/test";
import path from "node:path";

// a result page searches jobs by itself; no test here is about that
test.beforeEach(({ page }) => page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } })));

const fixture = (n: string) => path.join(__dirname, "fixtures", n);

// No model key on this machine: every test answers /api/score itself.
const COPY = {
  en: { daily: "The free analyses of today are used up. Come back tomorrow", rate: "You can try again in 42 minutes", example: /See the example|See an example/ },
  es: { daily: "Los análisis gratuitos de hoy se agotaron. Vuelve mañana", rate: "Puedes volver a intentarlo en 42 minutos", example: /Ver el ejemplo|Ver un ejemplo/ },
};

for (const lang of ["en", "es"] as const) {
  test(`503 daily_limit, ${lang}: the card says come back tomorrow and the stored example still opens`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/score", (r) => { calls++; return r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }); });
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(COPY[lang].daily);
    await alert.getByRole("button", { name: COPY[lang].example }).click();
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
    expect(calls).toBe(1); // the example made no request
  });

  test(`503 daily_limit on match, ${lang}: the card says come back tomorrow`, async ({ page }) => {
    await page.route("**/api/match", (r) => r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByLabel(lang === "en" ? "Job posting text" : "Texto de la oferta").fill("We need a junior analyst with SQL and Excel for our sales team.");
    await page.getByRole("button", { name: lang === "en" ? "Match" : "Comparar", exact: true }).click();
    await expect(page.locator(".state-card[role=alert]")).toContainText(COPY[lang].daily);
  });

  test(`503 daily_limit on the interview, ${lang}: the card says come back tomorrow`, async ({ page }) => {
    await page.route("**/api/interview", (r) => r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByRole("button", { name: lang === "en" ? "Start the interview" : "Empezar la entrevista" }).click();
    await expect(page.locator(".state-card[role=alert]")).toContainText(COPY[lang].daily);
  });

  test(`429, ${lang}: minutes left from Retry-After and a link to the stored example`, async ({ page }) => {
    await page.route("**/api/score", (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x", retryAfter: 2520 } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(COPY[lang].rate);
    await alert.getByRole("button", { name: COPY[lang].example }).click();
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
  });
}
