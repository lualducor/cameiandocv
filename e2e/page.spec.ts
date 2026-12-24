import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT, SAMPLE_RESULT_EN_CV } from "./sample-result";
import { SAMPLE_RESULT_EN as STORED } from "../app/lib/sample-result";

// a result page searches jobs by itself; no test here is about that
test.beforeEach(({ page }) => page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } })));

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
  await expect(page).toHaveTitle("cameiando");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Four questions before you apply for a job");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cuatro preguntas antes de postularte a un empleo");
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CO");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cuatro preguntas antes de postularte a un empleo");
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

test("sample: one click shows the stored 49, seven criteria, the honesty line and makes no request to /api/score", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toHaveText("Your score: 49 out of 100");
  await expect(h).toBeFocused();
  await expect(page.getByRole("status")).toHaveText(/Your score: 49 out of 100/);
  await expect(page.getByText("stored result for the sample CV")).toBeVisible();
  await expect(page.locator(".lang-note")).toHaveCount(0); // the example is in the interface language: no note
  await expect(page.locator("[data-criterion]")).toHaveCount(7);
  expect(calls).toHaveLength(0);
});

test("result: correction marks, hidden identical fix, quoted sentences, checkbox count", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  const spelling = page.locator('[data-criterion="spelling"]');
  await expect(spelling.locator("del")).toHaveText(["managment", "Analysys"]);
  await expect(spelling.locator("ins")).toHaveText(["management", "Analysis"]);
  await expect(spelling.locator('input[type="checkbox"]')).toHaveCount(3); // the fix whose before and after are equal is not shown
  await expect(page.locator('[data-criterion="achievements"]')).toContainText("Helped with the managment of monthly sales reports for the commercial team.");
  await expect(page.locator('[data-criterion="achievements"] .fix-note').first()).toHaveText("Add the result, with a number or a scope, to this line");
  await expect(page.getByText("0 of 16 done")).toBeVisible();
  await spelling.locator('input[type="checkbox"]').first().check();
  await expect(page.getByText("1 of 16 done")).toBeVisible();
  const total = STORED.criteria.reduce((n, c) => n + c.points, 0);
  expect(total).toBe(49);
});

test("after a 429 on an upload, the sample button still shows the stored result", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "Solo puedes hacer tres análisis por hora. Vuelve en una hora." } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".state-card[role=alert]")).toContainText("You can try again in 42 minutes");
  await page.getByRole("button", { name: "See the example" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your score: 49 out of 100");
});

const COPY = {
  rate: "You can try again in about an hour",
  unavailable: "The analysis service did not respond",
  network: "Check your internet",
};
const cases: [string, Handler, string][] = [
  ["429 without retry-after", (r) => r.fulfill({ status: 429, json: { error: "Solo puedes hacer tres análisis por hora. Vuelve en una hora." } }), COPY.rate],
  ["503", (r) => r.fulfill({ status: 503, json: { error: "Servicio no configurado." } }), COPY.unavailable],
  ["502", (r) => r.fulfill({ status: 502, json: { error: "Falla del modelo." } }), COPY.unavailable],
  ["aborted request", (r) => r.abort(), COPY.network],
];
for (const [name, handler, copy] of cases) {
  test(`${name}: shows its copy and offers the example`, async ({ page }) => {
    const first = await mock(page, handler);
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(copy);
    await expect(alert).not.toContainText("{");
    await expect(alert.getByRole("button", { name: /example/ })).toBeVisible();
    if (!name.startsWith("429")) {
      await page.unroute("**/api/score");
      const again = await mock(page);
      await alert.getByRole("button", { name: RETRY }).click(); // the same file, not chosen again
      await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
      expect(again).toHaveLength(1);
      expect(again[0].body).toBe(first[0].body);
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
  await expect(page.locator(".state-card[role=alert]")).toContainText("a scanned PDF or a damaged file");
  expect(calls).toHaveLength(0);
});

test("a failed upload keeps offering the stored example", async ({ page }) => {
  await mock(page, (r) => r.fulfill({ status: 503, json: { error: "x" } }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await page.locator(".state-card[role=alert]").getByRole("button", { name: "See the example" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your score: 49 out of 100");
});

const ES_UI = (page: Page) => page.addInitScript(() => localStorage.setItem("cameiandocv-lang", "es"));

test("English CV upload: the corrections are tagged and written in English, no language note in the English interface", async ({ page }) => {
  const calls = await mock(page, (r) => r.fulfill({ json: SAMPLE_RESULT_EN_CV }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-fictional-en.docx"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your score: 71 out of 100");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toContain("Moved the checkout service from a monolith to microservices on Kubernetes");
  expect(calls[0].body).toMatch(/^Work Experience$/m);
  await expect(page.locator(".lang-note")).toHaveCount(0);
  await expect(page.locator('[data-criterion="spelling"] ul.fixlist')).toHaveAttribute("lang", "en");
  await expect(page.locator('[data-criterion="keywords"] .card-sum')).toHaveAttribute("lang", "en");
  await expect(page.locator('[data-criterion="keywords"]')).toContainText("Add the central terms of your role");
});

test("English CV in the Spanish interface: Spanish headings, English corrections, and the note says so", async ({ page }) => {
  await ES_UI(page);
  await mock(page, (r) => r.fulfill({ json: SAMPLE_RESULT_EN_CV }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-fictional-en.docx"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu puntaje: 71 de 100");
  await expect(page.locator(".lang-note")).toHaveText("Las correcciones están escritas en el idioma de la hoja de vida (inglés)");
  await expect(page.getByRole("heading", { name: "Tus correcciones, en orden" })).toBeVisible();
  await expect(page.locator('[data-criterion="keywords"] .card-sum')).toHaveAttribute("lang", "en");
  await expect(page.locator('[data-criterion="keywords"]')).toContainText("Add the central terms of your role");
});

test("Spanish CV in the English interface: the note names Spanish", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".lang-note")).toHaveText("Corrections are written in the language of the CV (Spanish)");
  await expect(page.locator('[data-criterion="keywords"] .card-sum')).toHaveAttribute("lang", "es");
});

for (const [ui, title, button] of [["en", "We score CVs written in Spanish or English", "See the example"], ["es", "Calificamos hojas de vida escritas en español o en inglés", "Ver el ejemplo"]] as const) {
  test(`unsupported language (${ui}): the route's 422 shows the language card in the interface language, with the example button`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), ui);
    await mock(page, (r) => r.fulfill({ status: 422, json: { error: "Solo calificamos hojas de vida escritas en español o en inglés. / We score CVs written in Spanish or English.", code: "unsupported_language" } }));
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(alert).not.toContainText("{");
    await expect(alert.getByRole("button", { name: button })).toBeVisible();
    await expect(alert.getByText(ui === "en" ? "Choose another file" : "Elegir otro archivo")).toBeVisible();
  });
}

test("the example follows the interface language, with no request, and switches when the selector does", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  await expect(page.locator('[data-criterion="achievements"]')).toContainText("Helped with the managment of monthly sales reports");
  await expect(page.locator('[data-criterion="achievements"] .card-sum')).toHaveAttribute("lang", "en");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu puntaje: 49 de 100");
  await expect(page.locator('[data-criterion="achievements"]')).toContainText("Apoyé en la gestion de reportes mensuales");
  await expect(page.locator('[data-criterion="achievements"] .card-sum')).toHaveAttribute("lang", "es");
  await expect(page.locator(".lang-note")).toHaveCount(0);
  expect(calls).toHaveLength(0);
});

test("the hero sheet follows the interface language too", async ({ page }) => {
  await mock(page);
  await page.goto("/");
  const sheet = page.getByRole("group", { name: "A sample CV with its corrections marked" });
  await expect(sheet).toContainText("Emily Carter Reyes");
  await expect(sheet.locator("del")).toHaveText(["Analysys", "managment"]);
  await expect(sheet.locator("mark")).toHaveText("results-driven");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  const hoja = page.getByRole("group", { name: "Una hoja de vida de ejemplo con sus correcciones marcadas" });
  await expect(hoja).toContainText("Valentina Ríos Ochoa");
  await expect(hoja.locator("del")).toHaveText(["analisis", "gestion"]);
  await expect(hoja.locator("mark")).toHaveText("orientada a resultados");
});

test("a slow score shows the quiet line after 15 s, in both languages, and not before", async ({ page }) => {
  await page.clock.install();
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await mock(page, async (r) => { await held; await r.fulfill({ json: SAMPLE_RESULT }); });
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".load-steps li.on")).toContainText("Removing the emails and phones we recognise"); // the scoring step: the 15 s start here
  await expect(page.getByText("This can take up to a minute.")).toHaveCount(0);
  await page.clock.fastForward(16_000);
  await expect(page.getByText("This can take up to a minute.")).toBeVisible();
  release();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
});

test("a slow score, Spanish: the same line in Spanish", async ({ page }) => {
  await page.clock.install();
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await mock(page, async (r) => { await held; await r.fulfill({ json: SAMPLE_RESULT }); });
  await page.goto("/");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect(page.locator(".load-steps li.on")).toContainText("Quitando los correos y teléfonos que reconocemos");
  await page.clock.fastForward(16_000);
  await expect(page.getByText("Esto puede tardar hasta un minuto.")).toBeVisible();
  release();
});

test("a late answer of an abandoned upload changes nothing: not the start page, not the next CV's result", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let answered = 0;
  const calls = await mock(page, async (r) => {
    if (calls.length === 3) return r.fulfill({ json: SAMPLE_RESULT_EN_CV });
    await held;
    await r.fulfill({ json: SAMPLE_RESULT });
    answered++;
  });
  await page.goto("/");
  const start = page.getByRole("button", { name: SAMPLE_BTN });
  for (let n = 1; n <= 2; n++) {
    await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
    await expect.poll(() => calls.length).toBe(n);
    await page.locator(".wordmark").click();
    await expect(start).toBeVisible();
  }
  await page.locator("#cv-file").setInputFiles(fixture("cv-fictional-en.docx"));
  const h = page.getByRole("heading", { level: 1 });
  await expect(h).toHaveText("Your score: 71 out of 100");
  release();
  await expect.poll(() => answered).toBe(2);
  await page.waitForTimeout(300); // time for the page to show a late answer, if it did
  await expect(h).toHaveText("Your score: 71 out of 100");
});

test("a late answer does not bring the visitor back from the start page", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let answered = false;
  const calls = await mock(page, async (r) => { await held; await r.fulfill({ status: 503, json: { error: "x" } }); answered = true; });
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.docx"));
  await expect.poll(() => calls.length).toBe(1);
  await page.locator(".wordmark").click();
  release();
  await expect.poll(() => answered).toBe(true);
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: SAMPLE_BTN })).toBeVisible();
});

test("the page refuses to be framed, sends no full referrer to other sites, and its fonts load under the policy", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const res = await page.goto("/");
  expect(res!.headers()["content-security-policy"]).toBe("frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  expect(res!.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.status === "loaded"); })).toBe(true);
  expect(errors).toEqual([]);
});

test("text boxes have a border of at least 3:1 against the page and their own fill", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: SAMPLE_BTN }).click();
  for (const id of ["#job-role", "#posting", "#int-posting"]) {
    const ratios = await page.locator(id).evaluate((el) => {
      const lum = (css: string) => {
        const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number), under = [247, 244, 238]; // --page, below a transparent border
        const [x, y, z] = [r, g, b].map((v, i) => (v * a + under[i] * (1 - a)) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * x + 0.7152 * y + 0.0722 * z;
      };
      const s = getComputedStyle(el), border = lum(s.borderTopColor);
      return [getComputedStyle(document.body).backgroundColor, s.backgroundColor].map(lum).map((l) => (Math.max(l, border) + 0.05) / (Math.min(l, border) + 0.05));
    });
    for (const r of ratios) expect(r, id).toBeGreaterThanOrEqual(3);
  }
});
