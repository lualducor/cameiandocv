"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_BYTES, ReaderError, isValidCvFile, readCv } from "../lib/read-cv";
import { scoreCv, ScoreError } from "../lib/score-client";
import { SAMPLES } from "../lib/samples";
import type { ScoreResult } from "../lib/score-client";
import { useLang } from "../lib/lang";
import { postingText } from "../lib/jobs-client";
import type { Job } from "../lib/jobs-client";
import Header from "./Header";
import InterviewPanel from "./InterviewPanel";
import JobsPanel from "./JobsPanel";
import MatchPanel from "./MatchPanel";
import Result, { verdictOf } from "./Result";
import Start from "./Start";
import { Loading, ProblemCard } from "./StateCard";
import type { Problem } from "./StateCard";

type State =
  | { s: "empty" }
  | { s: "reading" }
  | { s: "scoring" }
  | { s: "result"; r: ScoreResult; stored?: boolean; cv?: string } // a stored example is chosen again from the interface language at every render
  | { s: "problem"; p: Problem; file?: File }; // file: what "Try again" sends again

export default function CvCoach() {
  const { lang, t } = useLang();
  const [st, setSt] = useState<State>({ s: "empty" });
  const [announce, setAnnounce] = useState("");
  const [pick, setPick] = useState<{ to: "match" | "interview"; text: string } | null>(null); // a new object on each click
  const heading = useRef<HTMLHeadingElement>(null);
  const scrollTo = useRef<string | null>(null);
  const latest = useRef(0); // number of the last upload, example or return to the start: an answer to an earlier one is ignored

  useEffect(() => {
    if (st.s === "result") heading.current?.focus();
    if (st.s === "empty" && scrollTo.current) {
      document.getElementById(scrollTo.current)?.scrollIntoView();
      scrollTo.current = null;
    }
  }, [st]);

  function showSample() {
    latest.current++;
    const r = SAMPLES[lang].result;
    setPick(null);
    setAnnounce(t.result.announce(r.total, verdictOf(r.total, t)));
    setSt({ s: "result", r, stored: true });
    window.scrollTo(0, 0);
  }

  function home(target?: string) {
    latest.current++;
    setPick(null);
    setAnnounce("");
    scrollTo.current = target ?? null;
    setSt({ s: "empty" });
    if (!target) window.scrollTo(0, 0);
  }

  function problem(p: Problem, file?: File) {
    setAnnounce("");
    setSt({ s: "problem", p, file });
  }

  async function run(f: File) {
    const n = ++latest.current;
    setPick(null);
    try {
      setAnnounce(t.states.announce.reading);
      setSt({ s: "reading" });
      const text = await readCv(f);
      if (n !== latest.current) return;
      setAnnounce(t.states.announce.scoring);
      setSt({ s: "scoring" });
      const r = await scoreCv(text);
      if (n !== latest.current) return;
      setAnnounce(t.result.announce(r.total, verdictOf(r.total, t)));
      setSt({ s: "result", r, cv: text });
      window.scrollTo(0, 0);
    } catch (e) {
      if (n !== latest.current) return;
      if (e instanceof ScoreError) {
        if (e.kind === "rate") problem({ kind: "rate", minutes: e.retryAfter === null ? null : Math.max(1, Math.ceil(e.retryAfter / 60)) });
        else if (e.kind === "server") problem({ kind: "server", msg: e.message, lang: e.lang }); // the same file would be refused again
        else if (e.kind !== "feedbackDaily") problem({ kind: e.kind }, f);
      } else if (e instanceof ReaderError) problem({ kind: "reader" }, f);
      else problem({ kind: "unreadable" });
    }
  }

  function onFile(f: File) {
    if (!isValidCvFile(f)) {
      const ext = /\.(pdf|docx)$/i.test(f.name);
      return problem({ kind: ext && f.size > MAX_BYTES ? "tooLarge" : "invalid" });
    }
    run(f);
  }

  const busy = st.s === "reading" || st.s === "scoring";
  const result = st.s === "result" ? st : null;
  const choose = (to: "match" | "interview", job: Job) => setPick({ to, text: postingText(job) });
  return (
    <>
      <div className="live" aria-live="polite" role="status">{announce}</div>
      <a className="skip" href="#main">{t.skip}</a>
      <div className="page">
        <Header lang={lang} t={t} onHome={() => home()} onMeasure={() => home("criteria")}>
          {result && (
            <>
              <button type="button" className="btn btn-secondary btn-sm no-print" onClick={() => window.print()}>{t.result.print}</button>
              <button type="button" className="btn btn-primary btn-sm no-print" onClick={() => home()}>{t.result.again}</button>
            </>
          )}
        </Header>
        <main id="main" tabIndex={-1}>
          {st.s === "empty" && <Start t={t} ui={lang} onSample={showSample} onFile={onFile} />}
          {busy && <Loading t={t} reading={st.s === "reading"} />}
          {st.s === "problem" && <ProblemCard what="score" p={st.p} t={t} onSample={showSample} onRetry={() => (st.file ? run(st.file) : home())} onFile={onFile} />}
          {result && <Result key={result.stored ? `sample-${lang}` : "live"} r={result.stored ? SAMPLES[lang].result : result.r} stored={result.stored} t={t} ui={lang} headingRef={heading} />}
          {result && <JobsPanel key={result.stored ? `jobs-sample-${lang}` : "jobs-live"} cv={result.stored ? SAMPLES[lang].cv : (result.cv ?? "")} stored={result.stored} t={t} ui={lang} onPick={choose} />}
          {result && <MatchPanel key={result.stored ? `match-sample-${lang}` : "match-live"} pick={pick?.to === "match" ? pick : null} cv={result.stored ? SAMPLES[lang].cv : (result.cv ?? "")} t={t} ui={lang} onAnnounce={setAnnounce} />}
          {result && <InterviewPanel key={result.stored ? "interview-sample" : "interview-live"} pick={pick?.to === "interview" ? pick : null} cv={result.stored ? SAMPLES[lang].cv : (result.cv ?? "")} t={t} ui={lang} onAnnounce={setAnnounce} />}
        </main>
        <footer className="foot">
          <span>{t.footer.left}</span>
          <span>{t.footer.right}</span>
        </footer>
      </div>
    </>
  );
}
