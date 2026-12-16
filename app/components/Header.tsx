"use client";

import { LANGS, REPO_URL } from "../lib/i18n";
import type { Dict, Lang } from "../lib/i18n";
import { setLang } from "../lib/lang";

export function Wordmark({ onHome }: { onHome: () => void }) {
  return (
    <button type="button" className="wordmark" onClick={onHome}>
      <span className="wm-name">came<span className="wm-ia">IA</span>ndo</span>
      <span className="wm-cv">cv</span>
    </button>
  );
}

export function LangSwitch({ lang, t }: { lang: Lang; t: Dict }) {
  return (
    <div role="group" aria-label={t.nav.lang} className="lang">
      {LANGS.map((l) => (
        <button key={l} type="button" lang={l} aria-pressed={l === lang} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export default function Header({ lang, t, onHome, onMeasure, children }: { lang: Lang; t: Dict; onHome: () => void; onMeasure?: () => void; children?: React.ReactNode }) {
  return (
    <header className="top">
      <Wordmark onHome={onHome} />
      <nav className="nav" aria-label="Main">
        {children}
        {onMeasure && (
          <a href="#criteria" onClick={(e) => { e.preventDefault(); onMeasure(); }}>{t.nav.measure}</a>
        )}
        <a href={REPO_URL}>{t.nav.code}</a>
        <LangSwitch lang={lang} t={t} />
      </nav>
    </header>
  );
}
