"use client";

import { useMemo, useState } from "react";
import { parseFix } from "../lib/fix";
import type { ParsedFix } from "../lib/fix";
import type { Dict, Lang } from "../lib/i18n";
import type { Criterion, ScoreResult } from "../lib/score-client";
import Marked from "./Marked";
import ScoreBar from "./ScoreBar";

export const verdictOf = (total: number, t: Dict) => (total >= 80 ? t.result.verdict.ready : total >= 60 ? t.result.verdict.good : t.result.verdict.work);

type Level = "full" | "good" | "mid" | "low";
const levelOf = (c: Criterion): Level => (c.points >= c.max ? "full" : c.points / c.max >= 0.8 ? "good" : c.points / c.max >= 0.5 ? "mid" : "low");
const gain = (c: Criterion) => c.max - c.points;

type Item = { key: string; fix: ParsedFix };

function FixItem({ item, checked, onChange }: { item: Item; checked: boolean; onChange: (v: boolean) => void }) {
  const f = item.fix;
  return (
    <li>
      <label className={`fix${checked ? " done" : ""}`}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="fix-body">
          {f.kind === "diff" && <span className="quote"><Marked parts={f.parts} /></span>}
          {f.kind === "quote" && (
            <>
              <span className="quote">{f.sentence}</span>
              <span className="fix-note">{f.note}</span>
            </>
          )}
          {f.kind === "plain" && <span>{f.text}</span>}
        </span>
      </label>
    </li>
  );
}

export default function Result({ r, stored, t, ui, headingRef }: { r: ScoreResult; stored?: boolean; t: Dict; ui: Lang; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const rows = useMemo(
    () =>
      [...r.criteria]
        .sort((a, b) => gain(b) - gain(a))
        .map((c) => ({ c, level: levelOf(c), items: c.fixes.flatMap((f, i): Item[] => { const p = parseFix(f); return p ? [{ key: `${c.id}:${i}`, fix: p }] : []; }) })),
    [r],
  );
  const total = rows.reduce((n, x) => n + x.items.length, 0);
  const count = rows.reduce((n, x) => n + x.items.filter((i) => done[i.key]).length, 0);
  const work = rows.filter((x) => x.level === "mid" || x.level === "low");
  const fine = rows.filter((x) => x.level === "full" || x.level === "good");
  const nameOf = (c: Criterion) => t.measure.rows.find((m) => m.id === c.id)?.name ?? c.name; // in the interface language; the answer's names follow the CV
  const tick = (k: string) => (v: boolean) => setDone((d) => ({ ...d, [k]: v }));

  return (
    <div className="result">
      <aside className="summary">
        <div className="score-head">
          <h1 ref={headingRef} tabIndex={-1}>
            {t.result.score}<span className="sr">: {r.total} {t.result.outOf}</span>
          </h1>
          <div className="score-num" aria-hidden="true">
            <span className="big">{r.total}</span>
            <span className="mono of">{t.result.outOf}</span>
          </div>
          <span className="verdict">{verdictOf(r.total, t)}</span>
        </div>
        <nav className="actions sm no-print" aria-label={t.result.next}>
          <a className="btn btn-secondary btn-sm" href="#jobs-title">{t.result.nextJobs}</a>
          <a className="btn btn-secondary btn-sm" href="#match-title">{t.match.title}</a>
          <a className="btn btn-secondary btn-sm" href="#int-title">{t.interview.title}</a>
        </nav>
        <div className="stack gap8">
          <ScoreBar large items={r.criteria} label={`${r.total} / 100`} />
          <span className="small">{t.result.barNote}</span>
        </div>
        <ul className="levels" aria-label={t.result.criteriaList}>
          {rows.map(({ c, level }) => (
            <li key={c.id}>
              <a href={`#c-${c.id}`}>
                <span>{nameOf(c)}</span>
                <span className="lv"><span className={`lw lw-${level}`}>{t.result.level[level]}</span><span className="mono pts">{c.points}/{c.max}</span></span>
              </a>
            </li>
          ))}
        </ul>
        {stored && <span className="small">{t.result.stored}</span>}
      </aside>

      <section className="fixes-col" aria-labelledby="fixes-h">
        <div className="fixes-head">
          <h2 id="fixes-h">{t.result.corrections}</h2>
          <span className="mono count" aria-live="polite">{t.result.done(count, total)}</span>
        </div>
        <p className="sec lead-sm">{t.result.lead}</p>
        {r.lang !== ui && <p className="small lang-note">{t.result.langNote(r.lang)}</p>}
        {work.map(({ c, items }) => (
          <section key={c.id} id={`c-${c.id}`} className="card" data-criterion={c.id}>
            <div className="card-head">
              <h3>{nameOf(c)}</h3>
              <span className="sec"><span className="mono ink">{c.points}/{c.max}</span> · {t.result.gain(gain(c))}</span>
            </div>
            <p className="sec card-sum" lang={r.lang}>{c.summary}</p>
            {items.length > 0 && <ul className="fixlist" lang={r.lang}>{items.map((i) => <FixItem key={i.key} item={i} checked={!!done[i.key]} onChange={tick(i.key)} />)}</ul>}
          </section>
        ))}
        {fine.length > 0 && (
          <section className="fine" aria-labelledby="fine-h">
            <h3 id="fine-h">{t.result.fine}</h3>
            {fine.map(({ c, items }) => (
              <div key={c.id} id={`c-${c.id}`} className="fine-row" data-criterion={c.id}>
                <div className="fine-line"><span>{nameOf(c)}</span><span className="mono nowrap">{c.points}/{c.max}</span></div>
                {items.length > 0 && <ul className="fixlist" lang={r.lang}>{items.map((i) => <FixItem key={i.key} item={i} checked={!!done[i.key]} onChange={tick(i.key)} />)}</ul>}
              </div>
            ))}
          </section>
        )}
      </section>
    </div>
  );
}
