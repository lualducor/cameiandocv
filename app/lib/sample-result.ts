import type { ScoreResult } from "./score-client";

// Real output of this app for the sample CV, generated 2026-12-15 with rubric version 1; regenerate when the rubric, the sample CV or the scoring code changes.
export const SAMPLE_RESULT: ScoreResult = {
  "total": 57,
  "criteria": [
    {
      "id": "keywords",
      "name": "Palabras clave",
      "max": 20,
      "summary": "La hoja declara el cargo de analista de datos junior y nombra Excel, SQL, Python y tableros, pero faltan términos centrales como visualización o análisis de datos en frases que los sustenten.",
      "fixes": [
        "Agrega los términos centrales de tu cargo dentro de frases que cuenten lo que hiciste.",
        "Pon este término dentro de una frase que lo sustente: «Apoyé en la gestion de reportes mensuales para el área comercial.».",
        "Pon este término dentro de una frase que lo sustente: «Responsable de limpiar bases de datos en hojas de cálculo.».",
        "Pon este término dentro de una frase que lo sustente: «Colaboré en la actualización de tableros de ventas.»."
      ],
      "points": 13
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
      "summary": "Las líneas de experiencia describen funciones y tareas sin cifras ni alcances de resultado.",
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
      "summary": "Combina líneas con lugar, tarea y herramientas concretas con frases de perfil y habilidades que servirían para cualquier persona.",
      "fixes": [
        "Cambia la frase «orientado a resultados» por algo concreto que hiciste.",
        "Cambia las líneas que servirían para cualquier persona por algo que diga dónde, qué, con qué o cuánto.",
        "Di dónde, con qué o cuánto en: «Persona proactiva y orientada a resultados, con ganas de aprender y de crecer en un equipo de datos.».",
        "Di dónde, con qué o cuánto en: «Participé en reuniones de seguimiento con el equipo.».",
        "Di dónde, con qué o cuánto en: «Trabajé en equipo con el resto del personal de la tienda.»."
      ],
      "points": 9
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
      "summary": "El texto presenta faltas de tilde en varias palabras y una concordancia verbal incorrecta en una línea de experiencia.",
      "fixes": [
        "Revisa la ortografía y la gramática de todo el texto: hay varios errores.",
        "«Practicante de analisis de datos» → «Practicante de análisis de datos»",
        "«Apoyé en la gestion de reportes» → «Apoyé en la gestión de reportes»",
        "«- Responsable de limpiar bases de datos» → «- Responsable de limpiar bases de datos»"
      ],
      "points": 2
    },
    {
      "id": "length",
      "name": "Extensión",
      "points": 5,
      "max": 5,
      "summary": "Tiene 171 palabras (1 página(s)), lo esperado para tus años de experiencia.",
      "fixes": []
    }
  ]
};
