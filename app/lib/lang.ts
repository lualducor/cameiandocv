import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LANG, DICT, LANG_KEY, LANGS } from "./i18n";
import type { Dict, Lang } from "./i18n";

const listeners = new Set<() => void>();
const byBrowser = (): Lang => (/^es\b/i.test(navigator.language) ? "es" : DEFAULT_LANG);
const read = (): Lang => {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return LANGS.includes(v as Lang) ? (v as Lang) : byBrowser();
  } catch {
    return byBrowser(); // storage blocked: the choice lasts only until the page is reloaded
  }
};
let fallback: Lang | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function setLang(l: Lang) {
  fallback = l;
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {}
  listeners.forEach((f) => f());
}

/** English on the server and on first paint; the stored choice, or else the browser's language, after hydration. */
export function useLang(): { lang: Lang; t: Dict } {
  const lang = useSyncExternalStore(subscribe, () => fallback ?? read(), () => DEFAULT_LANG);
  useEffect(() => {
    document.documentElement.lang = DICT[lang].htmlLang;
    document.title = DICT[lang].title;
  }, [lang]);
  return { lang, t: DICT[lang] };
}
