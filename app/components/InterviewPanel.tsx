"use client";

import { useEffect, useRef, useState } from "react";
import { getFeedback, startInterview } from "../lib/interview-client";
import type { FeedbackItem, IQuestion, Interview } from "../lib/interview-client";
import { INTERVIEW_SAMPLES } from "../lib/sample-interview";
import { ScoreError } from "../lib/score-client";
import { DICT } from "../lib/i18n";
import type { Dict, Lang } from "../lib/i18n";
import { ProblemCard } from "./StateCard";
import type { Problem } from "./StateCard";

const MAX_ANSWER_CHARS = 1500; // the route's cap
const MAX_POSTING_CHARS = 30000; // the route's MAX_CHARS
const TOTAL = 5;
const HOLD_MS = 20 * 60_000; // the route's: how long other interviews keep the places
const SHOW_CHARS = 300; // display only: the server already checked the whole quote
const shown = (q: string) => (q.length > SHOW_CHARS ? `${q.slice(0, SHOW_CHARS).trimEnd()}…` : q);

type Phase = "form" | "starting" | "asking" | "reading" | "done" | "nofeedback";

function toProblem(e: unknown, t: Dict, ui: Lang, exp = 0): Problem {
  if (!(e instanceof ScoreError)) return { kind: "unavailable" };
  if (e.kind === "rate") {
    const minutes = e.retryAfter === null ? null : Math.max(1, Math.ceil(e.retryAfter / 60));
    return { kind: "rate", minutes, again: exp - Date.now() > (minutes ?? 60) * 60_000 };
  }
  if (e.kind === "server") return { kind: "server", msg: e.message, lang: e.lang };
  if (e.kind === "language") return { kind: "server", msg: t.match.langError, lang: ui };
  if (e.kind === "feedbackDaily") return { kind: e.kind, again: exp - Date.now() > HOLD_MS };
  return { kind: e.kind };
}

function Question({ q, t }: { q: IQuestion; t: Dict }) {
  const i = t.interview;
  return (
    <>
      <span className="small mono">{i.questionOf(q.n, TOTAL)} · {i.types[q.type]}</span>
      <span className="chat-q">{q.question}</span>
      {q.type === "star" && <span className="small">{i.starNote}</span>}
    </>
  );
}

function Feedback({ items, qs, answers, t, lang, headingRef }: { items: FeedbackItem[]; qs: IQuestion[]; answers: string[]; t: Dict; lang: Lang; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const i = t.interview;
  return (
    <section className="card match-result" aria-labelledby="int-fb" lang={lang}>
      <h3 id="int-fb" ref={headingRef} tabIndex={-1}>{i.feedbackTitle}</h3>
      <ol className="fixlist">
        {items.map((it, k) => (
          <li key={it.n} className="match-item">
            <span className="small mono">{i.questionOf(it.n, TOTAL)} · {i.types[it.type]}</span>
            <span className="chat-q">{qs[k].question}</span>
            {it.quote !== null ? (
              <>
                <span className="small">{i.quote}</span>
                <blockquote className="quote">{shown(it.quote)}</blockquote>
                <span><strong>{i.strength}.</strong> {it.strength}</span>
                <span><strong>{i.improve}.</strong> {it.improve}</span>
              </>
            ) : (
              <span className="small">{it.note}</span>
            )}
            {it.star && (
              <dl className="star-parts" aria-label="STAR">
                {(["situation", "task", "action", "result"] as const).map((p) => (
                  <div key={p}>
                    <dt>{i.parts[p]}</dt>
                    <dd>{it.star![p] === null ? <em>{i.notFound[p]}</em> : <>{i.said} <span className="quote">{shown(it.star![p]!)}</span></>}</dd>
                  </div>
                ))}
              </dl>
            )}
            <span className="small">{i.you}: {answers[k]}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function InterviewPanel({ cv, t, ui, onAnnounce, pick }: { cv: string; t: Dict; ui: Lang; onAnnounce: (s: string) => void; pick?: { text: string } | null }) {
  const i = t.interview;
  const [phase, setPhase] = useState<Phase>("form");
  const [posting, setPosting] = useState("");
  const [iv, setIv] = useState<Interview | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [stored, setStored] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // The interview keeps the language it started in: a later change of the site language changes the page chrome only.
  const [startLang, setStartLang] = useState<Lang>(ui);
  const [startCv, setStartCv] = useState(cv); // the signature covers the CV: call 2 sends the same text as call 1, whatever the site language does to the stored sample
  const [startPosting, setStartPosting] = useState(""); // and the posting: a job card may change the box during an interview
  const box = useRef<HTMLTextAreaElement>(null);
  const current = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const live = stored ? ui : startLang;
  const ti = DICT[live]; // labels of the questions, the STAR note and the feedback, in the interview language
  // a stored example is chosen again from the interface language at every render
  const sample = stored ? INTERVIEW_SAMPLES[ui] : null;
  const qs: IQuestion[] = sample ? sample.qa.map((x, k) => ({ n: k + 1, type: x.type, question: x.question })) : (iv?.questions ?? []);
  const given = sample ? sample.qa.map((x) => x.answer) : answers;
  const shownItems = sample ? sample.items : items;

  useEffect(() => {
    if (phase === "asking") {
      box.current?.focus({ preventScroll: true });
      current.current?.scrollIntoView(); // the question, then the box: a phone's keyboard leaves room for little more
    }
    if (phase === "done") heading.current?.focus();
    if (phase === "starting" || phase === "reading") { // the button that was pressed is gone
      status.current?.focus({ preventScroll: true });
      status.current?.scrollIntoView({ block: "center" });
    }
  }, [phase, answers.length]);

  const unsaved = answers.length > 0 && phase !== "done";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; }; // returnValue: Chrome before 119
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function reset() {
    setPhase("form"); setIv(null); setAnswers([]); setDraft(""); setItems([]); setStored(false); setProblem(null);
  }

  function restart() {
    reset();
    title.current?.focus();
  }

  function showExample() {
    reset();
    setStored(true);
    setPhase("done");
    onAnnounce(i.announceDone);
  }

  const title = useRef<HTMLHeadingElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  // a job card fills the box of the next interview; a running one, and real feedback, stay on screen
  const [taken, setTaken] = useState(pick);
  if (pick !== taken) {
    setTaken(pick);
    if (pick) {
      setPosting(pick.text);
      if (phase === "done" && stored) reset();
    }
  }
  const focused = useRef(pick);
  useEffect(() => {
    if (pick && pick !== focused.current) title.current?.focus();
    focused.current = pick;
  }, [pick]);

  async function start() {
    setProblem(null);
    onAnnounce(i.announceWorking);
    setPhase("starting");
    try {
      setStartLang(ui);
      setStartCv(cv);
      setStartPosting(posting);
      setIv(await startInterview(cv, posting, ui));
      setAnswers([]);
      setDraft("");
      setPhase("asking");
    } catch (e) {
      onAnnounce("");
      setProblem(toProblem(e, t, ui));
      setPhase("form");
    }
  }

  function send() {
    if (!draft.trim()) return;
    const all = [...answers, draft];
    setAnswers(all);
    setDraft("");
    if (all.length === TOTAL) feedback(all);
  }

  async function feedback(all: string[]) {
    if (!iv) return;
    setProblem(null);
    onAnnounce(i.announceReading);
    setPhase("reading");
    try {
      setItems(await getFeedback(startCv, startPosting, startLang, iv, all));
      onAnnounce(i.announceDone);
      setPhase("done");
    } catch (e) {
      onAnnounce("");
      setProblem(toProblem(e, t, ui, iv.exp));
      setPhase("nofeedback"); // the questions and answers stay on the page
    }
  }

  // "server" is the route's own refusal of this text (a short posting) or of these answers (used, expired, feedback_unavailable): the same would be refused again
  const retry = problem?.kind === "server" ? undefined : () => { if (phase === "nofeedback") feedback(answers); else start(); };
  const busy = phase === "starting" || phase === "reading";
  const asking = phase === "asking" && iv ? iv.questions[answers.length] : null;
  const transcript = phase === "form" || phase === "starting" ? [] : qs.slice(0, phase === "asking" ? answers.length : TOTAL);
  return (
    <section className="match" aria-labelledby="int-title">
      <h2 id="int-title" ref={title} tabIndex={-1}>{i.title}</h2>
      <p className="sec">{i.lead}</p>
      {phase === "form" && (
        <form onSubmit={(e) => { e.preventDefault(); start(); }} className="match-form">
          <label htmlFor="int-posting">{i.postingLabel}</label>
          <textarea id="int-posting" rows={4} maxLength={MAX_POSTING_CHARS} value={posting} aria-describedby="int-posting-hint" onChange={(e) => setPosting(e.target.value)} />
          <span id="int-posting-hint" className="small">{i.postingHint}</span>
          <div className="actions sm">
            <button type="submit" className="btn btn-primary">{i.start}</button>
            <button type="button" className="btn btn-secondary" onClick={showExample}>{i.example}</button>
          </div>
        </form>
      )}
      {transcript.length > 0 && phase !== "done" && (
        <div role="log" aria-label={i.list}>
          <ol className="chat">
            {transcript.map((q, k) => (
              <li key={q.n} className="chat-turn" lang={live}>
                <Question q={q} t={ti} />
                <span className="small">{ti.interview.you}</span>
                <span className="chat-a">{given[k]}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {busy && <p ref={status} tabIndex={-1} className="small" role="status">{phase === "starting" ? i.working : i.reading}</p>}
      {asking && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="match-form" aria-labelledby="int-current">
          <div id="int-current" ref={current} className="chat-turn" lang={live} role="log" aria-label={i.interviewer}>
            <Question q={asking} t={ti} />
          </div>
          <label htmlFor="int-answer">{i.answerLabel}</label>
          <textarea id="int-answer" ref={box} rows={6} maxLength={MAX_ANSWER_CHARS} value={draft} aria-describedby="int-count" onChange={(e) => setDraft(e.target.value)} />
          <span id="int-count" className="small mono">{i.counter(draft.length, MAX_ANSWER_CHARS)}</span>
          <div className="actions sm">
            <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>{asking.n === TOTAL ? i.sendLast : i.send}</button>
          </div>
        </form>
      )}
      {problem && <ProblemCard what="interview" heading="h2" p={problem} example={phase === "nofeedback" ? i.exampleLoses : undefined} t={t} onSample={showExample} onRetry={retry} onFile={() => {}} />}
      {phase === "nofeedback" && <div className="actions sm"><button type="button" className="btn btn-secondary" onClick={restart}>{i.restart}</button></div>}
      {phase === "done" && <Feedback items={shownItems} qs={qs} answers={given} t={ti} lang={live} headingRef={heading} />}
      {phase === "done" && stored && <span className="small">{i.stored}</span>}
      {phase === "done" && <div className="actions sm"><button type="button" className="btn btn-secondary" onClick={restart}>{i.restart}</button></div>}
    </section>
  );
}
