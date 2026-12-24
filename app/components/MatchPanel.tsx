"use client";

import { useEffect, useRef, useState } from "react";
import { matchPosting } from "../lib/match-client";
import type { MatchResult } from "../lib/match-client";
import { MATCH_SAMPLES } from "../lib/samples";
import { ScoreError } from "../lib/score-client";
import type { Dict, Lang } from "../lib/i18n";
import { ProblemCard } from "./StateCard";
import type { Problem } from "./StateCard";

const MAX_POSTING_CHARS = 30000; // the route's MAX_CHARS

type State =
  | { s: "form" }
  | { s: "working" }
  | { s: "result"; r: MatchResult; stored?: boolean } // the stored example is chosen again from the interface language at every render
  | { s: "problem"; p: Problem };

function Card({ r, stored, t, ui, headingRef }: { r: MatchResult; stored?: boolean; t: Dict; ui: Lang; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const m = t.match;
  const kind = (k: "required" | "nice") => <span className="mono small">{m.kind[k]}</span>;
  return (
    <section className="card match-result" aria-labelledby="match-h">
      {r.percent === null ? (
        <h3 id="match-h" ref={headingRef} tabIndex={-1}>{m.none}</h3>
      ) : (
        <>
          <h3 id="match-h" ref={headingRef} tabIndex={-1}>{m.resultTitle(r.percent)}</h3>
          <p className="sec">{m.summary(r.met.length, r.met.length + r.missing.length)}</p>
          <div className="match-bar" role="img" aria-label={m.resultTitle(r.percent)}><span style={{ width: `${r.percent}%` }} /></div>
          {r.met.length > 0 && (
            <section aria-labelledby="match-met">
              <h4 id="match-met">{m.found}</h4>
              <ul className="fixlist">
                {r.met.map((x, i) => (
                  <li key={i} className="match-item">
                    <span>{x.requirement} {kind(x.kind)}</span>
                    <span className="quote">{x.cvLine}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {r.missing.length > 0 && (
            <>
              <section aria-labelledby="match-missing">
                <h4 id="match-missing">{m.notFound}</h4>
                <ul className="fixlist">
                  {r.missing.map((x, i) => <li key={i} className="match-item"><span>{x.requirement} {kind(x.kind)}</span></li>)}
                </ul>
              </section>
              <section aria-labelledby="match-fixes">
                <h4 id="match-fixes">{m.fixes}</h4>
                <ul className="fixlist" lang={r.lang}>
                  {r.fixes.map((f, i) => <li key={i} className="match-item"><span>{f}</span></li>)}
                </ul>
              </section>
            </>
          )}
          {r.lang !== ui && <p className="small lang-note">{m.langNote(r.lang)}</p>}
        </>
      )}
      {stored && <span className="small">{m.stored}</span>}
    </section>
  );
}

export default function MatchPanel({ cv, t, ui, onAnnounce, pick }: { cv: string; t: Dict; ui: Lang; onAnnounce: (s: string) => void; pick?: { text: string } | null }) {
  const [st, setSt] = useState<State>({ s: "form" });
  const [posting, setPosting] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const m = t.match;
  const title = useRef<HTMLHeadingElement>(null);
  // a job card fills the box and drops the earlier result, which belongs to another posting; ignored while a match runs
  const [taken, setTaken] = useState(pick);
  if (pick !== taken) {
    setTaken(pick);
    if (pick && st.s !== "working") {
      setPosting(pick.text);
      setSt({ s: "form" });
    }
  }
  const focused = useRef(pick);
  useEffect(() => {
    if (pick && pick !== focused.current) title.current?.focus();
    focused.current = pick;
  }, [pick]);

  useEffect(() => {
    if (st.s === "result") heading.current?.focus();
  }, [st]);

  function showExample() {
    onAnnounce(m.announceDone(MATCH_SAMPLES[ui].result.percent));
    setSt({ s: "result", r: MATCH_SAMPLES[ui].result, stored: true });
  }

  const busy = st.s === "working";
  async function run() {
    if (busy) return;
    if (!posting.trim()) return setSt({ s: "form" }); // "Try again" with an emptied box
    onAnnounce(m.announceWorking);
    setSt({ s: "working" });
    try {
      const r = await matchPosting(cv, posting);
      onAnnounce(m.announceDone(r.percent));
      setSt({ s: "result", r });
    } catch (e) {
      onAnnounce("");
      if (!(e instanceof ScoreError)) return setSt({ s: "problem", p: { kind: "unavailable" } });
      if (e.kind === "rate") setSt({ s: "problem", p: { kind: "rate", minutes: e.retryAfter === null ? null : Math.max(1, Math.ceil(e.retryAfter / 60)) } });
      else if (e.kind === "server") setSt({ s: "problem", p: { kind: "server", msg: e.message, lang: e.lang } });
      else if (e.kind === "language") setSt({ s: "problem", p: { kind: "server", msg: m.langError, lang: ui } });
      else if (e.kind !== "feedbackDaily") setSt({ s: "problem", p: { kind: e.kind } });
    }
  }

  return (
    <section className="match" aria-labelledby="match-title">
      <h2 id="match-title" ref={title} tabIndex={-1}>{m.title}</h2>
      <p className="sec">{m.lead}</p>
      <form onSubmit={(e) => { e.preventDefault(); run(); }} className="match-form">
        <label htmlFor="posting">{m.label}</label>
        <textarea id="posting" rows={8} maxLength={MAX_POSTING_CHARS} value={posting} placeholder={m.placeholder} disabled={busy} onChange={(e) => setPosting(e.target.value)} />
        <div className="actions sm">
          <button ref={go} type="submit" className="btn btn-primary" disabled={!posting.trim()} aria-disabled={busy} aria-busy={busy}>{m.button}</button>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={showExample}>{m.example}</button>
        </div>
      </form>
      {busy && <p className="small" role="status">{m.working}</p>}
      {st.s === "problem" && <ProblemCard what="match" heading="h2" p={st.p} t={t} onSample={showExample} onRetry={st.p.kind === "server" ? undefined : () => { go.current?.focus(); run(); }} onFile={() => {}} />}
      {st.s === "result" && <Card key={st.stored ? `sample-${ui}` : "live"} r={st.stored ? MATCH_SAMPLES[ui].result : st.r} stored={st.stored} t={t} ui={ui} headingRef={heading} />}
    </section>
  );
}
