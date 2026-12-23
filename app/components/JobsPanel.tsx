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
  | { s: "done"; r: JobsResult; old: boolean; stale: boolean }
  | { s: "rate"; minutes: number | null }
  | { s: "failed" }
  | { s: "example" };

const STALE_MS = 7 * 86_400_000; // a list older than this carries a warning
const bogotaDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
const longDate = (iso: string, ui: Lang) => {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(ui === "es" ? "es-CO" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });
};

async function fetchState(cv: string, role?: string): Promise<State> {
  try {
    const r = await searchJobs(cv, role);
    return { s: "done", r, old: r.date !== bogotaDay(Date.now()), stale: r.date < bogotaDay(Date.now() - STALE_MS) };
  } catch (e) {
    if (e instanceof ScoreError && e.kind === "rate") return { s: "rate", minutes: e.retryAfter === null ? null : Math.max(1, Math.ceil(e.retryAfter / 60)) };
    return { s: "failed" };
  }
}

export default function JobsPanel({ cv, stored, t, ui, onPick }: { cv: string; stored?: boolean; t: Dict; ui: Lang; onPick: (to: "match" | "interview", job: Job) => void }) {
  const j = t.jobs;
  const [st, setSt] = useState<State>(stored ? { s: "form" } : { s: "working" });
  const [role, setRole] = useState("");
  const [cvRole, setCvRole] = useState(""); // the role that searches with the whole CV
  const asked = useRef(false);

  // an uploaded CV is searched as soon as the score shows; focus and the page's live region are left alone
  useEffect(() => {
    if (stored || asked.current) return;
    asked.current = true;
    fetchState(cv).then((next) => show(next, true));
  }, [cv, stored]);

  function show(next: State, fromCv: boolean) {
    setSt(next);
    if (next.s !== "done" || !fromCv) return;
    setCvRole(next.r.remoteOnly ? "" : next.r.role); // after a remote-only list the same role is sent as a typed one, which lifts that rule
    setRole((typed) => typed || next.r.role); // what the visitor wrote meanwhile stays
  }

  // an empty box, or the role read from the CV, searches with the whole CV
  async function search() {
    const typed = role.trim();
    const other = typed.length > 1 && typed !== cvRole ? typed : undefined;
    setSt({ s: "working" });
    show(await fetchState(cv, other), other === undefined);
  }

  const done = st.s === "done" ? st : null;
  const jobs = done?.r.jobs;
  const noRole = done?.r.role === "";
  const status = st.s === "working" ? j.working : !jobs ? "" : done?.r.remoteOnly ? `${j.found(jobs.length)} ${j.remoteOnly}` : jobs.length ? j.found(jobs.length) : j.none;
  return (
    <section className="match" aria-labelledby="jobs-title">
      <h2 id="jobs-title">{done && !done.old ? j.title : j.titleOld}</h2>
      <p className="sec">{done ? `${j.lead(longDate(done.r.date, ui))} ${done.r.graded ? j.byModel : j.byCode}` : j.intro}</p>
      {done?.stale && <p>{j.stale(longDate(done.r.date, ui))}</p>}
      <p className="small" aria-live="polite">{status}</p>
      <form className="match-form" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <label htmlFor="job-role">{j.question}</label>
        {noRole && <span id="job-role-hint" className="small">{j.questionHint}</span>}
        <input id="job-role" type="text" maxLength={80} value={role} aria-describedby={noRole ? "job-role-hint" : undefined} onChange={(e) => setRole(e.target.value)} />
        <div className="actions sm">
          <button type="submit" className="btn btn-primary" disabled={st.s === "working" || role.trim().length === 1}>{role.trim() ? j.search : j.find}</button>
          {st.s === "form" && <button type="button" className="btn btn-secondary" onClick={() => setSt({ s: "example" })}>{j.example}</button>}
        </div>
      </form>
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
      {st.s === "rate" && <p>{j.rate(st.minutes)}</p>}
      {st.s === "failed" && (
        <>
          <p>{j.unavailable}</p>
          <div className="actions sm"><button type="button" className="btn btn-secondary" onClick={search}>{j.retry}</button></div>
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
