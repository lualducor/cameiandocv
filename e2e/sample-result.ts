import type { ScoreResult } from "../app/lib/score-client";

export const SAMPLE_RESULT: ScoreResult = {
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
