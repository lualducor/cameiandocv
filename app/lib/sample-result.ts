import type { ScoreResult } from "./score-client";

// Real output of this app for the sample CV, generated 2026-12-22 with rubric version 1 on Amazon Bedrock (us.amazon.nova-2-lite-v1:0); regenerate when the rubric, the sample CV or the scoring code changes.
export const SAMPLE_RESULT: ScoreResult = {
  "lang": "es",
  "total": 49,
  "criteria": [
    {
      "id": "keywords",
      "name": "Palabras clave",
      "max": 20,
      "summary": "Se mencionan algunos términos del cargo pero faltan varios conceptos clave del sector de análisis de datos.",
      "fixes": [
        "Nombra más herramientas, métodos y términos de tu cargo, y úsalos dentro de frases, no solo en una lista.",
        "Pon este término dentro de una frase que lo sustente: «Apoyé en la gestion de reportes mensuales para el área comercial.».",
        "Pon este término dentro de una frase que lo sustente: «Responsable de limpiar bases de datos en hojas de cálculo.».",
        "Pon este término dentro de una frase que lo sustente: «Excel, SQL básico, Python básico»."
      ],
      "points": 6
    },
    {
      "id": "ats_format",
      "name": "Formato legible por sistemas de selección",
      "points": 20,
      "max": 20,
      "summary": "El texto extraído trae correo y teléfono, y se lee sin caracteres extraños.",
      "fixes": []
    },
    {
      "id": "achievements",
      "name": "Logros",
      "max": 20,
      "summary": "Todas las líneas de experiencia describen solo funciones sin resultados cuantificables.",
      "fixes": [
        "Reemplaza la lista de funciones por resultados con cifra o alcance en cada cargo.",
        "Agrega el resultado, con una cifra o alcance, a: «Apoyé en la gestion de reportes mensuales para el área comercial.».",
        "Agrega el resultado, con una cifra o alcance, a: «Responsable de limpiar bases de datos en hojas de cálculo.».",
        "Agrega el resultado, con una cifra o alcance, a: «Participé en reuniones de seguimiento con el equipo.»."
      ],
      "points": 0
    },
    {
      "id": "specificity",
      "name": "Lenguaje propio",
      "max": 15,
      "summary": "Casi todas las líneas podrían aplicarse a cualquier persona en cualquier cargo.",
      "fixes": [
        "Cambia la frase «orientado a resultados» por algo concreto que hiciste.",
        "Reescribe el texto con hechos propios: dónde trabajaste, qué hiciste, con qué herramientas y con qué resultado.",
        "Di dónde, con qué o cuánto en: «Apoyé en la gestion de reportes mensuales para el área comercial.».",
        "Di dónde, con qué o cuánto en: «Responsable de limpiar bases de datos en hojas de cálculo.».",
        "Di dónde, con qué o cuánto en: «Participé en reuniones de seguimiento con el equipo.»."
      ],
      "points": 4
    },
    {
      "id": "sections",
      "name": "Secciones",
      "points": 8,
      "max": 10,
      "summary": "Encontramos esto: hay datos que la convención deja por fuera.",
      "fixes": [
        "Quita datos que no se piden en Colombia, como estado civil, edad, fecha de nacimiento o dirección completa."
      ]
    },
    {
      "id": "spelling",
      "name": "Ortografía y gramática",
      "max": 10,
      "summary": "Hay varios errores de ortografía y gramática que afectan la corrección del texto.",
      "fixes": [
        "Corrige los pocos errores de ortografía o gramática que quedan.",
        "«analisis» → «análisis»",
        "«gestion» → «gestión»"
      ],
      "points": 6
    },
    {
      "id": "length",
      "name": "Extensión",
      "points": 5,
      "max": 5,
      "summary": "Tiene 171 palabras (1 página), lo esperado para tus años de experiencia.",
      "fixes": []
    }
  ]
};

// Real output of this app for the English sample CV (model answer of 2026-12-22; one keyword fix, on the languages line, went out on 2026-12-24 with the rule of `onlyLanguages` in lib/score/score.ts, and test/sample-result.test.ts replays that), generated with rubric version 1 on Amazon Bedrock (us.amazon.nova-2-lite-v1:0); regenerate when the rubric, the sample CV or the scoring code changes.
export const SAMPLE_RESULT_EN: ScoreResult = {
  "lang": "en",
  "total": 49,
  "criteria": [
    {
      "id": "keywords",
      "name": "Keywords",
      "max": 20,
      "summary": "The CV uses few role-related terms without context or integration into descriptive sentences.",
      "fixes": [
        "Name more tools, methods and terms of your role, and use them inside sentences, not only in a list.",
        "Put this term inside a sentence that backs it up: «Proactive and results-driven person, eager to learn and to grow on a data team.».",
        "Put this term inside a sentence that backs it up: «Excel, basic SQL, basic Python, teamwork, communication, responsibility.»."
      ],
      "points": 6
    },
    {
      "id": "ats_format",
      "name": "Format readable by selection systems",
      "points": 20,
      "max": 20,
      "summary": "The extracted text has an email and a phone number, and reads without odd characters.",
      "fixes": []
    },
    {
      "id": "achievements",
      "name": "Achievements",
      "max": 20,
      "summary": "All experience lines describe duties without any quantifiable results or measurable achievements.",
      "fixes": [
        "Replace the list of duties with results that carry a number or a scope in each role.",
        "Add the result, with a number or a scope, to this line: «Helped with the managment of monthly sales reports for the commercial team.».",
        "Add the result, with a number or a scope, to this line: «Responsible for cleaning databases in spreadsheets.».",
        "Add the result, with a number or a scope, to this line: «Attended follow-up meetings with the team.»."
      ],
      "points": 0
    },
    {
      "id": "specificity",
      "name": "Own wording",
      "max": 15,
      "summary": "Almost all lines use generic duties and stock phrases that could apply to anyone.",
      "fixes": [
        "Replace the phrase «results-driven» with something concrete you did.",
        "Rewrite the text with facts of your own: where you worked, what you did, with which tools and with what result.",
        "Say where, with what or how much in this line: «Proactive and results-driven person, eager to learn and to grow on a data team.».",
        "Say where, with what or how much in this line: «Helped with the managment of monthly sales reports for the commercial team.».",
        "Say where, with what or how much in this line: «Responsible for cleaning databases in spreadsheets.»."
      ],
      "points": 4
    },
    {
      "id": "sections",
      "name": "Sections",
      "points": 8,
      "max": 10,
      "summary": "We found this: personal data the convention leaves out.",
      "fixes": [
        "Remove personal data that an English-language CV does not need, such as age, date of birth, marital status or a full home address."
      ]
    },
    {
      "id": "spelling",
      "name": "Spelling and grammar",
      "max": 10,
      "summary": "The text contains minor spelling and grammar issues that affect clarity and professionalism.",
      "fixes": [
        "Fix the few spelling or grammar errors that remain.",
        "«managment» → «management»",
        "«Analysys» → «Analysis»"
      ],
      "points": 6
    },
    {
      "id": "length",
      "name": "Length",
      "points": 5,
      "max": 5,
      "summary": "It has 153 words (1 page), as expected for your years of experience.",
      "fixes": []
    }
  ]
};
