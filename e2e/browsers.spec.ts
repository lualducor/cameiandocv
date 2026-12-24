import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { SAMPLE_RESULT } from "./sample-result";
import { DICT, LANGS, type Lang } from "../app/lib/i18n";
import { INTERVIEW_SAMPLES } from "../app/lib/sample-interview";

// Older browsers, lost connections and small screens.
const fixture = (n: string) => path.join(__dirname, "fixtures", n);
const TEXT = { "cv-ficticio.pdf": "Construí tableros mensuales de ventas", "cv-ficticio.docx": "Camila Torres Vega, analista de datos junior" }; // a line of each
const WORKER = "**/pdf.worker*";
const alert = (page: Page) => page.locator(".state-card[role=alert]");
const speak = (page: Page, lang: Lang) => page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);

let sent: string[];
test.beforeEach(async ({ page }) => {
  sent = [];
  await page.route("**/api/score", (r, q) => { sent.push(q.postData() ?? ""); return r.fulfill({ json: SAMPLE_RESULT }); });
  await page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } }));
});

// What Safari 16.4, Chrome 111 and Firefox 111, the oldest browsers of the Next build, do not have.
const FORGET = `(() => {
  const g = globalThis, gone = [
    [Promise, "try"], [Map, "groupBy"], [Object, "groupBy"], [Array, "fromAsync"], [Math, "sumPrecise", "f16round"], [RegExp, "escape"], [Error, "isError"],
    [URL, "parse", "canParse"], [g.AbortSignal, "any"], [Uint8Array, "fromBase64", "fromHex"], [Uint8Array.prototype, "toBase64", "toHex", "setFromBase64", "setFromHex"],
    [Map.prototype, "getOrInsert", "getOrInsertComputed"], [WeakMap.prototype, "getOrInsert", "getOrInsertComputed"],
    [Set.prototype, "union", "intersection", "difference", "symmetricDifference", "isSubsetOf", "isSupersetOf", "isDisjointFrom"],
    [ArrayBuffer.prototype, "transfer", "transferToFixedLength"], [Response.prototype, "bytes"], [Blob.prototype, "bytes"], [ReadableStream.prototype, "values", Symbol.asyncIterator],
    [g, "Iterator", "Float16Array", "DisposableStack", "AsyncDisposableStack", "SuppressedError"],
  ];
  if (g.Iterator) gone.push([Iterator.prototype, "map", "filter", "take", "drop", "flatMap", "reduce", "toArray", "forEach", "some", "every", "find"]);
  for (const [o, ...names] of gone) for (const n of names) if (o) delete o[n];
  if (Promise.try || Map.prototype.getOrInsertComputed || g.Iterator) throw new Error("still a new browser");
})();`;

// Chrome 119, Safari 17.4 and Firefox 121 brought this one: the worker of pdf.js cannot start without it, so the page reads the file itself.
const FORGET_MORE = `${FORGET} delete Promise.withResolvers;`;

for (const [gone, forget, name, inWorker] of [["the newest functions", FORGET, "cv-ficticio.pdf", true], ["Promise.withResolvers too", FORGET_MORE, "cv-ficticio.pdf", false], ["Promise.withResolvers too", FORGET_MORE, "cv-ficticio.docx", false]] as const) {
  test(`a browser without ${gone}, in the page and in the worker, reads ${name}`, async ({ page }) => {
    const errors: string[] = [];
    let workers = 0, inPage = 0;
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); else if (m.text().includes("fake worker")) inPage++; }); // what pdf.js says when it reads in the page
    page.on("worker", () => workers++);
    await page.addInitScript(forget);
    await page.route(WORKER, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: `if (!globalThis.document) { ${forget} }` + (await res.text()) }); }); // the page forgets once, when it opens
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles(fixture(name));
    await expect(page.locator("[data-criterion]")).toHaveCount(7);
    expect(sent[0]).toContain(TEXT[name]);
    expect(errors.filter((e) => !e.includes("503"))).toEqual([]); // the 503 is this file's own answer for the job list
    expect([workers, inPage]).toEqual(inWorker ? [1, 0] : [0, name.endsWith(".pdf") ? 1 : 0]);
  });
}

for (const lang of LANGS) for (const [what, name, lost] of [["PDF reader", "cv-ficticio.pdf", "**/_next/static/chunks/*.js"], ["pdf.js worker", "cv-ficticio.pdf", WORKER], ["DOCX reader", "cv-ficticio.docx", "**/_next/static/chunks/*.js"]] as const) {
  for (const how of ["no connection", "404 after a deploy"]) {
    test(`${lang}: the ${what} does not arrive (${how}): the connection card, not the file; "Try again" works when it is back`, async ({ page }) => {
      const s = DICT[lang].states;
      await speak(page, lang);
      await page.goto("/", { waitUntil: "networkidle" });
      let refused = 0;
      await page.route(lost, (r) => { refused++; return how === "no connection" ? r.abort() : r.fulfill({ status: 404, body: "Not found" }); });
      await page.locator("#cv-file").setInputFiles(fixture(name));
      const retry = alert(page).getByRole("button", { name: s.retry, exact: true });
      for (let n = 0; n < 2; n++) {
        await expect(alert(page)).toContainText(s.reader.title);
        await expect(alert(page)).toContainText(lang === "en" ? "or reload the page" : "o recarga la página");
        if (n === 0) { const before = refused; await retry.click(); await expect.poll(() => refused).toBeGreaterThan(before); }
      }
      expect(sent).toEqual([]);
      await page.unroute(lost);
      await retry.click();
      await expect(page.locator("[data-criterion]")).toHaveCount(7);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain(TEXT[name]);
    });
  }
}

test("a worker that arrives and cannot start does not blame the file", async ({ page }) => {
  await page.route(WORKER, (r) => r.fulfill({ contentType: "text/javascript", body: "syntax of a newer browser" }));
  await page.goto("/");
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.pdf"));
  await expect(alert(page)).toContainText(DICT.en.states.reader.body);
});

test("a PDF read has an end: a download that hangs, and a worker that never answers", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  let asked = 0;
  await page.route(WORKER, () => { asked++; });
  await page.locator("#cv-file").setInputFiles(fixture("cv-ficticio.pdf"));
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(61_000);
  await expect(alert(page)).toContainText(DICT.en.states.reader.body);

  await page.unroute(WORKER);
  await page.route(WORKER, (r) => r.fulfill({ contentType: "text/javascript", body: `postMessage({ sourceName: "worker", targetName: "main", action: "ready", data: new Uint8Array(1) }); onmessage = (e) => { if (e.data.action === "GetDocRequest") console.log("silent"); };` }));
  const silent = page.waitForEvent("console", (m) => m.text() === "silent");
  await alert(page).getByRole("button", { name: "Try again" }).click();
  await silent;
  await page.clock.fastForward(61_000);
  await expect(alert(page)).toContainText(DICT.en.states.unreadable.title);
  await expect.poll(() => page.workers().length).toBe(0); // and the worker is stopped
});

for (const [name, mimeType] of [["cv-ficticio.pdf", "application/octet-stream"], ["cv-ficticio.docx", "application/zip"]]) {
  test(`${name} sent as ${mimeType} is read; another file with that name is refused as unreadable`, async ({ page }) => {
    await page.goto("/");
    await page.locator("#cv-file").setInputFiles({ name, mimeType, buffer: Buffer.from("plain text ".repeat(60)) });
    await expect(alert(page)).toContainText(DICT.en.states.unreadable.title);
    await page.locator("#cv-file").setInputFiles({ name, mimeType, buffer: readFileSync(fixture(name)) });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
    expect(sent).toHaveLength(1);
  });
}

async function startInterview(page: Page, lang: Lang, feedback: "ok" | "lost" = "ok") {
  const sample = INTERVIEW_SAMPLES[lang];
  let n = 0;
  await page.route("**/api/interview", (r) => (++n === 1
    ? r.fulfill({ json: { kind: "questions", lang, interview: { id: "1".repeat(32), exp: Date.now() + 3_600_000, sig: "0".repeat(64), questions: sample.qa.map((x, k) => ({ n: k + 1, type: x.type, question: x.question })) } } })
    : n === 2 && feedback === "lost" ? r.abort() : r.fulfill({ json: { kind: "feedback", lang, items: sample.items } })));
  await speak(page, lang);
  await page.goto("/");
  await page.getByRole("button", { name: DICT[lang].hero.example, exact: true }).click();
  await page.getByRole("button", { name: DICT[lang].interview.start, exact: true }).click();
}
async function answer(page: Page, lang: Lang, k: number) {
  const i = DICT[lang].interview;
  await page.locator("#int-answer").fill(INTERVIEW_SAMPLES[lang].qa[k].answer);
  await page.getByRole("button", { name: k === 4 ? i.sendLast : i.send, exact: true }).click();
}

test("leaving the page warns only while sent answers have no feedback", async ({ page }) => {
  // the browser asks when the event is cancelled
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  await startInterview(page, "en", "lost");
  await page.locator("#int-answer").fill("a draft");
  expect(await warns()).toBe(false);
  await answer(page, "en", 0);
  await expect(page.locator("#int-current")).toContainText("Question 2 of 5");
  expect(await warns()).toBe(true);
  const asked = page.waitForEvent("dialog");
  const closing = page.close({ runBeforeUnload: true }); // the browser's own question, answered "stay"
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await closing;
  for (let k = 1; k < 5; k++) await answer(page, "en", k);
  await expect(alert(page)).toBeVisible();
  expect(await warns()).toBe(true);
  await alert(page).getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#int-fb")).toBeVisible();
  expect(await warns()).toBe(false);
});

test("a new interview, or a return to the start, ends the warning", async ({ page }) => {
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  await startInterview(page, "en");
  await answer(page, "en", 0);
  await expect.poll(warns).toBe(true);
  await page.locator(".wordmark").click();
  await expect(page.locator("#int-title")).toHaveCount(0);
  expect(await warns()).toBe(false);
});

for (const lang of LANGS) {
  test(`390x400, ${lang}: the current question is on screen after each answer, and the box has the focus`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 400 });
    await startInterview(page, lang);
    for (let k = 0; k < 5; k++) {
      await expect(page.locator("#int-current")).toContainText(INTERVIEW_SAMPLES[lang].qa[k].question);
      await expect(page.locator("#int-current")).toBeInViewport({ ratio: 0.99 });
      await expect(page.locator("#int-answer")).toBeFocused();
      await expect(page.locator("#int-answer")).toBeInViewport({ ratio: 0.5 });
      await answer(page, lang, k);
    }
  });
}

test("the transcript is a list inside its log", async ({ page }) => {
  await startInterview(page, "en");
  await answer(page, "en", 0);
  await answer(page, "en", 1);
  const log = page.getByRole("log", { name: DICT.en.interview.list });
  await expect(log.getByRole("list").getByRole("listitem")).toHaveCount(2);
});
