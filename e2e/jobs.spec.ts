import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT } from "./sample-result";

const cv = path.join(__dirname, "fixtures", "cv-ficticio.docx");
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const job = (i: number) => ({ id: `${i}`.padStart(16, "0"), title: `Invented role ${i}`, employer: "Example Co", location: "Bogotá", url: `https://jobs.example/${i}`, last_seen_at: `${today}T15:00:00.000Z`, text: `Invented posting number ${i}. `.repeat(12) });
const LIST = { date: today, role: "Data analyst", graded: true, remoteOnly: false, jobs: [1, 2, 3, 4, 5].map(job) };

async function open(page: Page, jobs: (n: number) => { status?: number; json: object; headers?: Record<string, string> }) {
  const sent: { cv: string; role?: string }[] = [];
  await page.route("**/api/score", (r) => r.fulfill({ json: SAMPLE_RESULT }));
  await page.route("**/api/jobs", (r, q) => { sent.push(q.postDataJSON()); return r.fulfill(jobs(sent.length)); });
  await page.goto("/");
  return sent;
}

test("upload: five cards with links and the date, one request; a card fills the match and interview boxes", async ({ page }) => {
  const sent = await open(page, () => ({ json: LIST }));
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.locator(".jobs > li")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Jobs open today that fit this CV" })).toBeVisible();
  await expect(page.getByText("An AI model read your CV, without the email addresses and phone numbers we recognise, and graded these jobs.")).toBeVisible();
  await expect(page.getByLabel("Which role are you looking for?")).toHaveValue("Data analyst");
  await expect(page.getByRole("link", { name: "See the job Invented role 1 (opens in a new tab)" })).toHaveAttribute("href", "https://jobs.example/1");
  expect(sent).toHaveLength(1);
  await page.getByRole("button", { name: "Match my CV with Invented role 2" }).click();
  await expect(page.locator("#posting")).toHaveValue(/^Invented role 2\nExample Co\nBogotá\n\nInvented posting number 2/);
  await expect(page.locator("#match-title")).toBeFocused();
  await page.getByRole("button", { name: "Practice the interview for Invented role 3" }).click();
  await expect(page.locator("#int-posting")).toHaveValue(/^Invented role 3\n/);
  await expect(page.locator("#posting")).toHaveValue(/^Invented role 2\n/);
});

test("a card picked during an interview does not change what call 2 sends", async ({ page }) => {
  const bodies: { posting?: string; answers?: string[] }[] = [];
  await page.route("**/api/interview", (r, q) => {
    bodies.push(q.postDataJSON());
    if (bodies.length > 1) return r.fulfill({ status: 503, json: { error: "x" } });
    return r.fulfill({ json: { kind: "questions", interview: { id: "1".repeat(32), exp: Date.now() + 3_600_000, sig: "0".repeat(64), questions: ["fit", "skill", "star", "gap", "scenario"].map((type, i) => ({ n: i + 1, type, question: `Invented question ${i + 1}?` })) } } });
  });
  await open(page, () => ({ json: LIST }));
  await page.locator("#cv-file").setInputFiles(cv);
  await page.getByRole("button", { name: "Practice the interview for Invented role 1" }).click();
  await page.locator("#int-posting").press("Tab");
  await page.getByRole("region", { name: "Practice an interview" }).locator("button[type=submit]").click();
  await expect(page.locator("#int-answer")).toBeVisible();
  await page.getByRole("button", { name: "Practice the interview for Invented role 2" }).click();
  for (let i = 0; i < 5; i++) {
    await page.locator("#int-answer").fill(`Answer ${i}`);
    await page.locator("#int-answer").press("Tab");
    await page.keyboard.press("Enter");
  }
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1].posting).toBe(bodies[0].posting);
});

for (const [lang, question, search, find, empty, byCode] of [
  ["en", "Which role are you looking for?", "Search", "Find jobs for this CV", "No open job fits that role", "it did not grade these jobs"],
  ["es", "¿Qué cargo estás buscando?", "Buscar", "Buscar ofertas para esta hoja de vida", "Ninguna oferta abierta", "no calificó estas ofertas"],
]) {
  test(`${lang}: the role box holds the CV's role; another role searches again; the CV's own role or an empty box searches with the CV`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    const sent = await open(page, (n) => ({ json: n === 2 ? { ...LIST, role: "astronaut", jobs: [] } : { ...LIST, graded: false } }));
    await page.locator("#cv-file").setInputFiles(cv);
    const panel = page.locator(".match").filter({ has: page.locator("#jobs-title") });
    const box = page.getByLabel(question);
    const button = page.getByRole("button", { name: search, exact: true });
    await expect(box).toHaveValue("Data analyst");
    await expect(panel).toContainText(byCode);
    await box.fill("astronaut");
    await button.click();
    await expect(panel).toContainText(empty);
    await expect(box).toHaveValue("astronaut");
    await box.fill("Data analyst");
    await button.click();
    await expect(page.locator(".jobs > li")).toHaveCount(5);
    await box.fill("");
    await panel.getByRole("button", { name: find }).click();
    await expect(box).toHaveValue("Data analyst");
    expect(sent.map((s) => s.role)).toEqual([undefined, "astronaut", undefined, undefined]);
  });
}

for (const [lang, count, reason, search] of [
  ["en", "0 jobs found.", "so this list has only remote jobs", "Search"],
  ["es", "0 ofertas encontradas.", "esta lista solo tiene ofertas remotas", "Buscar"],
]) {
  test(`${lang}: a CV from abroad is told why the list is empty; its own role is then sent as a typed one, each time`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    const sent = await open(page, (n) => ({ json: n === 1 ? { ...LIST, remoteOnly: true, jobs: [] } : LIST }));
    await page.locator("#cv-file").setInputFiles(cv);
    const status = page.locator(".match").filter({ has: page.locator("#jobs-title") }).locator("[aria-live]");
    await expect(status).toContainText(count);
    await expect(status).toContainText(reason);
    await expect(page.locator("#job-role")).toHaveValue("Data analyst");
    const button = page.getByRole("button", { name: search, exact: true });
    await button.click();
    await expect(page.locator(".jobs > li")).toHaveCount(5);
    await expect(status).not.toContainText(reason);
    await button.click();
    await expect.poll(() => sent.map((s) => s.role)).toEqual([undefined, "Data analyst", "Data analyst"]);
  });
}

test("a CV that names no role gets cards and an empty box with a hint", async ({ page }) => {
  await open(page, () => ({ json: { ...LIST, role: "" } }));
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.locator(".jobs > li")).toHaveCount(5);
  await expect(page.locator("#job-role")).toHaveValue("");
  await expect(page.locator("#job-role-hint")).toBeVisible();
});

test("429 and 503 keep the score; an old date changes the heading", async ({ page }) => {
  await open(page, (n) => n === 1 ? { status: 429, headers: { "retry-after": "600" }, json: { error: "x" } } : n === 2 ? { status: 503, json: { error: "x" } } : { json: { ...LIST, date: "2026-01-02" } });
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.getByText("You can search again in 10 minutes.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent jobs that fit this CV" })).toBeVisible(); // no list, no date: no "open today"
  await expect(page.getByRole("heading", { level: 1 })).toContainText("out of 100");
  await page.reload();
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.getByText("We could not load the jobs now.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Recent jobs that fit this CV" })).toBeVisible();
});

test("sample CV: no request until asked; the stored example makes none and has no links", async ({ page }) => {
  const sent = await open(page, () => ({ json: LIST }));
  await page.getByRole("button", { name: "See an example", exact: true }).click();
  await expect(page.locator("#job-role")).toBeVisible();
  await page.getByRole("button", { name: "See example jobs" }).click();
  await expect(page.locator(".jobs > li")).toHaveCount(3);
  await expect(page.locator(".jobs a, .jobs button")).toHaveCount(0);
  await expect(page.getByText("These are invented postings.")).toBeVisible();
  expect(sent).toHaveLength(0);
});

for (const [lang, warning] of [["en", "This list is old: it is from"], ["es", "Esta lista es antigua: es del"]]) {
  test(`${lang}: a list more than 7 days old carries a warning and keeps its cards; one of 7 days does not`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
    await open(page, (n) => ({ json: { ...LIST, date: day(n === 1 ? 8 : 7) } }));
    await page.locator("#cv-file").setInputFiles(cv);
    await expect(page.getByText(warning)).toBeVisible();
    await expect(page.locator(".jobs > li")).toHaveCount(5);
    await page.reload();
    await page.locator("#cv-file").setInputFiles(cv);
    await expect(page.locator(".jobs > li")).toHaveCount(5);
    await expect(page.getByText(warning)).toHaveCount(0);
  });
}

test("a list dated after today is not called open today", async ({ page }) => {
  await open(page, () => ({ json: { ...LIST, date: "2099-01-01" } }));
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.locator(".jobs > li")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Recent jobs that fit this CV" })).toBeVisible();
});
