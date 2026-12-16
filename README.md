# CareerCoach

CareerCoach is a one-page web app in Spanish for job seekers in Colombia and Latin America. A visitor uploads a CV (PDF or DOCX) or clicks a sample, and gets a score from 0 to 100 with seven criteria and concrete fixes. There is no sign-in and no database.

Live: https://careercoach.amplify.app

The fixture CVs and the sample CV are invented people.

## How it works

```
browser                                   server (one route)
-------                                   ------------------
file (PDF/DOCX) -> text                   POST /api/score
text -----------------------------------> checks: size, length, rate limit
                                          mask email and phone
                                          code criteria (3 whole, 1 in part)
                                          model criteria (3 calls, majority)
result <---------------------------------- JSON: total + criteria + fixes
```

- In the browser: the page reads the PDF (`pdfjs-dist`) or DOCX (`mammoth`) to plain text. The file itself is never uploaded.
- On the server: one POST of plain text (`text/plain`) to `/api/score`. The route runs the code criteria, calls the model, and returns the result.
- The sample button shows a stored result of this app for the sample CV (`app/lib/sample-result.ts`); it makes no request. Only uploads call the route.
- The page is static. Only `/api/score` runs on the server.

## The rubric

The rubric is public and versioned in this repo: [`rubric/cv-score.yaml`](rubric/cv-score.yaml).

| Criterion | Max | Computed by |
|---|---|---|
| `keywords` | 20 | model |
| `ats_format` | 20 | code |
| `achievements` | 20 | model |
| `specificity` | 15 | both: 6 points by code (stock-phrase list), 9 by the model |
| `sections` | 10 | code |
| `spelling` | 10 | model lists the errors; code verifies and counts them |
| `length` | 5 | code |

Total: 100. For `keywords`, `achievements` and `specificity` the model picks a level. For `spelling` the level comes from the count of verified errors. The points of each level are fixed in the rubric file.

## Run it locally

Prerequisites: Node 24 and npm.

```bash
npm ci
```

Create `.env.local` in the repo root with one variable. Put your own key as the value.

```
OPENROUTER_API_KEY=
```

```bash
npm run dev
```

Open http://localhost:3000. Without the key, `POST /api/score` answers `503` and the message says the service is not configured. The key is read on each request, never at start-up. `RATE_LIMIT` (a positive integer, default 1) raises the limit for local test runs only; leave it unset in production.

## Tests

```bash
npm test
npx playwright test
npm run guard-check
npm run stability
```

- `npm test`: unit tests for the scoring module, the rubric, the text cleaning, the PDF text reader and the guards. They make no network call.
- `npx playwright test`: browser tests against a production build on port 3100 (builds the app first).
- `npm run guard-check`: against a running server, checks that an oversize body gets 413 and that the 2nd request in an hour gets 429 (run `npm run build`, then start a fresh server with `npm run start` and the default limit). Set `SCORE_URL` to the route, for example `SCORE_URL=http://localhost:3000/api/score npm run guard-check`.
- `npm run stability`: posts each of the five fixtures three times to the route and checks that totals and points do not change. It calls the real model and sends 15 posts, so run `npm run build`, then start the server with `RATE_LIMIT=100 npm run start`. Example: `SCORE_URL=http://localhost:3000/api/score npm run stability`.

## Deploy on AWS Amplify

The app uses the new AWS Amplify (Gen 3): `amplify.jsonc` and the `aws amplifygen3` CLI. Commands used:

```bash
aws amplifygen3 app get --app careercoach
aws amplifygen3 deploy --app careercoach --region us-east-2
```

Add `--profile <name>` if you use a named AWS CLI profile. The first deploy creates the app. The build runs `npm ci` and `npx @aws-amplifygen3/adapter-nextjs` as set in `amplify.jsonc`.

Set the model key as a secret, then deploy again (the value takes effect on the next deployment). The command asks for the value with a hidden prompt, so the key stays out of the shell history:

```bash
aws amplifygen3 var set OPENROUTER_API_KEY --secret
```

The page is static. Only the score route uses compute.

## Built with the AWS Agent Toolkit

The app was built with the AWS Agent Toolkit skill `aws-amplify`. It was installed with:

```bash
aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
```

The list of installed skills (`aws agent-toolkit list-installed-skills`) was recorded, with a timestamp, before the first line of code.

## Privacy and limits

- CV text is processed in memory. It is not stored and not logged. Server log lines hold only a reason code, an HTTP status and a finish reason.
- Email addresses and phone numbers are replaced by `[CORREO]` and `[TELÉFONO]` before the model call.
- Limits: 200,000 bytes of request body, 30,000 characters of text, at least 200 characters after cleaning. PDF and DOCX are read in the browser.
- Rate limit: 1 uploaded CV score per hour per visitor (the stored sample result is outside it). The counter lives in memory of each server instance, so the limit is best-effort.
- The hard limit on spend is the daily limit set on the model provider's key.

## The model

- Provider: OpenRouter. Model id, pinned in `lib/score/constants.ts`: `deepseek/deepseek-v4.1-flash-1214`.
- Temperature 0, top_p 1, seed 7, reasoning off, strict JSON schema.
- Three model calls per score. Two good answers are enough; one is not. The middle answer wins for each criterion.
- Spelling is counted in code: the model lists each error as a quote and a correction, and code keeps only quotes that appear in the text. The count sets the level (0, 1-3, 4-8, more than 8).

Score stability, measured on the five fixtures: every fixture gave the same total and the same points on every run (totals 16, 42, 71, 51 and 100; `stable 5/5`). cv-2 and cv-4 were also run six times each with the same result. This does not make the score a fixed function of the text. The spelling count of cv-2 and cv-4 is 4, one above the 3/4 threshold. A different model answer that lists 3 errors would move the spelling criterion by 4 points on those two CVs. A different model answer can move any criterion that sits at a threshold.

## Cost to run

- Hosting: the Amplify free Basic plan. Its compute allowance, shared by builds and server renders, is 5 vCPU-hours a month. Other allowances are listed on the Amplify pricing page.
- Model: about USD 0.00027 per call on a sample of five calls, so about USD 0.0008 for one score of three calls. Measured on a small sample.
- Monthly numbers from real traffic: <!-- TODO from cost log -->

## Repo layout

```
app/        Next.js page and the /api/score route
lib/score/  scoring module: constants, model call, code criteria, rate limit
rubric/     cv-score.yaml, the public rubric
fixtures/   five invented CVs and their expected results
scripts/    guard-check and stability scripts
test/       unit tests (node --test)
e2e/        Playwright tests and PDF/DOCX test files
public/     static assets
```

`amplify.jsonc` holds the Amplify build settings.

## Licence

MIT. See [`LICENSE`](LICENSE).
