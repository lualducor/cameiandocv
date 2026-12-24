import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT, SAMPLE_RESULT_EN_CV } from "./sample-result";
import { DICT, LANGS, type Lang } from "../app/lib/i18n";
import { INTERVIEW_SAMPLES } from "../app/lib/sample-interview";
import { SAMPLE_MATCH_EN } from "../app/lib/sample-match";

// What a first visitor sees and keeps: the way to the next steps, the place on the page, and the work already done.
const cv = path.join(__dirname, "fixtures", "cv-ficticio.docx");
const SIZES = [[1280, 800], [390, 844], [360, 740]] as const;
const job = { id: "1".padStart(16, "0"), title: "Invented role", employer: "Example Co", location: "Bogotá", url: "https://jobs.example/1", last_seen_at: "2026-01-02T15:00:00.000Z", text: "Invented posting. ".repeat(12) };
const LIST = { date: "2026-01-02", role: "Data analyst", graded: false, remoteOnly: false, jobs: [job] };

test.beforeEach(async ({ page }) => {
  await page.route("**/api/score", (r) => r.fulfill({ json: SAMPLE_RESULT }));
  await page.route("**/api/jobs", (r) => r.fulfill({ json: LIST }));
});
const speak = (page: Page, lang: Lang) => page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
const alert = (page: Page) => page.locator(".state-card[role=alert]");
const jobsPanel = (page: Page) => page.locator(".match").filter({ has: page.locator("#jobs-title") });
const inView = (l: Locator) => expect(l).toBeInViewport({ ratio: 1 });

async function answerAll(page: Page, lang: Lang) {
  const i = DICT[lang].interview;
  for (let k = 0; k < 5; k++) {
    await page.locator("#int-answer").fill(INTERVIEW_SAMPLES[lang].qa[k].answer);
    await page.getByRole("button", { name: k === 4 ? i.sendLast : i.send, exact: true }).click();
  }
}

for (const lang of LANGS) {
  test(`${lang}: the home page names the jobs, the match and the interview`, async ({ page }) => {
    await speak(page, lang);
    await page.goto("/");
    await expect(page.locator(".hero-lead")).toContainText(lang === "en" ? "see jobs in Colombia that fit it, match it to a posting and practice the interview" : "mira ofertas en Colombia que encajan con ella, compárala con una oferta y practica la entrevista");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /finds jobs in Colombia/);
    await expect(page.getByRole("link", { name: DICT[lang].measure.link })).toHaveAttribute("href", /\/blob\/main\/rubric\/cv-score\.yaml$/);
  });

  for (const from of ["example", "upload"]) {
    test(`${lang}, ${from}: three links under the verdict move the focus to the jobs, the match and the interview`, async ({ page }) => {
      await speak(page, lang);
      await page.goto("/");
      const t = DICT[lang];
      if (from === "example") await page.getByRole("button", { name: t.hero.example, exact: true }).click();
      else await page.locator("#cv-file").setInputFiles(cv);
      await expect(page.getByRole("heading", { level: 1 })).toBeFocused(); // the result takes the focus once; a key pressed in that instant would lose it
      const links = page.getByRole("navigation", { name: t.result.next });
      for (const [name, id] of [[t.result.nextJobs, "#jobs-title"], [t.match.title, "#match-title"], [t.interview.title, "#int-title"]]) {
        await links.getByRole("link", { name, exact: true }).press("Enter");
        await expect(page.locator(id)).toBeFocused();
        await inView(page.locator(id));
      }
    });
  }

  for (const [width, height] of SIZES) {
    test(`${lang}, ${width}x${height}: the interview's status and error card are on screen, with the focus`, async ({ page }) => {
      const t = DICT[lang];
      let drop: () => void = () => {};
      const held = new Promise<void>((r) => (drop = r));
      let n = 0;
      await page.route("**/api/interview", async (r) => {
        if (++n === 1) return r.fulfill({ json: { kind: "questions", lang, interview: { id: "1".repeat(32), exp: Date.now() + 3_600_000, sig: "0".repeat(64), questions: INTERVIEW_SAMPLES[lang].qa.map((x, k) => ({ n: k + 1, type: x.type, question: x.question })) } } });
        await held;
        await r.abort();
      });
      await page.setViewportSize({ width, height });
      await speak(page, lang);
      await page.goto("/");
      await page.getByRole("button", { name: t.hero.example, exact: true }).click();
      await page.getByRole("button", { name: t.interview.start, exact: true }).click();
      await answerAll(page, lang);
      const status = page.getByText(t.interview.reading);
      await inView(status);
      await expect(status).toBeFocused();
      drop();
      await expect(alert(page).getByRole("heading")).toBeFocused();
      await inView(alert(page));
      await expect(page.locator(".chat-turn")).toHaveCount(5);
    });
  }

  test(`${lang}: "Try again" on the match sends the same posting again`, async ({ page }) => {
    const t = DICT[lang], sent: (string | null)[] = [];
    await page.route("**/api/match", (r, q) => { sent.push(q.postData()); return sent.length === 1 ? r.abort() : r.fulfill({ json: SAMPLE_MATCH_EN }); });
    await speak(page, lang);
    await page.goto("/");
    await page.getByRole("button", { name: t.hero.example, exact: true }).click();
    await page.locator("#posting").fill("We need a junior analyst with SQL and Excel.");
    await page.getByRole("button", { name: t.match.button, exact: true }).click();
    await expect(alert(page).getByRole("heading")).toBeFocused();
    await inView(alert(page));
    await alert(page).getByRole("button", { name: t.states.retry }).click();
    await expect(page.locator("#match-h")).toBeFocused();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  test(`${lang}: a typed role that no title holds is told so; a known one is not`, async ({ page }) => {
    const j = DICT[lang].jobs;
    await speak(page, lang);
    await page.route("**/api/jobs", (r, q) => r.fulfill({ json: { ...LIST, noTitle: q.postDataJSON().role === "zzqx" } }));
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(cv);
    const status = jobsPanel(page).locator("[aria-live]");
    await expect(status).toHaveText(j.found(1));
    await page.locator("#job-role").fill("zzqx");
    await page.getByRole("button", { name: j.search, exact: true }).click();
    await expect(status).toHaveText(lang === "en" ? "1 job found. No job title in this list shares a word with that role. These jobs may still fit your CV."
      : "1 oferta encontrada. Ningún título de esta lista comparte una palabra con ese cargo. Aun así, estas ofertas pueden encajar con tu hoja de vida.");
  });
}

for (const [locale, saved, want] of [["es-CO", null, "es-CO"], ["es", null, "es-CO"], ["es-MX", "en", "en"], ["en-US", null, "en"], ["fr-FR", null, "en"], ["en-US", "es", "es-CO"]] as const) {
  test.describe(`browser in ${locale}, saved choice ${saved}`, () => {
    test.use({ locale });
    test(`the page is in ${want}, with no hydration error`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      if (saved) await speak(page, saved);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(DICT[want === "en" ? "en" : "es"].hero.title);
      await expect(page.locator("html")).toHaveAttribute("lang", want);
      expect(errors).toEqual([]);
    });
  });
}

test("a browser in Spanish can still choose English, and the choice is kept", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "es-CO" })).newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.context().close();
});

test("keyboard: the focus stays on the job buttons, and every job state is announced", async ({ page }) => {
  const j = DICT.en.jobs;
  let n = 0;
  await page.route("**/api/jobs", (r) => (++n === 1 ? r.fulfill({ status: 503, json: { error: "x" } }) : n === 2 ? r.fulfill({ json: LIST }) : r.fulfill({ status: 429, headers: { "retry-after": "600" }, json: { error: "x" } })));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  const status = jobsPanel(page).locator("[aria-live]"), example = page.getByRole("button", { name: j.example });
  await example.press("Enter");
  await expect(status).toHaveText(j.stored);
  await expect(example).toBeFocused();
  await page.getByRole("button", { name: j.find }).press("Enter");
  await expect(status).toHaveText(j.unavailable);
  await expect(page.getByRole("button", { name: j.find })).toBeFocused();
  await page.getByRole("button", { name: j.retry }).press("Enter");
  await expect(status).toHaveText(j.found(1));
  const search = page.getByRole("button", { name: j.search, exact: true });
  await expect(search).toBeFocused();
  await search.press("Enter");
  await expect(status).toHaveText(j.rate(10));
  await expect(search).toBeFocused();
});

test("a search or a match that is running is not sent twice", async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const sent: string[] = [];
  await page.route(/\/api\/(jobs|match)$/, async (r, q) => { sent.push(new URL(q.url()).pathname); await held; await r.fulfill({ status: 503, json: { error: "x" } }); });
  await page.goto("/");
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  await page.locator("#posting").fill("We need a junior analyst with SQL and Excel.");
  for (const name of [DICT.en.jobs.find, DICT.en.match.button]) {
    const b = page.getByRole("button", { name, exact: true });
    await b.press("Enter");
    await expect(b).toHaveAttribute("aria-disabled", "true");
    await b.press("Enter");
  }
  expect(sent).toEqual(["/api/jobs", "/api/match"]);
  release();
});

test("keyboard: a new interview starts again at its title, and a failed start can be tried again", async ({ page }) => {
  const i = DICT.en.interview;
  let n = 0;
  await page.route("**/api/interview", (r) => { n++; return r.abort(); });
  await page.goto("/");
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  await page.getByRole("button", { name: i.start }).press("Enter");
  await expect(alert(page).getByRole("heading")).toBeFocused();
  await alert(page).getByRole("button", { name: "Try again" }).press("Enter");
  await expect.poll(() => n).toBe(2);
  await expect(alert(page).getByRole("heading")).toBeFocused();
  await alert(page).getByRole("button", { name: "See the example" }).press("Enter");
  await page.getByRole("button", { name: i.restart }).press("Enter");
  await expect(page.locator("#int-title")).toBeFocused();
});

test("a match that fails while the visitor writes elsewhere shows its card and leaves the focus and the place alone; the page survives the next try", async ({ page }) => {
  const errors: string[] = [], drops: (() => void)[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/match", async (r) => { await new Promise<void>((go) => drops.push(go)); await r.abort(); });
  await page.goto("/");
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  await page.locator("#posting").fill("We need a junior analyst with SQL and Excel.");
  await page.getByRole("button", { name: DICT.en.match.button, exact: true }).click();
  const box = page.locator("#int-posting");
  let text = "";
  for (const [n, next] of ["Try again", DICT.en.match.button].entries()) {
    await expect.poll(() => drops.length).toBe(n + 1);
    await box.pressSequentially("typing");
    drops[n]();
    await expect(alert(page)).toBeVisible();
    await expect(box).toBeInViewport({ ratio: 0.99 }); // the card opens above it; WebKit rounds away part of a pixel
    await page.keyboard.type(" more ");
    text += "typing more ";
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(text);
    await page.getByRole("button", { name: next, exact: true }).click(); // the card goes away
    await expect(alert(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
    await expect(box).toHaveValue(text);
    await expect(page.locator("#posting")).toHaveValue("We need a junior analyst with SQL and Excel.");
  }
  await expect.poll(() => drops.length).toBe(3);
  drops[2]();
  await expect(alert(page)).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [route, field, button] of [["match", "#posting", DICT.en.match.button], ["interview", "#int-posting", DICT.en.interview.start]]) {
  test(`${route}: a text that the server refused has no "Try again"; it can be edited and sent`, async ({ page }) => {
    let n = 0;
    await page.route(`**/api/${route}`, (r) => (++n === 1 ? r.fulfill({ status: 400, headers: { "content-language": "en" }, json: { error: "The text is too short.", code: "short" } }) : r.abort()));
    await page.goto("/");
    await page.getByRole("button", { name: "See an example", exact: true }).click();
    await page.locator(field).fill("Too short");
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(alert(page)).toContainText("The text is too short.");
    await expect(alert(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
    await page.locator(field).fill("A longer posting");
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(alert(page).getByRole("button", { name: "Try again" })).toBeVisible(); // a lost connection can be tried again
    expect(n).toBe(2);
  });
}

test("the criteria are named in the interface language, whatever the language of the CV", async ({ page }) => {
  await page.route("**/api/score", (r) => r.fulfill({ json: SAMPLE_RESULT_EN_CV }));
  await speak(page, "es");
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(cv);
  for (const { id, name } of DICT.es.measure.rows) {
    await expect(page.locator(`.levels a[href="#c-${id}"]`)).toContainText(name);
    await expect(page.locator(`[data-criterion="${id}"]`)).toContainText(name);
  }
});

test("print: the result alone, without the empty forms; a finished match is printed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".result")).toBeVisible();
  for (const id of ["#jobs-title", "#match-title", "#int-title", "#posting", ".summary nav"]) await expect(page.locator(id)).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: DICT.en.match.example }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#match-h")).toBeVisible();
  await expect(page.locator("#posting")).toBeHidden();
});
