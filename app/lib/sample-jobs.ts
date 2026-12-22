import type { Lang } from "./i18n";

/** Invented postings for the stored example: no real employer, no link, no request. */
export const SAMPLE_JOBS: Record<Lang, { title: string; employer: string; location: string }[]> = {
  es: [
    { title: "Analista de datos junior", employer: "Comercializadora Ejemplo (inventada)", location: "Medellín" },
    { title: "Auxiliar de reportes", employer: "Logística Ficticia (inventada)", location: "Itagüí" },
    { title: "Practicante de analítica", employer: "Tiendas Inventadas (inventada)", location: "Medellín" },
  ],
  en: [
    { title: "Junior Data Analyst", employer: "Example Trading Co (invented)", location: "Portland" },
    { title: "Reporting Assistant", employer: "Fictional Logistics (invented)", location: "Salem" },
    { title: "Analytics Intern", employer: "Made-up Stores (invented)", location: "Portland" },
  ],
};
