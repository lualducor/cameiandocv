"use client";

import { useEffect, useRef, useState } from "react";
import { searchJobs } from "../lib/jobs-client";
import type { Job, JobsResult } from "../lib/jobs-client";
import { SAMPLE_JOBS } from "../lib/sample-jobs";
import { ScoreError } from "../lib/score-client";
import type { Dict, Lang } from "../lib/i18n";

type State =
  | { s: "form" } // sample CV: nothing is requested until asked
  | { s: "working" }
  | { s: "done"; r: JobsResult; old: boolean }
  | { s: "rate"; minutes: number | null }
  | { s: "failed" }
  | { s: "example" };

const bogotaDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const longDate = (iso: string, ui: Lang) => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(ui === "es" ? "es-CO" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });
};

async function fetchState(cv: string, role?: string): Promise<State> {
  try {
    const r = await searchJobs(cv, role);
    return { s: "done", r, old: r.date !== bogotaDay(Date.now()) };
  } catch (e) {
    if (e instanceof ScoreError && e.kind === "rate") return { s: "rate", minutes: e.retryAfter === null ? null : Math.max(1, Math.ceil(e.retryAfter / 60)) };
    return { s: "failed" };
  }
}

export default function JobsPanel({ cv, stored, t, ui, onPick }: { cv: string; stored?: boolean; t: Dict; ui: Lang; onPick: (to: "match" | "interview", job: Job) => void }) {
  const j = t.jobs;
  const [st, setSt] = useState<State>(stored ? { s: "form" } : { s: "working" });
  const [role, setRole] = useState("");
  const asked = useRef(false);

  // an uploaded CV is searched as soon as the score shows; focus and the page's live region are left alone
  useEffect(() => {
    if (stored || asked.current) return;
    asked.current = true;
    fetchState(cv).then(setSt);
  }, [cv, stored]);

  async function search(answer?: string) {
    setSt({ s: "working" });
    setSt(await fetchState(cv, answer));
  }

  const done = st.s === "done" ? st : null;
  const jobs = done?.r.kind === "jobs" ? done.r.jobs : null;
  const asking = done?.r.kind === "question";
  const abroad = done?.r.kind === "question" && done.r.abroad;
  const question = abroad ? j.abroad : j.question;
  const status = st.s === "working" ? j.working : asking ? question : jobs ? (jobs.length ? j.found(jobs.length) : j.none) : "";
  return (
    <section className="match" aria-labelledby="jobs-title">
      <h2 id="jobs-title">{done && !done.old ? j.title : j.titleOld}</h2>
      <p className="sec">{done ? j.lead(longDate(done.r.date, ui)) : j.intro}</p>
      <p className="small" aria-live="polite">{status}</p>
      {st.s === "form" && (
        <div className="actions sm">
          <button type="button" className="btn btn-primary" onClick={() => search()}>{j.find}</button>
          <button type="button" className="btn btn-secondary" onClick={() => setSt({ s: "example" })}>{j.example}</button>
        </div>
      )}
      {jobs && jobs.length > 0 && (
        <ol className="jobs">
          {jobs.map((job) => (
            <li key={job.id} className="card">
              <h3>{job.title}</h3>
              <span className="sec">{[job.employer, job.location].filter(Boolean).join(" · ")}</span>
              <span className="small">{j.seen(longDate(job.last_seen_at, ui))}</span>
              <div className="actions sm">
                <button type="button" className="btn btn-secondary btn-sm" aria-label={j.matchFor(job.title)} onClick={() => onPick("match", job)}>{j.match}</button>
                <button type="button" className="btn btn-secondary btn-sm" aria-label={j.interviewFor(job.title)} onClick={() => onPick("interview", job)}>{j.interview}</button>
                <a href={job.url} target="_blank" rel="noopener noreferrer" aria-label={j.openFor(job.title)}>{j.open}</a>
              </div>
            </li>
          ))}
        </ol>
      )}
      {(asking || jobs?.length === 0) && (
        <form className="match-form" onSubmit={(e) => { e.preventDefault(); if (role.trim().length >= 2) search(role.trim()); }}>
          <label htmlFor="job-role" className={abroad ? "sr" : undefined}>{question}</label>{/* the status line already shows it */}
          {asking && !abroad && <span id="job-role-hint" className="small">{j.questionHint}</span>}
          <input id="job-role" type="text" maxLength={80} value={role} aria-describedby={asking && !abroad ? "job-role-hint" : undefined} onChange={(e) => setRole(e.target.value)} />
          <div className="actions sm">
            <button type="submit" className="btn btn-primary" disabled={role.trim().length < 2}>{j.search}</button>
          </div>
        </form>
      )}
      {st.s === "rate" && <p>{j.rate(st.minutes)}</p>}
      {st.s === "failed" && (
        <>
          <p>{j.unavailable}</p>
          <div className="actions sm"><button type="button" className="btn btn-secondary" onClick={() => search(role.trim().length >= 2 ? role.trim() : undefined)}>{j.retry}</button></div>
        </>
      )}
      {st.s === "example" && (
        <>
          <p className="small">{j.stored}</p>
          <ol className="jobs">
            {SAMPLE_JOBS[ui].map((job) => (
              <li key={job.title} className="card">
                <h3>{job.title}</h3>
                <span className="sec">{job.employer} · {job.location}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
