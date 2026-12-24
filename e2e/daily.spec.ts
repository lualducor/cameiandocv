import { test, expect } from "@playwright/test";
import path from "node:path";

// a result page searches jobs by itself; no test here is about that
test.beforeEach(({ page }) => page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } })));

const fixture = (n: string) => path.join(__dirname, "fixtures", n);

// Sunday 20:00 in Bogotá, an hour after the day of the budget (UTC) began: the next one begins on Monday at 19:00
test.use({ timezoneId: "America/Bogota" });
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date("2027-01-04T01:00:00Z")));

// No model key on this machine: every test answers /api/score itself.
const COPY = {
  en: { daily: /Come back after 7:00\sPM on Monday \(your time\)/, rate: "You can try again in 42 minutes", example: /See the example|See an example/, scores: "limit of scores for this hour", matches: "limit of matches for this hour", interviews: "limit of interviews for this hour" },
  es: { daily: /Vuelve a partir del lunes a las 7:00\sp\.\sm\. \(tu hora\)/, rate: "Puedes volver a intentarlo en 42 minutos", example: /Ver el ejemplo|Ver un ejemplo/, scores: "límite de puntajes de esta hora", matches: "límite de comparaciones de esta hora", interviews: "límite de entrevistas de esta hora" },
};

for (const lang of ["en", "es"] as const) {
  test(`503 daily_limit, ${lang}: the card says when to come back, in the visitor's time zone and the stored example still opens`, async ({ page }) => {
    let calls = 0;
    await page.route("**/api/score", (r) => { calls++; return r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }); });
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(COPY[lang].daily);
    await expect(alert).not.toContainText(/tomorrow|today|mañana|hoy/);
    await alert.getByRole("button", { name: COPY[lang].example }).click();
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
    expect(calls).toBe(1); // the example made no request
  });

  test(`503 daily_limit on match, ${lang}: the card says when to come back, in the visitor's time zone`, async ({ page }) => {
    await page.route("**/api/match", (r) => r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByLabel(lang === "en" ? "Job posting text" : "Texto de la oferta").fill("We need a junior analyst with SQL and Excel for our sales team.");
    await page.getByRole("button", { name: lang === "en" ? "Match" : "Comparar", exact: true }).click();
    await expect(page.locator(".state-card[role=alert]")).toContainText(COPY[lang].daily);
  });

  test(`503 daily_limit on the interview, ${lang}: the card says when to come back, in the visitor's time zone`, async ({ page }) => {
    await page.route("**/api/interview", (r) => r.fulfill({ status: 503, json: { error: "x", code: "daily_limit" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByRole("button", { name: lang === "en" ? "Start the interview" : "Empezar la entrevista" }).click();
    await expect(page.locator(".state-card[role=alert]")).toContainText(COPY[lang].daily);
  });

  test(`503 busy on the interview, ${lang}: the card says to try again later, not tomorrow`, async ({ page }) => {
    await page.route("**/api/interview", (r) => r.fulfill({ status: 503, json: { error: "x", code: "busy" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByRole("button", { name: lang === "en" ? "Start the interview" : "Empezar la entrevista" }).click();
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(lang === "en" ? "Too many interviews are open right now" : "Hay demasiadas entrevistas abiertas en este momento");
    await expect(alert).toContainText(lang === "en" ? "Try again later" : "Intenta más tarde");
    await expect(alert).not.toContainText(/tomorrow|mañana/);
  });

  test(`429, ${lang}: minutes left from Retry-After and a link to the stored example`, async ({ page }) => {
    await page.route("**/api/score", (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x", retryAfter: 2520 } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(COPY[lang].rate);
    await expect(alert.getByRole("heading")).toContainText(COPY[lang].scores);
    await alert.getByRole("button", { name: COPY[lang].example }).click();
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
  });

  test(`503 crowded on score, match and interview, ${lang}: each says to try again in a minute`, async ({ page }) => {
    await page.route(/\/api\/(score|match|interview)$/, (r) => r.fulfill({ status: 503, json: { error: "x", code: "crowded" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    const text = lang === "en" ? /Many people are using it right now.*Try again in a minute/ : /Muchas personas lo están usando en este momento.*Intenta de nuevo en un minuto/;
    await expect(alert).toContainText(text);
    await alert.getByRole("button", { name: COPY[lang].example }).click();
    await page.getByRole("button", { name: lang === "en" ? "Start the interview" : "Empezar la entrevista" }).click();
    await expect(alert).toContainText(text);
    await page.getByLabel(lang === "en" ? "Job posting text" : "Texto de la oferta").fill("We need a junior analyst with SQL and Excel for our sales team.");
    await page.getByRole("button", { name: lang === "en" ? "Match" : "Comparar", exact: true }).click();
    await expect(alert).toHaveCount(2);
    await expect(alert.first()).toContainText(text);
  });

  test(`429 on match and on the interview, ${lang}: each card names its own limit`, async ({ page }) => {
    await page.route(/\/api\/(match|interview)$/, (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x", retryAfter: 2520 } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    const alert = page.locator(".state-card[role=alert]");
    await page.getByRole("button", { name: lang === "en" ? "Start the interview" : "Empezar la entrevista" }).click();
    await expect(alert.getByRole("heading")).toContainText(COPY[lang].interviews);
    await page.getByLabel(lang === "en" ? "Job posting text" : "Texto de la oferta").fill("We need a junior analyst with SQL and Excel for our sales team.");
    await page.getByRole("button", { name: lang === "en" ? "Match" : "Comparar", exact: true }).click();
    await expect(alert).toHaveCount(2);
    await expect(alert.first().getByRole("heading")).toContainText(COPY[lang].matches);
    await expect(alert.first()).toContainText(COPY[lang].rate);
  });
}
