import type { MatchResult } from "./match-client";

// Answers of the match route (Amazon Nova 2 Lite on Bedrock, 2026-12-16, one request per language) for the sample CV and the sample posting of each language; the percentage, the lists and the fixes were decided by code. This pair was corrected by hand: the model's match was too weak for "presenting results to managers" (both languages) and for the written English requirement (Spanish), so those moved to missing and the percentage was recomputed with the code's own function. The English one was run again on 2026-12-22 for the changed sample CV: same answer, same correction. Regenerate when the sample CV, the posting or the match code changes.
export const SAMPLE_MATCH: MatchResult = {
  "lang": "es",
  "percent": 42,
  "met": [
    {
      "requirement": "Experiencia con SQL para consultar y depurar datos.",
      "kind": "required",
      "cvLine": "Excel, SQL básico, Python básico, trabajo en equipo, comunicación, responsabilidad."
    },
    {
      "requirement": "Conocimientos básicos de Python para análisis de datos.",
      "kind": "required",
      "cvLine": "Excel, SQL básico, Python básico, trabajo en equipo, comunicación, responsabilidad."
    },
    {
      "requirement": "Título técnico o profesional en estadística, análisis de datos o un área afín.",
      "kind": "nice",
      "cvLine": "Tecnología en Análisis y Desarrollo de Datos, Institución Técnica de Antioquia (ficticia), 2022 a 2024"
    }
  ],
  "missing": [
    {
      "requirement": "Excel avanzado, incluyendo tablas dinámicas.",
      "kind": "required"
    },
    {
      "requirement": "Experiencia construyendo tableros en Power BI o Tableau.",
      "kind": "required"
    },
    {
      "requirement": "Buen nivel de inglés escrito y comunicación clara con equipos no técnicos.",
      "kind": "required"
    },
    {
      "requirement": "Experiencia presentando resultados a la gerencia.",
      "kind": "nice"
    }
  ],
  "fixes": [
    "No encontrado en tu hoja de vida: Excel avanzado, incluyendo tablas dinámicas. Si lo tienes, describe dónde lo usaste. Si no, es una habilidad por aprender.",
    "No encontrado en tu hoja de vida: Experiencia construyendo tableros en Power BI o Tableau. Si lo tienes, describe dónde lo usaste. Si no, es una habilidad por aprender.",
    "No encontrado en tu hoja de vida: Buen nivel de inglés escrito y comunicación clara con equipos no técnicos. Si lo tienes, describe dónde lo usaste. Si no, es una habilidad por aprender.",
    "No encontrado en tu hoja de vida: Experiencia presentando resultados a la gerencia. Si lo tienes, describe dónde lo usaste. Si no, es una habilidad por aprender."
  ]
};

export const SAMPLE_MATCH_EN: MatchResult = {
  "lang": "en",
  "percent": 58,
  "met": [
    {
      "requirement": "Experience with SQL for querying and cleaning data",
      "kind": "required",
      "cvLine": "Excel, basic SQL, basic Python, teamwork, communication, responsibility."
    },
    {
      "requirement": "Basic knowledge of Python for data analysis",
      "kind": "required",
      "cvLine": "Excel, basic SQL, basic Python, teamwork, communication, responsibility."
    },
    {
      "requirement": "Good written English and clear communication with non-technical teams",
      "kind": "required",
      "cvLine": "Native English. Intermediate Spanish."
    },
    {
      "requirement": "A degree in statistics, data analysis or a related field",
      "kind": "nice",
      "cvLine": "Associate Degree in Data Analysis and Development, Example Technical College (fictional), 2024 - present"
    }
  ],
  "missing": [
    {
      "requirement": "Advanced Excel, including pivot tables",
      "kind": "required"
    },
    {
      "requirement": "Experience building dashboards in Power BI or Tableau",
      "kind": "required"
    },
    {
      "requirement": "Experience presenting results to managers",
      "kind": "nice"
    }
  ],
  "fixes": [
    "Not found in your CV: Advanced Excel, including pivot tables. If you have it, describe where you used it. If not, it is a skill to learn.",
    "Not found in your CV: Experience building dashboards in Power BI or Tableau. If you have it, describe where you used it. If not, it is a skill to learn.",
    "Not found in your CV: Experience presenting results to managers. If you have it, describe where you used it. If not, it is a skill to learn."
  ]
};
