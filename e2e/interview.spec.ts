import { test, expect, type Page } from "@playwright/test";
import { INTERVIEW_SAMPLES } from "../app/lib/sample-interview";
import { DICT } from "../app/lib/i18n";

// a result page searches jobs by itself; no test here is about that
test.beforeEach(({ page }) => page.route("**/api/jobs", (r) => r.fulfill({ status: 503, json: { error: "x", code: "no_snapshot" } })));

// No model key on this machine: every test answers /api/interview itself.
type Body = { cv: string; lang?: string; posting?: string; interview?: { questions: unknown[] }; answers?: string[] };
async function mock(page: Page, fulfill: (n: number, body: Body, route: Parameters<Parameters<Page["route"]>[1]>[0]) => Promise<void>) {
  const bodies: Body[] = [];
  await page.route("**/api/interview", async (route, request) => {
    bodies.push(JSON.parse(request.postData() ?? "{}"));
    await fulfill(bodies.length, bodies.at(-1)!, route);
  });
  return bodies;
}
const interviewOf = (lang: "en" | "es") => ({
  id: "0123456789abcdef0123456789abcdef", exp: Date.now() + 3_600_000, sig: "a".repeat(64),
  questions: INTERVIEW_SAMPLES[lang].qa.map((x, k) => ({ n: k + 1, type: x.type, question: x.question })),
});
const COPY = {
  en: { sample: "See an example", example: "See an example interview", title: "Practice an interview", fb: "Feedback on your answers", missing: "Not found in your answer. Was there a result?", start: "Start the interview", restart: "Start a new interview" },
  es: { sample: "Ver un ejemplo", example: "Ver un ejemplo de entrevista", title: "Practica una entrevista", fb: "Retroalimentación sobre tus respuestas", missing: "No se encontró en tu respuesta. ¿Hubo un resultado?", start: "Empezar la entrevista", restart: "Empezar una entrevista nueva" },
};

for (const lang of ["en", "es"] as const) {
  test(`stored interview example, ${lang}: opens without a request, five answers, STAR with the Result missing, no score`, async ({ page }) => {
    const calls = await mock(page, (_, __, r) => r.fulfill({ status: 500, json: {} }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    const c = COPY[lang];
    await page.getByRole("button", { name: c.sample }).click();
    await expect(page.getByRole("heading", { level: 2, name: c.title })).toBeVisible();
    await page.getByRole("button", { name: c.example }).click();
    await expect(page.getByRole("heading", { level: 3, name: c.fb })).toBeFocused();
    await expect(page.locator('section[aria-labelledby="int-fb"] .match-item')).toHaveCount(5);
    await expect(page.locator('section[aria-labelledby="int-fb"]').getByText(/ · STAR$/)).toHaveCount(1); // exactly one STAR question
    await expect(page.locator('section[aria-labelledby="int-fb"] .star-parts dt')).toHaveCount(4);
    await expect(page.locator('section[aria-labelledby="int-fb"] .star-parts').getByText(c.missing)).toHaveCount(1); // the Result
    expect(await page.locator('section[aria-labelledby="int-fb"]').innerText()).not.toMatch(/\b\d+ ?(\/|of|de) ?100\b/); // no score
    expect(calls).toHaveLength(0);
  });
}

test("interview flow: five questions at once, one at a time, the counter, then feedback with the five answers", async ({ page }) => {
  const sample = INTERVIEW_SAMPLES.en;
  const calls = await mock(page, (n, body, r) => (n === 1
    ? r.fulfill({ json: { kind: "questions", lang: "en", interview: interviewOf("en") } })
    : r.fulfill({ json: { kind: "feedback", lang: "en", items: sample.items, echo: body.answers?.length } })));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByLabel("Job posting (optional)").fill("We need a junior analyst with SQL and Excel for our sales team.");
  await page.getByRole("button", { name: "Start the interview" }).click();
  const box = page.getByLabel("Your answer");
  await expect(box).toBeFocused();
  expect(calls).toHaveLength(1);
  expect(calls[0].posting).toContain("junior analyst");
  expect(calls[0].lang).toBe("en"); // the site language travels with call 1
  await expect(page.locator("#int-current")).toContainText("Question 1 of 5");
  await box.fill("abc");
  await expect(page.locator("#int-count")).toHaveText("3 of 1500 characters");
  await expect(page.getByRole("button", { name: "Send answer" })).toBeEnabled();
  for (let k = 0; k < 5; k++) {
    await expect(page.locator("#int-current")).toContainText(`Question ${k + 1} of 5`);
    if (k === 2) await expect(page.locator("#int-current")).toContainText("STAR: answer with one real story in four parts");
    else await expect(page.locator("#int-current")).not.toContainText("STAR:");
    await box.fill(sample.qa[k].answer);
    await page.getByRole("button", { name: k === 4 ? "Send last answer and get feedback" : "Send answer" }).click();
    if (k < 4) expect(calls).toHaveLength(1); // answering makes no server call
  }
  await expect(page.getByRole("heading", { level: 3, name: "Feedback on your answers" })).toBeFocused();
  expect(calls).toHaveLength(2);
  expect(calls[1].answers).toEqual(sample.qa.map((x) => x.answer));
  expect(calls[1].interview!.questions).toHaveLength(5);
  await expect(page.locator('section[aria-labelledby="int-fb"] .match-item')).toHaveCount(5);
});

test("interview: feedback unavailable keeps every question and answer on the page and says so", async ({ page }) => {
  const sample = INTERVIEW_SAMPLES.en;
  const calls = await mock(page, (n, _, r) => (n === 1
    ? r.fulfill({ json: { kind: "questions", lang: "en", interview: interviewOf("en") } })
    : r.fulfill({ status: 502, headers: { "content-language": "en" }, json: { error: "Feedback is not available right now. Your questions and answers are still on this page.", code: "feedback_unavailable" } })));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByRole("button", { name: "Start the interview" }).click();
  for (let k = 0; k < 5; k++) {
    await page.getByLabel("Your answer").fill(sample.qa[k].answer);
    await page.getByRole("button", { name: k === 4 ? "Send last answer and get feedback" : "Send answer" }).click();
  }
  await expect(page.locator(".state-card[role=alert]")).toContainText("Feedback is not available right now");
  await expect(page.locator(".chat-turn")).toHaveCount(5);
  for (const x of sample.qa) await expect(page.locator(".chat")).toContainText(x.answer);
  expect(calls).toHaveLength(2); // no second feedback call
  await expect(page.locator(".state-card[role=alert]").getByRole("button", { name: "Try again" })).toHaveCount(0); // sent once: the server would refuse it
  await expect(page.getByRole("button", { name: "Send answer" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start a new interview" }).click();
  await expect(page.getByRole("button", { name: "Start the interview" })).toBeVisible();
});

for (const lang of ["en", "es"] as const) for (const [code, late] of [["feedback_daily_limit", false], ["feedback_daily_limit", true], ["crowded", false]] as const) {
  test(`interview: a feedback that did not run (${code}${late ? ", near the expiry" : ""}), ${lang}: the card says so, the answers stay and can be sent again`, async ({ page }) => {
    const sample = INTERVIEW_SAMPLES[lang], i = DICT[lang].interview, s = DICT[lang].states, again = !late;
    const card = code === "crowded" ? s.crowded : { title: s.feedbackDaily.title, body: s.feedbackDaily.body(again) };
    const calls = await mock(page, (n, _, r) => (n === 1
      ? r.fulfill({ json: { kind: "questions", lang, interview: { ...interviewOf(lang), exp: Date.now() + (late ? 10 : 30) * 60_000 } } })
      : n === 2 ? r.fulfill({ status: 503, json: { error: "x", code } }) : r.fulfill({ json: { kind: "feedback", lang, items: sample.items } })));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: lang === "en" ? "See an example" : "Ver un ejemplo" }).click();
    await page.getByRole("button", { name: i.start, exact: true }).click();
    for (let k = 0; k < 5; k++) {
      await page.getByLabel(i.answerLabel).fill(sample.qa[k].answer);
      await page.getByRole("button", { name: k === 4 ? i.sendLast : i.send, exact: true }).click();
    }
    const alert = page.locator(".state-card[role=alert]");
    await expect(alert).toContainText(card.title);
    await expect(alert).toContainText(card.body);
    await expect(alert).not.toContainText(/tomorrow|mañana/);
    if (code !== "crowded") await expect(alert.getByText(/20 (minutes|minutos)/)).toHaveCount(again ? 1 : 0);
    await expect(alert.getByRole("button", { name: i.exampleLoses, exact: true })).toBeVisible();
    await expect(page.locator(".chat-turn")).toHaveCount(5);
    for (const x of sample.qa) await expect(page.locator(".chat")).toContainText(x.answer);
    const retry = alert.getByRole("button", { name: s.retry, exact: true });
    if (!again) return expect(retry).toHaveCount(0);
    await retry.click();
    await expect(page.getByRole("heading", { level: 3, name: i.feedbackTitle })).toBeVisible();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual(calls[1]);
  });
}

test("interview: the connection drops on the last answer; Try again sends the same answers", async ({ page }) => {
  const sample = INTERVIEW_SAMPLES.en;
  const calls = await mock(page, (n, _, r) => (n === 1 ? r.fulfill({ json: { kind: "questions", lang: "en", interview: interviewOf("en") } })
    : n === 2 ? r.abort() : r.fulfill({ json: { kind: "feedback", lang: "en", items: sample.items } })));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByRole("button", { name: "Start the interview" }).click();
  for (let k = 0; k < 5; k++) {
    await page.getByLabel("Your answer").fill(sample.qa[k].answer);
    await page.getByRole("button", { name: k === 4 ? "Send last answer and get feedback" : "Send answer" }).click();
  }
  const alert = page.locator(".state-card[role=alert]");
  await expect(alert).toContainText("Check your internet and try again");
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Feedback on your answers" })).toBeVisible();
  expect(calls).toHaveLength(3);
  expect(calls[2]).toEqual(calls[1]);
});

for (const [name, left] of [["the interview outlives the wait", 30], ["the interview ends before the wait", 5]] as const) {
  test(`interview: a 429 on the feedback, ${name}: Try again works only when the wait is over, and only if it can`, async ({ page }) => {
    const sample = INTERVIEW_SAMPLES.en;
    await page.clock.install();
    const calls = await mock(page, (n, _, r) => (n === 1 ? r.fulfill({ json: { kind: "questions", lang: "en", interview: { ...interviewOf("en"), exp: Date.now() + left * 60_000 } } })
      : n === 2 ? r.fulfill({ status: 429, headers: { "retry-after": "330" }, json: { error: "x", code: "budget" } }) : r.fulfill({ json: { kind: "feedback", lang: "en", items: sample.items } })));
    await page.goto("/");
    await page.getByRole("button", { name: "See an example" }).click();
    await page.getByRole("button", { name: "Start the interview" }).click();
    for (let k = 0; k < 5; k++) {
      await page.getByLabel("Your answer").fill(sample.qa[k].answer);
      await page.getByRole("button", { name: k === 4 ? "Send last answer and get feedback" : "Send answer" }).click();
    }
    const alert = page.locator(".state-card[role=alert]"), retry = alert.getByRole("button", { name: "Try again" });
    await expect(alert).toContainText("You can try again in 6 minutes");
    if (left === 5) return expect(retry).toHaveCount(0);
    await expect(retry).toBeDisabled();
    await page.clock.fastForward(5 * 60_000);
    await expect(retry).toBeDisabled();
    await page.clock.fastForward(61_000);
    await expect(alert).toContainText("You can try again now");
    await expect(alert).not.toContainText("in 6 minutes");
    await retry.click();
    await expect(page.getByRole("heading", { level: 3, name: "Feedback on your answers" })).toBeVisible();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual(calls[1]);
  });
}

test("interview: the rate card on a 429", async ({ page }) => {
  await mock(page, (_, __, r) => r.fulfill({ status: 429, headers: { "retry-after": "2520" }, json: { error: "x" } }));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByRole("button", { name: "Start the interview" }).click();
  await expect(page.locator(".state-card[role=alert]")).toContainText("You can try again in 42 minutes");
  await page.getByRole("button", { name: "See the example" }).last().click();
  await expect(page.getByRole("heading", { level: 3, name: "Feedback on your answers" })).toBeVisible();
});

test("interview: the site language changes midway; questions, answers and feedback keep the starting language and the transcript is not lost", async ({ page }) => {
  const sample = INTERVIEW_SAMPLES.en;
  const calls = await mock(page, (n, _, r) => (n === 1
    ? r.fulfill({ json: { kind: "questions", lang: "en", interview: interviewOf("en") } })
    : r.fulfill({ json: { kind: "feedback", lang: "en", items: sample.items } })));
  await page.goto("/");
  await page.getByRole("button", { name: "See an example" }).click();
  await page.getByRole("button", { name: "Start the interview" }).click();
  await page.getByLabel("Your answer").fill(sample.qa[0].answer);
  await page.getByRole("button", { name: "Send answer" }).click();
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "ES" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CO");
  await expect(page.locator("#int-current")).toContainText(sample.qa[1].question); // still the English question
  await expect(page.locator("#int-current")).toHaveAttribute("lang", "en");
  await expect(page.locator(".chat-turn").first()).toContainText(sample.qa[0].answer); // the first answer is still there
  for (let k = 1; k < 5; k++) {
    await page.getByLabel(/Tu respuesta/).fill(sample.qa[k].answer);
    await page.getByRole("button", { name: k === 4 ? /Enviar la última/ : /Enviar respuesta/ }).click();
  }
  await expect(page.locator('section[aria-labelledby="int-fb"] .match-item')).toHaveCount(5);
  await expect(page.locator('section[aria-labelledby="int-fb"]')).toHaveAttribute("lang", "en");
  expect(calls).toHaveLength(2);
  expect(calls[1].lang).toBe("en");
  expect(calls[1].cv).toBe(calls[0].cv); // the signed CV text does not change with the site language
  expect(calls[1].answers).toEqual(sample.qa.map((x) => x.answer));
});

for (const lang of ["en", "es"] as const) {
  test(`interview: with no secret on the server only the interview says so (${lang}), in the site language`, async ({ page }) => {
    const msg = { en: "The interview is not available right now.", es: "La entrevista no está disponible en este momento." }[lang];
    const calls = await mock(page, (_, __, r) => r.fulfill({ status: 502, headers: { "content-language": lang }, json: { error: msg, code: "secret" } }));
    await page.addInitScript((l) => localStorage.setItem("cameiandocv-lang", l), lang);
    await page.goto("/");
    await page.getByRole("button", { name: COPY[lang].sample }).click();
    await page.getByRole("button", { name: COPY[lang].start }).click();
    await expect(page.locator(".state-card[role=alert]")).toContainText(msg);
    expect(calls[0].lang).toBe(lang);
    await expect(page.getByRole("heading", { level: 2, name: COPY[lang].title })).toBeVisible(); // the rest of the page still works
  });
}
