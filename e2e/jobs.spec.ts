import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { SAMPLE_RESULT } from "./sample-result";

const cv = path.join(__dirname, "fixtures", "cv-ficticio.docx");
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const job = (i: number) => ({ id: `${i}`.padStart(16, "0"), title: `Invented role ${i}`, employer: "Example Co", location: "Bogotá", url: `https://jobs.example/${i}`, last_seen_at: `${today}T15:00:00.000Z`, text: `Invented posting number ${i}. `.repeat(12) });
const LIST = { kind: "jobs", date: today, jobs: [1, 2, 3, 4, 5].map(job) };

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

for (const [lang, question, search, empty] of [["en", "Which role are you looking for?", "Search", "No open job fits that role"], ["es", "¿Qué cargo estás buscando?", "Buscar", "Ninguna oferta abierta"]]) {
  test(`${lang}: one question, then an empty state with the same input`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    const sent = await open(page, (n) => ({ json: n === 1 ? { kind: "question", date: today } : { kind: "jobs", date: today, jobs: [] } }));
    await page.locator("#cv-file").setInputFiles(cv);
    await page.getByLabel(question).fill("astronaut");
    await page.getByRole("button", { name: search, exact: true }).click();
    await expect(page.locator(".match").filter({ has: page.locator("#jobs-title") })).toContainText(empty);
    await expect(page.locator("#job-role")).toBeVisible();
    expect(sent[1].role).toBe("astronaut");
  });
}

for (const [lang, sentence, search, lead] of [
  ["en", "This list only has jobs in Colombia. Which role do you want to see?", "Search", "Jobs in Colombia"],
  ["es", "Esta lista solo tiene ofertas en Colombia. ¿Qué cargo quieres ver?", "Buscar", "Ofertas en Colombia"],
]) {
  test(`${lang}: a CV from abroad is told the list is Colombian, then gets cards`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await open(page, (n) => ({ json: n === 1 ? { kind: "question", date: today, abroad: true } : LIST }));
    await page.locator("#cv-file").setInputFiles(cv);
    await expect(page.getByLabel(sentence)).toBeVisible();
    await expect(page.locator(".jobs > li")).toHaveCount(0);
    await expect(page.locator("#job-role-hint")).toHaveCount(0);
    await expect(page.locator(".match").filter({ has: page.locator("#jobs-title") })).toContainText(lead);
    await page.getByLabel(sentence).fill("analyst");
    await page.getByRole("button", { name: search, exact: true }).click();
    await expect(page.locator(".jobs > li")).toHaveCount(5);
  });
}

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
  await page.getByRole("button", { name: "See example jobs" }).click();
  await expect(page.locator(".jobs > li")).toHaveCount(3);
  await expect(page.locator(".jobs a, .jobs button")).toHaveCount(0);
  await expect(page.getByText("These are invented postings.")).toBeVisible();
  expect(sent).toHaveLength(0);
});

test("a list dated after today is not called open today", async ({ page }) => {
  await open(page, () => ({ json: { ...LIST, date: "2099-01-01" } }));
  await page.locator("#cv-file").setInputFiles(cv);
  await expect(page.locator(".jobs > li")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: "Recent jobs that fit this CV" })).toBeVisible();
});
