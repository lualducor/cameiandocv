import { test, expect, type Page } from "@playwright/test";
import { MATCH_DELIMITER } from "../lib/match/constants";
import { SAMPLE_MATCH_EN } from "../app/lib/sample-match";

// a result page searches jobs by itself; no test here is about that
test.beforeEach(({ page }) => page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } })));

// No model key on this machine: every test answers /api/match itself.
async function mock(page: Page, fulfill: Parameters<Page["route"]>[1] = (r) => r.fulfill({ json: SAMPLE_MATCH_EN })) {
  const bodies: (string | null)[] = [];
  await page.route("**/api/match", async (route, request) => {
    bodies.push(request.postData());
    await fulfill(route, request);
  });
  return bodies;
}

const COPY = {
  en: { sample: "See an example", example: "See an example match", title: "Match: 58%", items: 10, missing: "Not found in your CV", found: "Found in your CV", button: "Match", box: "Job posting text" },
  es: { sample: "Ver un ejemplo", example: "Ver un ejemplo de comparación", title: "Coincidencia: 42%", items: 11, missing: "No encontrado en tu hoja de vida", found: "Encontrado en tu hoja de vida", button: "Comparar", box: "Texto de la oferta" },
};

for (const lang of ["en", "es"] as const) {
  test(`stored match example, ${lang}: opens without a request, three lists, focus on the result`, async ({ page }) => {
    const calls = await mock(page);
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    const c = COPY[lang];
    await page.getByRole("button", { name: c.sample }).click();
    await page.getByRole("button", { name: c.example }).click();
    const h = page.getByRole("heading", { level: 3, name: c.title });
    await expect(h).toBeFocused();
    await expect(page.getByRole("heading", { level: 4, name: c.found, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 4, name: c.missing, exact: true })).toBeVisible();
    await expect(page.locator(".match-result .match-item")).toHaveCount(c.items); // met, missing, fixes
    await expect(page.getByRole("status").first()).toContainText(lang === "en" ? "Match: 58 percent." : "Coincidencia: 42 por ciento.");
    expect(calls).toHaveLength(0);
  });
}

test("match flow: the posting goes after the CV with the delimiter, the card shows the answer", async ({ page }) => {
  const calls = await mock(page);
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await expect(page.getByRole("button", { name: "Match", exact: true })).toBeDisabled(); // nothing to match yet
  await page.getByLabel("Job posting text").fill("We need a junior analyst with SQL and Excel for our sales team.");
  await page.getByRole("button", { name: "Match", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Match: 58%" })).toBeFocused();
  await expect(page.getByRole("heading", { level: 4, name: "Not found in your CV", exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  const [cv, posting] = calls[0]!.split(MATCH_DELIMITER);
  expect(cv).toContain("Emily Carter Reyes");
  expect(posting).toBe("We need a junior analyst with SQL and Excel for our sales team.");
});

test("match: no requirements found, a server message and the rate card", async ({ page }) => {
  let n = 0;
  await mock(page, (r) => {
    n++;
    if (n === 1) return r.fulfill({ json: { lang: "en", percent: null, met: [], missing: [], fixes: [] } });
    if (n === 2) return r.fulfill({ status: 400, headers: { "content-language": "en" }, json: { error: "The text is too short to be a CV or a job posting. Check the file." } });
    return r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x" } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  const box = page.getByLabel("Job posting text");
  const go = page.getByRole("button", { name: "Match", exact: true });
  await box.fill("A posting with no list of requirements at all.");
  await go.click();
  await expect(page.locator("#match-h")).toContainText("No requirements found");
  await go.click();
  await expect(page.locator(".state-card[role=alert]")).toContainText("too short");
  await expect(page.locator(".state-card p")).toHaveAttribute("lang", "en");
  await go.click();
  await expect(page.locator(".state-card[role=alert]")).toContainText("You can try again in 42 minutes");
  await page.getByRole("button", { name: "See the example" }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Match: 58%" })).toBeVisible();
});
