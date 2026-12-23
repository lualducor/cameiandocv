import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { SAMPLE_POSTING_EN, SAMPLE_POSTING_ES } from "../app/lib/sample-posting.ts";
import { EXTRACT_SYSTEM } from "../lib/match/model.ts";
import type { ConverseCommandInput } from "@aws-sdk/client-bedrock-runtime";
import { toolReply } from "./helpers.ts";

type Req = { text: string; quote: string; kind: "required" | "nice" };
export type Script = { requirements: Req[]; matches: { id: number; cv_line: string | null }[] };

/** The Bedrock stand-in of the match tests: call A (the posting) gets the requirements, call B (the CV) gets the matches. Counts calls and keeps what the model was sent. */
export function matchSend(script: Script) {
  const seen: { system: string; user: string }[] = [];
  const send = async (input: ConverseCommandInput) => {
    const system = input.system?.[0] && "text" in input.system[0] ? (input.system[0].text as string) : "";
    const first = input.messages?.[0]?.content?.[0];
    seen.push({ system, user: first && "text" in first ? (first.text as string) : "" });
    return toolReply(system === EXTRACT_SYSTEM ? { requirements: script.requirements } : { matches: script.matches });
  };
  return { send, seen };
}

// The stored example's mocked model: the answers a careful model would give for the sample CV and its posting.
export const SAMPLE_SCRIPTS = {
  en: {
    cv: SAMPLE_CV_TEXT_EN, posting: SAMPLE_POSTING_EN,
    script: {
      requirements: [
        { text: "SQL for querying and cleaning data", quote: "Experience with SQL for querying and cleaning data.", kind: "required" },
        { text: "Advanced Excel, including pivot tables", quote: "Advanced Excel, including pivot tables.", kind: "required" },
        { text: "Dashboards in Power BI or Tableau", quote: "Experience building dashboards in Power BI or Tableau.", kind: "required" },
        { text: "Basic Python for data analysis", quote: "Basic knowledge of Python for data analysis.", kind: "required" },
        { text: "Good written English and clear communication", quote: "Good written English and clear communication with non-technical teams.", kind: "required" },
        { text: "Degree in statistics, data analysis or a related field", quote: "A degree in statistics, data analysis or a related field.", kind: "nice" },
        { text: "Presenting results to managers", quote: "Experience presenting results to managers.", kind: "nice" },
      ],
      matches: [
        { id: 0, cv_line: "Excel, basic SQL, basic Python, teamwork, communication, responsibility." },
        { id: 1, cv_line: null },
        { id: 2, cv_line: null },
        { id: 3, cv_line: "Excel, basic SQL, basic Python, teamwork, communication, responsibility." },
        { id: 4, cv_line: "Native English. Intermediate Spanish." },
        { id: 5, cv_line: "Associate Degree in Data Analysis and Development, Example Technical College (fictional), 2024 - present" },
        { id: 6, cv_line: null },
      ],
    } satisfies Script,
  },
  es: {
    cv: SAMPLE_CV_TEXT, posting: SAMPLE_POSTING_ES,
    script: {
      requirements: [
        { text: "SQL para consultar y depurar datos", quote: "Experiencia con SQL para consultar y depurar datos.", kind: "required" },
        { text: "Excel avanzado, con tablas dinámicas", quote: "Excel avanzado, incluyendo tablas dinámicas.", kind: "required" },
        { text: "Tableros en Power BI o Tableau", quote: "Experiencia construyendo tableros en Power BI o Tableau.", kind: "required" },
        { text: "Python básico para análisis de datos", quote: "Conocimientos básicos de Python para análisis de datos.", kind: "required" },
        { text: "Buen inglés escrito y comunicación clara", quote: "Buen nivel de inglés escrito y comunicación clara con equipos no técnicos.", kind: "required" },
        { text: "Título en estadística, análisis de datos o un área afín", quote: "Título técnico o profesional en estadística, análisis de datos o un área afín.", kind: "nice" },
        { text: "Presentar resultados a la gerencia", quote: "Experiencia presentando resultados a la gerencia.", kind: "nice" },
      ],
      matches: [
        { id: 0, cv_line: "Excel, SQL básico, Python básico, trabajo en equipo, comunicación, responsabilidad." },
        { id: 1, cv_line: null },
        { id: 2, cv_line: null },
        { id: 3, cv_line: "Excel, SQL básico, Python básico, trabajo en equipo, comunicación, responsabilidad." },
        { id: 4, cv_line: "Español nativo. Inglés intermedio." },
        { id: 5, cv_line: "Tecnología en Análisis y Desarrollo de Datos, Institución Técnica de Antioquia (ficticia), 2022 a 2024" },
        { id: 6, cv_line: null },
      ],
    } satisfies Script,
  },
};
