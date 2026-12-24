"use client";

import { parseFix, wordDiff } from "../lib/fix";
import type { Dict, Lang } from "../lib/i18n";
import { REPO_URL } from "../lib/i18n";
import { SAMPLES } from "../lib/samples";
import Marked from "./Marked";
import ScoreBar from "./ScoreBar";
import UploadButton from "./UploadButton";

// The sheet is built from the sample CV's own lines and the stored result's own fixes (one per language); a changed fixture fails here, not silently.
type SheetSpec = {
  role: [string, string, string]; // line start, wrong word, right word
  stock: string; profile: string; bullet: [string, string, string]; plain: [string, string];
  fixStock: string; fixBullet: string;
  heads: [string, string, string];
};
const SPECS: Record<Lang, SheetSpec> = {
  es: { role: ["Practicante de analisis", "analisis", "análisis"], stock: "orientada a resultados", profile: "Persona proactiva", bullet: ["- Apoyé en la gestion", "gestion", "gestión"],
    plain: ["- Responsable de limpiar", "- Colaboré en la actualización"], fixStock: "Cambia la frase", fixBullet: "Agrega el resultado", heads: ["Perfil", "Experiencia", "Habilidades"] },
  en: { role: ["Data Analysys Intern", "Analysys", "Analysis"], stock: "results-driven", profile: "Proactive and results-driven", bullet: ["- Helped with the managment", "managment", "management"],
    plain: ["- Responsible for cleaning", "- Attended follow-up"], fixStock: "Replace the phrase", fixBullet: "Add the result", heads: ["Summary", "Experience", "Skills"] },
};

function buildSheet(lang: Lang) {
  const cv = SAMPLES[lang].cv, result = SAMPLES[lang].result, sp = SPECS[lang];
  const LINES = cv.split("\n");
  const line = (starts: string) => {
    const l = LINES.find((x) => x.startsWith(starts));
    if (!l) throw new Error(`sample CV has no line starting with "${starts}"`);
    return l;
  };
  const fixOf = (id: string, starts: string) => {
    const f = result.criteria.find((c) => c.id === id)?.fixes.find((x) => x.startsWith(starts));
    if (!f) throw new Error(`stored result has no fix starting with "${starts}"`);
    return f;
  };
  const quoteNote = (f: string) => {
    const p = parseFix(f);
    return p?.kind === "quote" ? p.note : f;
  };
  const role = line(sp.role[0]).split(",")[0];
  const bullet = line(sp.bullet[0]).replace(/^- /, "").replace(/\.$/, "");
  return {
    lang, total: result.total,
    name: LINES[0],
    roleParts: wordDiff(role, role.replace(sp.role[1], sp.role[2])),
    profile: line(sp.profile).split(".")[0],
    stock: sp.stock,
    stockNote: fixOf("specificity", sp.fixStock).replace(/\.$/, ""),
    bulletParts: wordDiff(bullet, bullet.replace(sp.bullet[1], sp.bullet[2])),
    bulletNote: quoteNote(fixOf("achievements", sp.fixBullet)),
    plain: sp.plain.map((p) => line(p).replace(/^- /, "").replace(/\.$/, "")),
    skills: line("Excel").split(",").slice(0, 3).join(",").replace(/,/g, " ·"),
    heads: sp.heads.map((h) => LINES.find((x) => x === h) ?? h),
  };
}
const SHEETS: Record<Lang, ReturnType<typeof buildSheet>> = { es: buildSheet("es"), en: buildSheet("en") };

function Sheet({ t, ui }: { t: Dict; ui: Lang }) {
  const d = SHEETS[ui]; // the sheet follows the interface language, like the example
  const [pre, post] = d.profile.split(d.stock);
  return (
    <div className="sheet" role="group" aria-label={t.hero.sheetLabel}>
      <div className="stamp" aria-label={`${d.total} ${t.hero.outOf}`}>
        <span className="stamp-n">{d.total}</span>
        <span className="stamp-of">{t.hero.outOf}</span>
      </div>
      <div className="sheet-block sheet-head">
        <span className="sheet-name">{d.name}</span>
        <span lang={d.lang}><Marked parts={d.roleParts} /></span>
      </div>
      <div className="sheet-block" lang={d.lang}>
        <span className="sheet-h">{d.heads[0]}</span>
        <span>{pre}<mark className="mk-hit">{d.stock}</mark>{post}</span>
        <span className="sheet-note">↳ {d.stockNote}</span>
      </div>
      <div className="sheet-block" lang={d.lang}>
        <span className="sheet-h">{d.heads[1]}</span>
        <span>· <Marked parts={d.bulletParts} /></span>
        <span className="sheet-note">↳ {d.bulletNote}</span>
        {d.plain.map((b) => <span key={b}>· {b}</span>)}
      </div>
      <div className="sheet-block" lang={d.lang}>
        <span className="sheet-h">{d.heads[2]}</span>
        <span>{d.skills}</span>
      </div>
    </div>
  );
}

export default function Start({ t, ui, onSample, onFile }: { t: Dict; ui: Lang; onSample: () => void; onFile: (f: File) => void }) {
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
        <Sheet t={t} ui={ui} />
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
          <a className="link" href={`${REPO_URL}/blob/main/rubric/cv-score.yaml`}>{t.measure.link}</a>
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
