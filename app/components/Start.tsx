"use client";

import { parseFix, wordDiff } from "../lib/fix";
import type { Dict } from "../lib/i18n";
import { REPO_URL } from "../lib/i18n";
import { SAMPLE_CV_TEXT } from "../lib/sample-cv";
import { SAMPLE_RESULT } from "../lib/sample-result";
import Marked from "./Marked";
import ScoreBar from "./ScoreBar";
import UploadButton from "./UploadButton";

// The sheet is built from the sample CV's own lines and the stored result's own fixes; a changed fixture fails here, not silently.
const LINES = SAMPLE_CV_TEXT.split("\n");
const line = (starts: string) => {
  const l = LINES.find((x) => x.startsWith(starts));
  if (!l) throw new Error(`sample CV has no line starting with "${starts}"`);
  return l;
};
const fixOf = (id: string, starts: string) => {
  const f = SAMPLE_RESULT.criteria.find((c) => c.id === id)?.fixes.find((x) => x.startsWith(starts));
  if (!f) throw new Error(`stored result has no fix starting with "${starts}"`);
  return f;
};
const quoteNote = (f: string) => {
  const p = parseFix(f);
  return p?.kind === "quote" ? p.note : f;
};

const NAME = LINES[0];
const ROLE = line("Practicante de analisis").split(",")[0];
const ROLE_PARTS = wordDiff(ROLE, ROLE.replace("analisis", "análisis"));
const PROFILE = line("Persona proactiva").split(".")[0];
const STOCK = "orientada a resultados";
const STOCK_NOTE = fixOf("specificity", "Cambia la frase").replace(/\.$/, "");
const BULLET = line("- Apoyé en la gestion").replace(/^- /, "").replace(/\.$/, "");
const BULLET_PARTS = wordDiff(BULLET, BULLET.replace("gestion", "gestión"));
const BULLET_NOTE = quoteNote(fixOf("achievements", "Agrega el resultado"));
const PLAIN_BULLETS = [line("- Responsable de limpiar"), line("- Colaboré en la actualización")].map((l) => l.replace(/^- /, "").replace(/\.$/, ""));
const SKILLS = line("Excel").split(",").slice(0, 3).join(",").replace(/,/g, " ·");
const H = (h: string) => LINES.find((x) => x === h) ?? h;

function Sheet({ t }: { t: Dict }) {
  const [pre, post] = PROFILE.split(STOCK);
  return (
    <div className="sheet" role="group" aria-label={t.hero.sheetLabel}>
      <div className="stamp" aria-label={`${SAMPLE_RESULT.total} ${t.hero.outOf}`}>
        <span className="stamp-n">{SAMPLE_RESULT.total}</span>
        <span className="stamp-of">{t.hero.outOf}</span>
      </div>
      <div className="sheet-block sheet-head">
        <span className="sheet-name">{NAME}</span>
        <span lang="es"><Marked parts={ROLE_PARTS} /></span>
      </div>
      <div className="sheet-block" lang="es">
        <span className="sheet-h">{H("Perfil")}</span>
        <span>{pre}<mark className="mk-hit">{STOCK}</mark>{post}</span>
        <span className="sheet-note">↳ {STOCK_NOTE}</span>
      </div>
      <div className="sheet-block" lang="es">
        <span className="sheet-h">{H("Experiencia")}</span>
        <span>· <Marked parts={BULLET_PARTS} /></span>
        <span className="sheet-note">↳ {BULLET_NOTE}</span>
        {PLAIN_BULLETS.map((b) => <span key={b}>· {b}</span>)}
      </div>
      <div className="sheet-block" lang="es">
        <span className="sheet-h">{H("Habilidades")}</span>
        <span>{SKILLS}</span>
      </div>
    </div>
  );
}

export default function Start({ t, onSample, onFile }: { t: Dict; onSample: () => void; onFile: (f: File) => void }) {
  const total = t.measure.rows.reduce((n, r) => n + r.max, 0);
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>{t.hero.title}</h1>
          <p className="hero-lead">{t.hero.lead}</p>
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={onSample}>{t.hero.example}</button>
            <UploadButton onFile={onFile}>{t.hero.upload}</UploadButton>
          </div>
          <p className="meta">{t.hero.meta}</p>
        </div>
        <Sheet t={t} />
      </section>

      <section className="block">
        <h2>{t.how.title}</h2>
        <ol className="steps">
          {t.how.steps.map((s, i) => (
            <li key={s.h}>
              <span className="mono num-col">{i + 1}</span>
              <span className="stack"><span className="strong">{s.h}</span><span className="sec">{s.p}</span></span>
            </li>
          ))}
        </ol>
      </section>

      <section className="block" id="criteria" aria-labelledby="criteria-h">
        <h2 id="criteria-h">{t.measure.title}</h2>
        <div className="block-body">
          <p className="sec intro">{t.measure.intro}</p>
          <ScoreBar items={t.measure.rows.map((r) => ({ max: r.max, points: 0 }))} label={t.measure.barLabel} />
          <table className="measure">
            <tbody>
              {t.measure.rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  <td className="desc">{r.desc}</td>
                  <td className="pts mono">{r.max}</td>
                </tr>
              ))}
              <tr className="total">
                <th scope="row">{t.measure.total}</th>
                <td />
                <td className="pts mono">{total}</td>
              </tr>
            </tbody>
          </table>
          <a className="link" href={REPO_URL}>{t.measure.link}</a>
        </div>
      </section>

      <section className="block">
        <h2>{t.trust.title}</h2>
        <div className="block-body">
          {t.trust.items.map((s) => (
            <div key={s.h} className="trust-row"><span className="strong">{s.h}</span><span className="sec">{s.p}</span></div>
          ))}
        </div>
      </section>
    </>
  );
}
