# cameiandocv

cameiandocv is a one-page web app for job seekers (interface in English and Spanish) that scores CVs written in Spanish or English. A visitor uploads a CV (PDF or DOCX) or clicks a sample, and gets a score from 0 to 100 with seven criteria and concrete fixes, written in the language of the CV. There is no sign-in. The only database is one small DynamoDB table of counters for the limits; it holds no CV text and no visitor address.

Live: https://cameiando.amplify.app

The fixture CVs and the sample CV are invented people.

## How it works

```
browser                                   server (score route)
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
- The sample button shows a stored result of this app for the sample CV (`app/lib/sample-result.ts`); it makes no request. There are two stored examples, one per language (an invented Spanish CV and an invented English one), and the one shown follows the interface language. Only uploads call the route.
- Language of the CV: the route decides it by code, with no model call (`lib/score/lang.ts`): it counts common function words of Spanish and of English in the cleaned text. The language needs at least 12 function words and at least 3 times the count of the other language; Portuguese markers veto Spanish. A text that is too short, mixed or in another language gets `422` and the page shows "We score CVs written in Spanish or English". The result carries `lang` (`es` or `en`); the summaries and fixes are written in that language, whatever the interface language is, and the page says so when the two differ. The rubric (seven criteria, same points) is the same in both languages; what changes is the wording (model prompt, level descriptions, expected section names, stock-phrase list, spelling pass, the texts the code writes). English wording of the rubric is in `lib/score/rubric.ts` (`criterionText`); a photo cannot be seen in extracted text, so it is not checked.
- The page is static. Only the four routes `/api/score`, `/api/match`, `/api/interview` and `/api/jobs` run on the server.

## Jobs that fit the CV

After the score, the page lists up to 5 job postings that fit the CV, from a snapshot of employers' career pages (`data/snapshot.json`). Each card links to the employer's page and fills the posting box of the match or of the interview. `POST /api/jobs` takes JSON `{cv, role?}`, masks emails and phones, and reads the role, skills and city from the CV by code (`lib/jobs/query.ts`). Then:

1. Code picks 20 candidates (`lib/jobs/rank.ts`): BM25 over title and text, joined by reciprocal rank fusion with the postings closest to the CV by vector (Amazon Titan Text Embeddings V2, one call per search; `lib/jobs/vectors.ts`). Postings in the CV's city, its metropolitan area, or remote go first (`lib/jobs/place.ts`).
2. Amazon Nova 2 Lite grades the 20 for occupation and level (`lib/jobs/rerank.ts`). Code grades the place, sets the order and drops poor cards, so fewer than 5 can show. The model returns only ids and numbers: every text on a card comes from the snapshot.

The search always answers. With no vectors, or if Titan fails, the candidates come from the words alone. If Nova fails twice, is throttled for 3 seconds, or a limit is reached, the candidates are shown in their own order, and the page says that the model did not grade them. Limits: 10 requests per visitor per hour, refused ones included; 3 searches per visitor per hour and 30 a day in all are graded by Nova (counted for the whole site, see "Shared counters"; a search whose Nova call was refused gives its place among the 30 back), and no model call goes out, retries included, when the rest of the daily budget would not then pay for a score. The role box is filled with the role read from the CV; typing another role searches for that one. In the answer, `vectors` says whether the embedding of this search was used for the candidates, and `graded` whether Nova graded them. A list more than 7 days old carries a warning. For a CV from abroad the graded list has only remote jobs, and the page says so; searching for a role includes the others. The sample CV makes no request until asked, and has stored invented postings.

The snapshot is not in this repository. It is deployed with the app (`.gitignore` ignores `/data/*`, `.amplifyignore` re-includes `data/snapshot.json` and `data/vectors.bin`). Without the snapshot the route answers `503` and the rest of the page works as before. `node scripts/build-vectors.mjs <vectors.jsonl>` writes `data/vectors.bin` from stored vectors, with no model call; it belongs to one snapshot, named by its sha256, and is ignored with any other. Known limit: a hostile posting can still carry persuasive prose into a match or an interview question; lines with a link, an email or a phone are dropped.

## Match a job posting

On the result page, a second action takes the text of a job posting (pasted; there is no file upload for postings) and shows which of its requirements the CV shows. The model reads the posting and lists its requirements with a quote of the posting; then three votes find, for each requirement, the CV line that meets it. Code decides the rest: a requirement whose quote is not in the posting is dropped, a CV line that is not in the CV counts as not found, and the percentage is the weight of the requirements found over the total weight (required counts 2, nice to have counts 1), rounded. The page lists what was found (with the CV line), what is "Not found in your CV", and a fixed suggestion for each missing item that only says to describe it if the visitor has it, or to learn it; the model writes no suggestion. A posting with no requirements gets a "no requirements found" message, not 0%. Emails and phones are masked in both texts before the model, and the posting is wrapped as data in the prompt. The route is `POST /api/match` (`lib/match/`); it has its own limit, 3 delivered matches per hour per visitor, separate from the score's, with the same refusals and the same rule for failures. A stored example per language opens without a request (`app/lib/sample-match.ts`).

## Practice an interview

On the result page, a third action runs a mock interview by text chat. Exactly 5 questions, of fixed types chosen by code (1 fit for the role, 2 a key skill, 3 STAR, 4 a gap in the CV or against the posting, 5 a situation from the first weeks in the job, asked as "what would you do"). Only question 3 asks for a past story; the page labels it STAR with one line explaining Situation, Task, Action, Result. An optional job posting is pasted on the page.

The interview language is the site language setting (`en` or `es`), not the language of the CV. Call 1 sends `lang`; any other value, or none, is `400`. Questions, the STAR explanation, labels, feedback, fixed templates and error messages all use `lang`, even when the CV or the posting is in the other language; quotes of the answers stay verbatim and are never translated, and the language and garble checks run against `lang` (a quoted term of the other language does not fail a question). If the site language changes midway, the page chrome changes but the questions, answers and feedback keep the starting language, and the transcript is kept. The stored example follows the site language. A CV in neither language is still refused with `422`. Score and match are unchanged.

Two model calls per interview. Call 1 (`POST /api/interview` with `{cv, lang, posting?}`) writes all five questions at once; the page shows them one at a time and answering makes no server call. Code checks the five (length, language, only question 3 asks for a past story); the failed ones are asked again once (the single retry); one still failing becomes a fixed template of its type, in `lang`, with no model call (`TEMPLATES` in `lib/interview/constants.ts`). Call 2 (`{cv, lang, posting?, interview, answers[5]}`, the same `lang`) returns, per answer, one quote of the answer, one strength and one improvement, and on answer 3 the four STAR parts, each a quote of the answer or `null` (missing); there is no score. Code keeps a quote only if it is found in the answer (whitespace and case aside), else it shows "We could not quote this answer; try a longer one."; a STAR part not found in the answer is shown as missing. Answers are masked of emails and phones and wrapped as data before the model. If call 2 fails the route answers `502 feedback_unavailable`, it is not asked again, and the page keeps all questions and answers on screen. When call 2 did not run (503 `crowded` or `feedback_daily_limit`) the interview is not used up, and the page can send the same answers again. After a broken connection the page can send them again too; if the first send did arrive, the server refuses the second (409) or counts it as one more call.

The server keeps none of the texts of an interview: of an interview it keeps only its random id with an expiry, as a hold in the daily budget, and its counts. The questions carry one signature, `HMAC-SHA256(INTERVIEW_SECRET, interviewId | exp | lang | sha256(maskedCv + "\n" + maskedPosting) | (n:type:sha256(question)) x 5)`, with `exp` 60 minutes after call 1 and a random 128-bit `interviewId`. Call 2 is refused with `400` (no model call) for a bad or expired signature, another `lang`, another CV or posting, an edited, reordered or retyped question, a number of answers other than 5, an answer over 1,500 characters, or a transcript over 12,000 characters. Interview text is never stored or logged; log lines start with `interview:` and hold only codes and token counts.

Limits: one new interview per visitor per hour (own key, counted at call 1), and at most 3 model calls per visitor per hour (the questions, the one retry, the feedback), counted before each call, failed calls included (one that Bedrock refused comes back), with the last one kept free for the feedback. A replay of a signed interview therefore costs at most 3 calls per visitor per hour. The count is one for all server instances (`lib/interview/budget.ts`, see "Shared counters"). While the table fails, each instance counts alone; the last stop is the USD 30 Bedrock budget with the `APPLY_IAM_POLICY` deny at 100%, which acts hours late (see "Privacy and limits"). The feedback call has a 6,000 token output cap (the longest allowed answer set fits in under half of it). The secret is `INTERVIEW_SECRET`, set by the owner as an Amplify secret (never in this repository); the route answers 502 and logs `interview: secret_unset_or_short` when it is unset, or shorter than 32 bytes in production. Without a valid secret only `/api/interview` is unavailable (502 `secret`, a message in `lang`, shown on the page, and no model call is made); the other routes still answer, but without it every count falls back to the memory of each instance, because the secret also keys the visitor counters. Locally use a dummy value; `npm run start` is production mode, so it needs a dummy of 32 bytes or more. The stored examples (`app/lib/sample-interview.ts`) come from the mock, not from a real run.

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

Total: 100. For `keywords`, `achievements` and `specificity` the model picks a level. For `spelling` the level comes from the count of verified distinct errors: 0 errors is `sin_errores` (10), 1 to 3 `pocos` (6), 4 to 8 `varios` (2), more than 8 `muchos` (0); these thresholds are `SPELLING_LEVEL_MAX_ERRORS` in `lib/score/constants.ts`. The points of each level are fixed in the rubric file.

## Run it locally

Prerequisites: Node 24 and npm.

```bash
npm ci
```

The model runs on Amazon Bedrock and there is no key to store. The AWS SDK finds credentials through its default provider chain. Locally, sign in and pick the profile and Region, then start the app:

```bash
export AWS_PROFILE=careercoach
export AWS_REGION=us-east-2
npm run dev
```

Without `COUNTERS_TABLE` the limits are counted in memory, which is right for a local run; the server says so once (`counters: in_memory reason=table_unset`).

Optional variables: `BEDROCK_REGION` (wins over `AWS_REGION`; default `us-east-2`) and `BEDROCK_MODEL_ID` (default pinned in `lib/score/constants.ts`). The model id is read on each request; the region is read once, when the Bedrock client is first built, and kept for the life of the process, so changing `BEDROCK_REGION` needs a restart.

Open http://localhost:3000. Without credentials or without access to the model, `POST /api/score` answers `502` with the fixed error message. `RATE_LIMIT` (a positive integer) replaces the score limit (3) and the new-interview limit (1) for local test runs only; leave it unset in production.

## Tests

```bash
npm test
npx playwright test
npm run guard-check
npm run stability
```

- `npm test`: unit tests for the scoring module, the rubric, the text cleaning, the PDF text reader and the guards. They make no network call.
- `npx playwright test`: browser tests against a production build on port 3100 (builds the app first).
- `npm run guard-check`: against a running server, checks that an oversize body gets 413, that a refused input does not use the hour, and that valid requests end in 429: with credentials after three delivered scores, without credentials after three failed ones (`502,502,502,429`) (run `npm run build`, then start a fresh server with `npm run start` and the default limit). Set `SCORE_URL` to the route, for example `SCORE_URL=http://localhost:3000/api/score npm run guard-check`.
- `npm run stability`: posts each fixture three times to the route and checks that totals, points and `lang` do not change; it prints `stable N/7` for the seven Spanish fixtures and `stable N/5` for the five English ones (`LANGS=es` or `LANGS=en` runs one set). It calls the real model on Bedrock (`AWS_PROFILE` and `AWS_REGION` must be in the server's environment) and sends 36 posts, 108 model calls or more, so run `npm run build`, then start the server with `RATE_LIMIT=1000 npm run start`. Example: `SCORE_URL=http://localhost:3000/api/score npm run stability`.

## Deploy on AWS Amplify

The app uses the new AWS Amplify (Gen 3): `amplify.jsonc` and the `aws amplifygen3` CLI. Commands used:

```bash
aws amplifygen3 app get --app cameiando
aws amplifygen3 deploy --app cameiando --region us-east-2
```

Add `--profile <name>` if you use a named AWS CLI profile. The first deploy creates the app. The build runs `npm ci` and `npx @aws-amplifygen3/adapter-nextjs@1.1.1` (a fixed version) as set in `amplify.jsonc`.

The model needs no secret. The interview needs one: `INTERVIEW_SECRET`, at least 32 bytes, set as a secret of the environment; without it the interview fails with `502 secret` and the limits are counted per instance. On Amplify, the app receives `BEDROCK_REGION` (and `BEDROCK_MODEL_ID` when the integration names one model) and the environment's role. Give the app access to the model with the Bedrock integration (named here, to be run by the owner with the inference profile ARN of the chosen model):

```bash
aws amplifygen3 integration connect bedrock
```

The page is static. Only the four routes (score, match, interview, jobs) use compute.

### Shared counters

Amplify runs several server instances, so the limits are counted in one DynamoDB table per environment (`lib/score/counters.ts`): string key `k`, TTL attribute `exp`, on-demand billing. The app reads its name from `COUNTERS_TABLE`, uses the same Region as Bedrock, and needs only `dynamodb:GetItem` and `dynamodb:UpdateItem` on that table.

- One item per visitor, route and clock hour. Its key is `HMAC-SHA256(INTERVIEW_SECRET, label | route | hour | visitor)`, where the visitor is the IPv4 address or the IPv6 /56 (one home line can hold a whole /56), so the table shows no address and nothing that links two hours or two routes. It holds two counts and the expiry.
- One item per UTC day: what is spent plus held, the graded searches, and the random ids of the interviews that wait for feedback, each with the time its hold ends.
- Each change is one conditional `UpdateItem`, so instances cannot pass a limit together. DynamoDB deletes expired items on its own schedule, often within a few days.
- To keep a flood off the table, an instance repeats a refusal without asking again: for 1 second when the day has no room or no free interview, for 3 seconds for a visitor over a limit. A score or a match on a full day still reads the day's count each time.
- If the table fails or does not answer within about 1 second (0.3 s after a first timeout, until it answers again), that operation is counted in the memory of the instance and the log gets `counters: table_failed reason=<code>`. During such a failure each instance counts alone, so the limits and the budget multiply by the number of instances. Memory starts from zero, so what the table had already counted is not included. A write that times out may still land: a charge, a hold or a visit then counts twice, and a lost refund stays counted. The one thing that can go uncounted is a real cost above its worst-case charge, when the write that books it fails twice. With the table or the secret unset, everything is counted in memory and the log says so once per instance, at its first count.

## Built with the AWS Agent Toolkit

The app was built with the AWS Agent Toolkit skill `aws-amplify`. It was installed with:

```bash
aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code
```

The list of installed skills (`aws agent-toolkit list-installed-skills`) was recorded, with a timestamp, before the first line of code.

## Privacy and limits

- CV text is processed in memory. It is not stored and not logged. What the app stores is the counters of the limits (see "Shared counters"): no CV text, no address, only counts under a keyed hash of the address. The host, AWS Amplify, also keeps an access log of production: for a sample of 5% of the requests it holds the visitor's IP address, country, browser and referring page for 7 days, and no CV text. Server log lines hold only a reason code, an HTTP status and a finish reason for a failed call, and the token counts of a good one (`model_ok in=N out=N`), starting with `score:`, `match:`, `interview:` or `jobs:` for the route that made the call; lines that start with `counters:` hold only a reason code.
- Email addresses and phone numbers are masked as `[CORREO]` and `[TELÉFONO]` before the model call, by code and with no model involved. Runs of `<` or `>` become a space first; a number that its author splits with them, or with any other sign, may not be recognised, and is not joined again. An address or a phone that a PDF cuts at a line end, or sets in wide letters, is put together first (half a name such as `ana` above `prueba@example.com` stays). Phones covered: any number after a label (`Tel`, `Teléfono`, `Celular`, `Móvil`, `WhatsApp`, `Phone`, `Mobile`, `Cell`, `Contacto`, `Contact`, `Call`, `Llamar`, `Ph`, `M:`, `T:`), a country code with `+` or in parentheses, Colombian mobiles and landlines, UK numbers in any grouping, US formats, and by shape any run of 9 to 15 digits grouped by single spaces, dots, hyphens or parentheses (a masked id number is accepted, a leaked phone is not). Money, dates, year ranges, percentages and counts such as `1,200 tickets` are left alone. The limit: a bare 7 or 8 digit local number with no label, a number split by double spaces or other marks, and any phone written in words are not recognised, so the page promises only the numbers we recognise. Home addresses are not masked. Of a DOCX, the body and the page headers are read, and the footers are not.
- Limits: 200,000 bytes of request body, 30,000 characters of text, at least 200 characters after cleaning. PDF and DOCX are read in the browser.
- Rate limit: 3 delivered scores per clock hour per visitor (many people can share one address; the stored sample result is outside it). A refused input (400, 413, 415, 422) does not use the hour, nor does a score that ends because Bedrock throttled or refused its calls (such as 503 `crowded`), even when one of its calls ran: the daily budget bounds that cost. A score that finds the day full (503 `daily_limit`) uses none of the 3 when no call ran. Any other failure after a model call that may have run uses one of the 3, like a delivered score. A match has the same rules, with its first call counted as one that ran. The counters are shared by all server instances (see "Shared counters"); counted in memory, the hour starts at the visitor's first request instead.
- Request bound: each server instance also counts, in memory, every request of a visitor to score, match and interview, refused ones included, and answers 429 without reading the body after 60 in an hour on one route (the hour starts at the first one). It limits the CPU that refused requests can use; with several instances the bound is 60 on each.
- The last stop on spend is an AWS Budgets action: at 100% of a USD 30 monthly Bedrock budget it attaches a policy that denies Bedrock to the production and preview roles. It is not instant: AWS updates budget data up to three times a day, so spend can pass the USD 30 for hours before the policy is attached. The limit that acts on each call is the app's own daily budget (see "Cost to run").

## The model

- Provider: Amazon Bedrock, Converse API. Model: Amazon Nova 2 Lite, inference profile `us.amazon.nova-2-lite-v1:0` in `us-east-2`, pinned in `lib/score/constants.ts` (`BEDROCK_MODEL_ID` overrides it).
- Temperature 0, top_p 1, topK 1, output forced through one tool call whose input schema is the JSON schema of the answer (tool use validated more often than a JSON-only prompt in our runs).
- Three model calls per score, started 0.4 s apart. Each call is retried up to twice, with backoff, when the answer fails validation or it times out at 20 s (never on a credential error); one cap of two retries covers both causes. The account may send 20 Nova calls a minute, so a call that Bedrock throttles waits about 1, 2, 4 and then 8 s and is sent again, up to 8 times while a call still fits in the time left; if it never passes, the visitor gets 503 `crowded`: many people are using it now, try again in a minute. A stream that the server refused before any work (HTTP/2 `REFUSED_STREAM`) is treated in the same way. A call whose connection breaks, or that gets a 5xx, is sent once more. Two good answers are enough; one is not. Once two are in, a throttled third is not waited for, and a slow one gets 10 s more. A score has one time budget of 55 s: no attempt starts after it and the last one is cut to the time left. Without the budget the worst case would be 63 s (three attempts of 20 s, backoff up to 2.25 s, 0.8 s of vote stagger); with it, about 55 s. The page waits up to 58 s, longer than the server's budget and under the platform's 60 s request limit, so a slow score ends with the server's own error; after 15 s the loading card adds "This can take up to a minute". The repository does not state the platform's request limit, so 60 s is an assumption to check against the Amplify compute limit before the deploy. The middle answer wins for each criterion.
- Spelling is decided in code: the model lists each error as a quote and a correction; code keeps only quotes that appear in the text and whose correction differs (case aside), reduces each to the words that differ from the correction (so `Fui responsable de el archivo` and `Fui responsable de el control` are the one error `de el` > `del`), drops a quote that is a word valid with and without its accent (`sé`, `qué`, `más`; list `DIACRITIC_WORDS` in `lib/score/constants.ts`, so a correct `Sé trabajar en equipo` is never an error, at the cost that a real `mas` for `más` is not counted), and counts an error when more than half of the votes list it. Code also finds by itself the words that are always wrong without their accent (`mercancia`, `gestion`, `analisis`, `informacion`; the fixed list `ALWAYS_ACCENTED` in `lib/score/constants.ts`, never a word that exists in both forms) because the model misses a lone missing accent in most votes. The same wrong word repeated in several lines counts once (it favours the writer). English CVs get the same pass with the fixed list `ALWAYS_MISSPELLED_EN` (about 50 common misspellings, counted once each). That count sets the level (0, 1-3, 4-8, more than 8).

Score stability, final tree (2026-12-16, Nova 2 Lite). Two full runs in a row of both sets: Spanish `stable 7/7` and English `stable 5/5` in both, at 8.8 and 8.7 s per score; no HTTP error. Spanish totals for the seven fixtures: 22, 39, 52, 51, 100, 91, 87. English totals for the five: 22, 39, 89, 57, 100. cv-4 and en-4 total 3 points more than in earlier runs because "present" and "actual" now count as the current year, which lifts their page limit (12 and 14 years of experience, code-scored length 5 of 5). cv-3 has no spelling error (`Sé trabajar en equipo` is correct), so its spelling is 10 and its total 52. The score is still not a fixed function of the text: a CV whose spelling count sits at a threshold can move the spelling criterion by 4 points, a text on the border between two levels can flip a level in some posts (a retail English CV we tried and dropped flipped specificity and keywords in 2 of 3 posts), and the model misses a lone missing accent or misspelling in most votes unless the word is on the fixed list. DeepSeek V3.2 on Bedrock (`deepseek.v3.2`) timed out at 20 s on 34 of 45 calls and is not usable here.

## Cost to run

- Hosting: the Amplify free Basic plan. Its compute allowance, shared by builds and server renders, is 5 vCPU-hours a month. Other allowances are listed on the Amplify pricing page.
- Model: between 7,600 and 8,400 input and about 2,800 to 2,900 output tokens for one score of three calls (two runs of 36 scores on 2026-12-16, from the token counts in the server log). Price per million tokens, from the AWS price page, to be confirmed: input USD 0.30, output USD 2.50 (Nova 2 Lite, on-demand). That is about USD 0.010 per score, to be confirmed.
- Daily limit: one site-wide DAILY COST budget of USD 0.48 (`DAILY_BUDGET_MICRO` = 480,000 micro-dollars in `lib/score/daily-cap.ts`, arithmetic in the comment there). Score, match, interview and jobs share it. Before every Bedrock send, retries included, the model client charges that call's WORST-CASE cost (prompt size: actual input chars / 3 as the token estimate, a deliberately high one, x USD 0.30 per million, plus the call's maxTokens x USD 2.50 per million) and refuses the call with 503 if it would pass the budget; the budget resets at 00:00 UTC, and in the memory count a clock stepping backwards never resets it. So the worst case per day is the budget itself, **USD 0.48 for the whole production site**, whatever the mix of calls, while the shared table answers. The preview environment has its own table, so its own USD 0.48 a day on top; both share the monthly budget. Budget arithmetic (estimate, from the monthly cap of USD 20 before it was raised to USD 30; the daily budget was kept): December (20 - 10.262) x 0.75 / 15 days = 0.487; January 20 x 0.75 / 31 = 0.484; the smaller one, rounded down. Price source: https://aws.amazon.com/blogs/machine-learning/pair-nova-2-lite-with-claude-for-cost-optimized-document-processing/ (AWS blog); confirm on the Bedrock pricing page. After each answer the charge is refunded down to the real cost from the token counts Bedrock returns (`res.usage`); an answer without both counts keeps the full charge. A call that Bedrock refused without running it (any 4xx answer except 408 and 424, such as throttling, access denied or a validation error, or a refused HTTP/2 stream) gets its whole charge back, and a feedback gets its hold back for 5 minutes; a timeout, a broken connection or a 5xx keeps the charge, because the call may have run. Each interview holds the worst-case cost of its feedback call (`FEEDBACK_WORST_MICRO`, about USD 0.023) from the moment the interview is admitted (before its questions are written; released if no interview is delivered), so its feedback has room; the hold is released when the feedback is sent or after 20 minutes (`HOLD_MS`), and an interview whose hold does not fit is refused with 503 `daily_limit`. At most 8 interviews hold at one time for the whole site (`MAX_HOLDS`), so unused ones cannot take the day from scores and matches; the next one is refused with 503 `busy` and the page says to try again later. An interview stays valid for 60 minutes: a feedback without its hold (sent after the 20 minutes, or after 00:00 UTC, when the old day's holds end) is an ordinary charge, refused with 503 `feedback_daily_limit` only when the day has no room, and the page says so and keeps the questions and answers. A score or a match first checks that the remaining budget pays its whole worst-case sequence (a score: 3 votes x 3 attempts; a match: the extract and 3 finds, 3 attempts each) and is refused up front with 503 `daily_limit` otherwise, with no model call and no hourly slot used. An interview id whose feedback call was sent is refused with 409 `interview_used` until its expiry (in memory, pruned on expiry; another instance does not know it, and there a replay is an ordinary call: it needs one of the visitor's 3 calls of the hour and room in the budget). At the limit the page shows a card in the site language with the time of the reset in the visitor's time zone; the stored examples still open (no request). Counted once for all server instances (see "Shared counters"); each charge is an estimate until it is settled, so the budget action is still the last stop, hours late.
- Counters: a delivered score makes 7 DynamoDB writes and 1 read, about USD 0.0045 per 1,000 scores (USD 0.625 per million writes and 0.125 per million reads, N. Virginia examples of the AWS price page; confirm for the Region).
- Monthly numbers from real traffic: not yet measured.

## Repo layout

```
app/        Next.js page and the /api/score, /api/match, /api/interview and /api/jobs routes
lib/jobs/   job snapshot, CV reading and ranking
lib/score/  scoring module: constants, model call, code criteria, rate limit, daily budget, shared counters
lib/match/  job posting match: requirements, verification, percentage
lib/interview/  mock interview: questions, signature, call budget, feedback
rubric/     cv-score.yaml, the public rubric
fixtures/   seven invented Spanish CVs, five invented English CVs and their expected results (en-4 holds two real spelling errors: `accross` and the doubled word `shared shared`)
scripts/    guard-check and stability scripts
test/       unit tests (node --test)
e2e/        Playwright tests and PDF/DOCX test files
```

`amplify.jsonc` holds the Amplify build settings.

## Licence

MIT. See [`LICENSE`](LICENSE).
