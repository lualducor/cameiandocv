"use client";

import { useEffect, useRef, useState } from "react";
import type { Dict } from "../lib/i18n";
import UploadButton from "./UploadButton";

export type Problem =
  | { kind: "rate"; minutes: number | null; again?: boolean } // again: the interview is still valid when the wait is over
  | { kind: "feedbackDaily"; again: boolean } // again: the interview is still valid when a place may be free
  | { kind: "daily" | "crowded" | "busy" | "unavailable" | "network" | "reader" | "tooLarge" | "unreadable" | "invalid" | "language" }
  | { kind: "server"; msg: string; lang?: string | null }; // lang: language of msg, when the server said

const ICON: Record<string, React.ReactNode> = {
  rate: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  daily: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  feedbackDaily: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  crowded: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  busy: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  unavailable: <><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" /><path d="M4 4l16 16" /></>,
  network: <><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" /><path d="M4 4l16 16" /></>,
  reader: <><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z" /><path d="M4 4l16 16" /></>,
  tooLarge: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M13 12v4M13 18.5v.01" /></>,
  unreadable: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M10.5 13l4 4M14.5 13l-4 4" /></>,
  language: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M9.5 14h5M9.5 17h3" /></>,
  invalid: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /><path d="M13 12v4M13 18.5v.01" /></>,
  server: <><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.01" /></>,
};

const SLOW_AFTER_MS = 15_000;
const DAY_MS = 86_400_000;

export function Loading({ t, reading }: { t: Dict; reading: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []); // the button that started this is gone
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (reading) return;
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, [reading]);
  const steps = [
    { text: t.states.loading.read, mark: reading ? "→" : "✓", on: reading, done: !reading },
    { text: t.states.loading.score, mark: reading ? "·" : "→", on: !reading, done: false },
  ];
  return (
    <div className="state-card" aria-busy="true">
      <h1 ref={title} tabIndex={-1}>{t.states.loading.title}</h1>
      <ol className="load-steps">
        {steps.map((s) => (
          <li key={s.text} className={s.on ? "on" : s.done ? "ok" : "wait"}>
            <span className="mono mk" aria-hidden="true">{s.mark}</span>
            <span>{s.text}</span>
          </li>
        ))}
      </ol>
      <span className="small">{t.states.loading.note}</span>
      {slow && <span className="small">{t.states.loading.slow}</span>}
    </div>
  );
}

/** `what`: the limit a 429 is about. `onRetry`: left out when trying again cannot work. `example`: the label of the button that opens the stored example. */
export function ProblemCard({ p, what, example, t, onSample, onRetry, onFile, heading: H = "h1" }: { p: Problem; what: "score" | "match" | "interview"; example?: string; t: Dict; onSample: () => void; onRetry?: () => void; onFile: (f: File) => void; heading?: "h1" | "h2" }) {
  const s = t.states;
  const card = useRef<HTMLDivElement>(null), title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const writing = document.activeElement;
    if (writing?.matches("textarea, input[type=text]")) {
      writing.scrollIntoView({ block: "nearest" }); // in another section, which this card may have pushed down; the alert is still announced
      return; // never the call's value: Chrome gives a Promise, and React would call it as the clean-up
    }
    title.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: "nearest" }); // the whole card, with its buttons
  }, [p]);
  const [reset] = useState(() => (Math.floor(Date.now() / DAY_MS) + 1) * DAY_MS); // the day of the budget begins at 00:00 UTC
  const wait = p.kind === "rate" && p.again ? (p.minutes ?? 60) * 60_000 : 0; // the same answers can go again, but not before
  const [waiting, setWaiting] = useState(wait > 0);
  useEffect(() => {
    if (!wait) return;
    const end = Date.now() + wait;
    const id = setInterval(() => { if (Date.now() >= end) setWaiting(false); }, 1000); // one long timer would stop while the computer sleeps
    return () => clearInterval(id);
  }, [wait]);
  const head = p.kind === "rate" ? s.rate.title[what] : p.kind === "server" ? s.server.title : s[p.kind].title;
  const body = p.kind === "rate" ? (wait && !waiting ? s.rate.now : s.rate.body(p.minutes)) : p.kind === "server" ? p.msg : p.kind === "feedbackDaily" ? s.feedbackDaily.body(p.again) : p.kind === "daily" ? s.daily.body(new Date(reset).toLocaleDateString(t.htmlLang, { weekday: "long" }), new Date(reset).toLocaleTimeString(t.htmlLang, { hour: "numeric", minute: "2-digit" })) : s[p.kind].body;
  const pick = p.kind === "tooLarge" || p.kind === "unreadable" || p.kind === "invalid" || p.kind === "language";
  return (
    <div ref={card} className="state-card" role="alert">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{ICON[p.kind]}</svg>
      <H ref={title} tabIndex={-1}>{head}</H>
      <p className="sec" lang={p.kind === "server" ? (p.lang ?? "es") : undefined}>{body}</p>
      <div className="actions sm">
        {p.kind === "daily" || ((p.kind === "rate" || p.kind === "feedbackDaily") && !p.again) ? (
          <button type="button" className="btn btn-primary" onClick={onSample}>{example ?? s.example}</button>
        ) : (
          <>
            {pick ? <UploadButton primary onFile={onFile}>{s.another}</UploadButton> : onRetry && <button type="button" className="btn btn-primary" disabled={waiting} onClick={onRetry}>{s.retry}</button>}
            <button type="button" className="btn btn-secondary" onClick={onSample}>{example ?? s.example}</button>
          </>
        )}
      </div>
    </div>
  );
}
