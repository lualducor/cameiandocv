![cameiando: a CV score from 0 to 100, a job posting match and a practice interview](docs/banner.png)

# cameiando

Four questions before you apply for a job, on one free page, in English and Spanish, with no account: How strong is my CV? Which jobs in Colombia fit it? Does it show what a posting asks for? What will they ask me?

Made for job seekers in Colombia. *Camello* is Colombian slang for a job; *IA* is Spanish for AI.

**Live:** https://cameiando.amplify.app · AWS "Amplify Your Ideas", `#daily-life-enhancement`

## Try it in one minute, with no CV

1. Press **See an example**: the stored score and corrections of an invented CV.
2. Press **Find jobs for this CV**: a live search in the dated list of real postings.
3. Press **See an example match** and **See an example interview**: stored results, with no request and no limit.

What is stored, plainly: the score is an answer of the app. The match was made by the model and then corrected by hand, because the model was too generous on one or two requirements. The interview was written by hand, not by the model.

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>reads the PDF or DOCX"] -- "text only" --> A["Next.js on AWS Amplify<br/>score, jobs, match, interview"]
  A -- "recognised emails and phones masked" --> N["Amazon Bedrock<br/>Nova 2 Lite"]
  A -- "same masked text" --> T["Amazon Bedrock<br/>Titan Text Embeddings V2"]
  A -- "limits and cost" --> D["Amazon DynamoDB"]
  A --> S["Job list<br/>file deployed with the app"]
```

| AWS service | Why |
|---|---|
| Amplify (Gen 3) | Hosts the static page and the four server routes, with a preview and a production environment |
| Bedrock, Nova 2 Lite | Reads the CV and must quote it; code drops a quote that is not in the text and adds up the points |
| Bedrock, Titan Text Embeddings V2 | Finds the postings closest in meaning to the CV |
| DynamoDB | One count of the limits and the daily cost for all server instances; no CV text and no visitor address |
| IAM | The app calls the models and the table with the role of its environment, so there is no model key to store |
| Budgets | At USD 30 of Bedrock a month, a policy denies the models to the app |

The model never decides alone. Format, sections and length are computed by code; spelling errors, match lines and interview quotes count only if the quoted words are really there. The rubric is public: [`rubric/cv-score.yaml`](rubric/cv-score.yaml). How each step works is in [docs/design.md](docs/design.md).

## Built with the AWS Agent Toolkit

The app was built with the skill `aws-amplify`, installed with `aws agent-toolkit add-skill --skill-name aws-amplify --agent claude-code`. This was recorded on 2026-12-15 at 08:42 (Bogotá), before the first commit at 13:38; the local path of the skill is left out:

```text
$ aws agent-toolkit list-installed-skills --region us-east-1
{ "skills": [ { "agent": "Claude Code", "name": "aws-amplify" } ] }
```

## Run it locally

You need Node 24 and npm.

```bash
npm ci
mkdir -p data && cp -n fixtures/jobs-invented.json data/snapshot.json
npm run dev
```

With AWS, set these before the last command:

```bash
export AWS_PROFILE=<your-profile>
export AWS_REGION=us-east-2
```

Open http://localhost:3000.

- **Without AWS**, the page, the stored examples and the job search work; a score, a match or an interview of your own answers with an error. The search then goes by words only, and the page says that the model did not grade the jobs.
- **Job list.** The real list is not in this repository. The second command copies 20 invented postings (`.example` links) in its place. Its date is 2026-12-24, so the page warns that it is old after a week. `data/` is ignored by git, but Amplify deploys `data/snapshot.json`.
- **Interview.** It needs `INTERVIEW_SECRET`, 32 bytes or more (any dummy value locally).
- **Limits** are counted in memory when `COUNTERS_TABLE` is not set. Other settings: [docs/design.md](docs/design.md#settings).

## Tests

```bash
npm test
npx playwright install chromium
npx playwright test
```

`npm test` runs the unit tests, with no network call. The browser tests build the app and run it on port 3100, with no call to a model. `npm run guard-check` and `npm run stability` check a running server; the second one [calls the paid model](docs/design.md#checks-against-a-running-server).

## Deploy on AWS Amplify

The app uses AWS Amplify Gen 3 (`amplify.jsonc`). The first deploy creates the app; the build runs `npm ci` and `npx @aws-amplifygen3/adapter-nextjs@1.1.1`.

```bash
aws amplifygen3 app get --app cameiando
aws amplifygen3 deploy --app cameiando --region us-east-2 --profile <your-profile>
aws amplifygen3 integration connect bedrock
```

The last command gives the app access to the model; run it with the inference profile ARN of the chosen model. Then set, for each environment:

- `INTERVIEW_SECRET`, as a secret of 32 bytes or more. Without it the interview fails with `502 secret` and the limits are counted per instance.
- `COUNTERS_TABLE`, a DynamoDB table with the string key `k`, the TTL attribute `exp` and on-demand billing. The app needs only `dynamodb:GetItem` and `dynamodb:UpdateItem` on it.

## Limits

Per visitor and hour: 3 scores, 3 matches, 1 new interview and 10 job searches, 3 of them graded by the model. For the whole site: 30 graded searches and USD 0.48 of model use a day. When the day is full, the stored examples still open. A CV has 200 to 30,000 characters of text, in Spanish or English.

- The score is not a fixed function of the text: a CV on the border between two levels can move a few points.
- The job list is dated, not live, and not every job in Colombia. The page shows its date and warns after 7 days.
- A posting is untrusted text. Most lines with a link, an email or a phone are left out of the job list, and emails and phones in a pasted posting are masked, but persuasive prose can still reach a match or an interview question.

## Privacy

- The file stays in the browser; only its text is sent. The app does not store or log CV text, postings or answers.
- Emails and phone numbers that the code recognises are masked before the model reads the text. Names and home addresses are not.
- The table holds counts under a keyed hash of the visitor's address, and random interview ids. Amplify keeps an access log for a sample of 5% of the production requests (address, country, browser, referring page) for 7 days, with no CV text.

The exact rules are in [docs/design.md](docs/design.md#privacy-and-limits).

## Cost

Free for the visitor. A full evening (score, job search, match, interview) costs about USD 0.025 in model use: an estimate from the tokens of one live run on 2026-12-23. The app stops at USD 0.48 a day, and the USD 30 monthly budget is the last stop, sometimes hours late. Hosting is on the free Amplify plan. The arithmetic is in [docs/design.md](docs/design.md#cost-to-run).

## Repo layout

```
app/        Next.js page and the /api/score, /api/match, /api/interview and /api/jobs routes
lib/jobs/   job snapshot, CV reading and ranking
lib/score/  scoring module: constants, model call, code criteria, rate limit, daily budget, shared counters
lib/match/  job posting match: requirements, verification, percentage
lib/interview/  mock interview: questions, signature, call budget, feedback
rubric/     cv-score.yaml, the public rubric
fixtures/   an invented job list, seven invented Spanish CVs, five invented English CVs and their expected results (en-4 holds two real spelling errors: `accross` and the doubled word `shared shared`)
scripts/    guard-check and stability scripts, and the builder of the job vectors
docs/       design notes and the banner
test/       unit tests (node --test)
e2e/        Playwright tests and PDF/DOCX test files
```

`amplify.jsonc` holds the Amplify build settings.

The CVs, people, employers and postings in `fixtures/` and in the examples are invented.

## Licence

MIT. See [`LICENSE`](LICENSE).
