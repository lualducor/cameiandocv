"use client";

import { useEffect, useRef, useState } from "react";
import { isValidCvFile, readCv } from "../lib/read-cv";
import { scoreCv, ScoreError } from "../lib/score-client";
import { SAMPLE_RESULT } from "../lib/sample-result";
import type { ScoreResult } from "../lib/score-client";

type State =
  | { s: "empty" }
  | { s: "reading" }
  | { s: "scoring" }
  | { s: "result"; r: ScoreResult; stored?: boolean }
  | { s: "error"; msg: string };

const MSG = {
  invalid: "Ese archivo no sirve. Sube un PDF o DOCX de máximo 2 MB.",
  unreadable: "No pudimos leer texto en ese archivo. Si es una imagen escaneada, súbelo como DOCX o como PDF con texto seleccionable.",
  network: "No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.",
  unavailableUpload: "El servicio no está disponible ahora. Inténtalo en unos minutos o prueba con la hoja de vida de ejemplo.",
};

const verdict = (t: number) => (t >= 80 ? "Lista para enviar" : t >= 60 ? "Buena base, con mejoras claras" : "Necesita trabajo antes de enviarla");
const band = (ratio: number) => (ratio >= 0.8 ? "high" : ratio >= 0.5 ? "mid" : "low");

function Gauge({ total }: { total: number }) {
  // 270 degree arc: r=40, circumference 251.33, arc length 188.5
  const r = 40, arc = 0.75 * 2 * Math.PI * r, c = 2 * Math.PI * r;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(total));
    return () => cancelAnimationFrame(id);
  }, [total]);
  const common = { cx: 50, cy: 50, r, fill: "none", strokeWidth: 10, strokeLinecap: "round" as const, transform: "rotate(135 50 50)" };
  return (
    <svg viewBox="0 0 100 100" className="gauge" aria-hidden="true">
      <circle {...common} stroke="#D9D4CA" strokeDasharray={`${arc} ${c}`} />
      <circle {...common} className={`gauge-fill ${band(total / 100)}`} strokeDasharray={`${(arc * shown) / 100} ${c}`} />
    </svg>
  );
}

function Fixes({ id, fixes }: { id: string; fixes: string[] }) {
  const [done, setDone] = useState<Record<number, boolean>>({});
  if (!fixes.length) return null;
  return (
    <ol className="fixes">
      {fixes.map((f, i) => (
        <li key={i}>
          <label>
            <input type="checkbox" checked={!!done[i]} onChange={(e) => setDone({ ...done, [i]: e.target.checked })} aria-describedby={`${id}-${i}`} />
            <span id={`${id}-${i}`} className={done[i] ? "done" : ""}>{f}</span>
          </label>
        </li>
      ))}
    </ol>
  );
}

export default function CvCoach() {
  const [st, setSt] = useState<State>({ s: "empty" });
  const [announce, setAnnounce] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (st.s === "result") heading.current?.focus();
  }, [st]);

  function showSample() {
    setAnnounce(`Tu puntaje: ${SAMPLE_RESULT.total} de 100. ${verdict(SAMPLE_RESULT.total)}.`);
    setSt({ s: "result", r: SAMPLE_RESULT, stored: true });
  }

  async function run(getText: () => Promise<string>) {
    try {
      setSt({ s: "reading" });
      const text = await getText();
      setSt({ s: "scoring" });
      const r = await scoreCv(text);
      setAnnounce(`Tu puntaje: ${r.total} de 100. ${verdict(r.total)}.`);
      setSt({ s: "result", r });
    } catch (e) {
      const msg = e instanceof ScoreError ? (e.kind === "server" ? e.message : e.kind === "unavailable" ? MSG.unavailableUpload : MSG[e.kind]) : MSG.unreadable;
      setSt({ s: "error", msg });
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!isValidCvFile(f)) return setSt({ s: "error", msg: MSG.invalid });
    run(() => readCv(f));
  }

  const busy = st.s === "reading" || st.s === "scoring";
  return (
    <main className="wrap">
      <div className="live" aria-live="polite" role="status">{announce}</div>
      {st.s !== "result" && (
        <header>
          <h1>¿Qué tan fuerte es tu hoja de vida?</h1>
          <p className="lead">Recibe un puntaje de 0 a 100 y una lista de mejoras concretas en segundos.</p>
        </header>
      )}
      {st.s !== "result" && (
        <section className="controls" aria-busy={busy}>
          <button type="button" className="btn primary" disabled={busy} onClick={showSample}>
            Probar con una hoja de vida de ejemplo
          </button>
          <input id="cv-file" className="file" type="file" accept=".pdf,.docx" disabled={busy} onChange={onFile} />
          <label htmlFor="cv-file" className="btn outline">Subir mi hoja de vida (PDF o DOCX, máx. 2 MB)</label>
          <p className="small">Tu hoja de vida se procesa y se descarta. No la guardamos.</p>
          {st.s === "reading" && <p className="status">Leyendo tu archivo…</p>}
          {st.s === "scoring" && <p className="status">Analizando tu hoja de vida…</p>}
          {st.s === "error" && (
            <div className="error" role="alert">
              <p>{st.msg}</p>
              <button type="button" className="btn outline" onClick={() => setSt({ s: "empty" })}>Intentar de nuevo</button>
            </div>
          )}
        </section>
      )}
      {st.s === "result" && (
        <section className="result" aria-busy="false">
          <h1 ref={heading} tabIndex={-1}>Tu puntaje: {st.r.total} de 100</h1>
          <div className="score">
            <div className="gauge-box">
              <Gauge total={st.r.total} />
              <span className={`big ${band(st.r.total / 100)}`}>{st.r.total}</span>
            </div>
            <p className={`verdict ${band(st.r.total / 100)}`}>{verdict(st.r.total)}</p>
          </div>
          {st.stored && <p className="small">Este es el resultado guardado de la hoja de vida de ejemplo. Si subes la tuya, se analiza en vivo (un análisis por hora).</p>}
          <h2>Tus mejoras, en orden</h2>
          <ul className="criteria">
            {[...st.r.criteria].sort((a, b) => b.max - b.points - (a.max - a.points)).map((c) => {
              const b = band(c.points / c.max);
              return (
                <li key={c.id} className="criterion">
                  <div className="row"><strong>{c.name}</strong><span className="num">{c.points}/{c.max}</span></div>
                  <div className="bar"><span className={b} style={{ width: `${(c.points / c.max) * 100}%` }} /></div>
                  <p className="summary">{c.summary}</p>
                  <Fixes id={c.id} fixes={c.fixes} />
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn primary" onClick={() => { setAnnounce(""); setSt({ s: "empty" }); }}>Analizar otra hoja de vida</button>
        </section>
      )}
    </main>
  );
}
