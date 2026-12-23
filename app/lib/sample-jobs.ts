import type { Lang } from "./i18n";

/** Invented postings for the stored example: no real employer, no link, no request. */
export const SAMPLE_JOBS: Record<Lang, { title: string; employer: string; location: string }[]> = {
  es: [
    { title: "Analista de datos junior", employer: "Comercializadora Ejemplo (inventada)", location: "Bogotá" },
    { title: "Auxiliar de reportes", employer: "Logística Ficticia (inventada)", location: "Soacha" },
    { title: "Practicante de analítica", employer: "Tiendas Inventadas (inventada)", location: "Bogotá" },
  ],
  en: [
    { title: "Junior Data Analyst", employer: "Example Trading Co (invented)", location: "Bogotá" },
    { title: "Reporting Assistant", employer: "Fictional Logistics (invented)", location: "Soacha" },
    { title: "Analytics Intern", employer: "Made-up Stores (invented)", location: "Bogotá" },
  ],
};
