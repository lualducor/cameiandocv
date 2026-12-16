import type { ScoreResult } from "../app/lib/score-client";

export const SAMPLE_RESULT: ScoreResult = {
  lang: "es",
  total: 67,
  criteria: [
    { id: "keywords", name: "Palabras clave", points: 13, max: 20, summary: "Nombra una parte de los términos del cargo; faltan términos centrales.", fixes: ['Incluye "Power BI", "ETL" y "visualización de datos" si los dominas', "Pon cada término dentro de una frase que lo sustente"] },
    { id: "ats_format", name: "Formato legible por sistemas de selección", points: 20, max: 20, summary: "El texto trae correo y teléfono y se lee sin caracteres extraños.", fixes: [] },
    { id: "achievements", name: "Logros", points: 6, max: 20, summary: "Casi todas las líneas describen funciones, no resultados.", fixes: ["Agrega una cifra o un alcance por cargo (%, tiempo, dinero, número de personas)", "Empieza cada línea con lo que lograste, no con la tarea"] },
    { id: "specificity", name: "Lenguaje propio", points: 9, max: 15, summary: "Hay líneas concretas y líneas que servirían para cualquier persona.", fixes: ['Quita "proactiva y orientada a resultados"', "Di dónde, con qué herramienta y cuánto en cada línea"] },
    { id: "sections", name: "Secciones", points: 8, max: 10, summary: "Están todas las secciones; trae un dato que sobra.", fixes: ["Quita la fecha de nacimiento"] },
    { id: "spelling", name: "Ortografía y gramática", points: 6, max: 10, summary: "Tiene de uno a tres errores.", fixes: ['Corrige las tildes que faltan en "analisis" y "gestion".'] },
    { id: "length", name: "Extensión", points: 5, max: 5, summary: "La extensión es la adecuada para tu experiencia.", fixes: [] },
  ],
};

// A live-style result for an English CV, as the route would return it (lang "en").
export const SAMPLE_RESULT_EN_CV: ScoreResult = {
  lang: "en",
  total: 71,
  criteria: [
    { id: "keywords", name: "Keywords", points: 13, max: 20, summary: "Names part of the terms of the role; central terms are missing.", fixes: ["Add the central terms of your role inside sentences that say what you did.", "Put this term inside a sentence that backs it up: «Worked with dashboards.»."] },
    { id: "ats_format", name: "Format readable by selection systems", points: 20, max: 20, summary: "The extracted text has an email and a phone number, and reads without odd characters.", fixes: [] },
    { id: "achievements", name: "Achievements", points: 13, max: 20, summary: "Some lines state results.", fixes: ["Add a number or a scope to more experience lines, such as how many clients, what percentage or how long."] },
    { id: "specificity", name: "Own wording", points: 9, max: 15, summary: "Some lines are concrete.", fixes: ["Replace the phrase «team player» with something concrete you did."] },
    { id: "sections", name: "Sections", points: 10, max: 10, summary: "The expected sections are there, in order, with no personal data that the convention leaves out.", fixes: [] },
    { id: "spelling", name: "Spelling and grammar", points: 6, max: 10, summary: "A few spelling errors.", fixes: ["Fix the few spelling or grammar errors that remain.", "«recieved» → «received»"] },
    { id: "length", name: "Length", points: 5, max: 5, summary: "It has 232 words (1 page), as expected for your years of experience.", fixes: [] },
  ],
};
