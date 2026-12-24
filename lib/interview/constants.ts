// Every constant of the mock interview. Page, route and tests share the types and caps.
import type { CvLang } from "../score/lang.ts";

export const INTERVIEW_QUESTIONS = 5;
/** Fixed order: the type of question n is TYPES[n - 1], chosen by code. Only "star" asks for a past story. */
export const TYPES = ["fit", "skill", "star", "gap", "scenario"] as const;
export type QuestionType = (typeof TYPES)[number];
export const MAX_QUESTION_CHARS = 400;
export const MIN_QUESTION_CHARS = 15;
export const MAX_ANSWER_CHARS = 1500;
export const MAX_TRANSCRIPT_CHARS = 12000; // questions and answers together
export const MAX_FEEDBACK_CHARS = 300; // each text of the feedback
export const EXPIRY_MS = 60 * 60_000; // five written answers can take longer than 30 minutes
export const HOLD_MS = 20 * 60_000; // how long the day's budget keeps room for the feedback; a later one is an ordinary charge, refused when the day has no room
export const CALLS_PER_HOUR = 3; // model calls per visitor per hour: questions, the one retry, feedback
export const FEEDBACK_MAX_TOKENS = 6000; // five items and four STAR parts need about 2,500 at most; the rest is headroom against a cut-off answer
export const MIN_SECRET_BYTES = 32;

/** Fixed question per type and language: used when the model's question fails the code check and the retry is spent. No model call. */
export const TEMPLATES: Record<QuestionType, Record<CvLang, string>> = {
  fit: {
    en: "Why does this role fit your experience and what you want to do next?",
    es: "¿Por qué este cargo encaja con tu experiencia y con lo que quieres hacer después?",
  },
  skill: {
    en: "Which skill or requirement of this role is your strongest, and what in your CV shows it?",
    es: "¿Qué habilidad o requisito de este cargo es tu mayor fortaleza, y qué de tu hoja de vida lo demuestra?",
  },
  star: {
    en: "Tell me about a time you solved a problem at work. What was the situation, your task, what you did, and the result?",
    es: "Cuéntame de una vez en que resolviste un problema en el trabajo. ¿Cuál era la situación, tu tarea, qué hiciste y cuál fue el resultado?",
  },
  gap: {
    en: "What is the biggest gap between your CV and this role, and how are you closing it?",
    es: "¿Cuál es la mayor brecha entre tu hoja de vida y este cargo, y cómo la estás cerrando?",
  },
  scenario: {
    en: "In your first weeks, a teammate hands you a task you have never done before. What would you do?",
    es: "En tus primeras semanas, un compañero te entrega una tarea que nunca has hecho. ¿Qué harías?",
  },
};

export const NOTE_UNASSESSED: Record<CvLang, string> = {
  en: "We could not assess this answer.",
  es: "No pudimos evaluar esta respuesta.",
};
export const NOTE_NO_RESULT: Record<CvLang, string> = {
  en: "Was there a result? We could not find one in your answer. Say what changed after your action, with a number if you can.",
  es: "¿Hubo un resultado? No encontramos uno en tu respuesta. Di qué cambió después de tu acción, con un número si puedes.",
};

/** Fixed by code, no claim about quality: only which STAR parts the answer holds. */
export const STAR_PART_NAMES: Record<CvLang, Record<"situation" | "task" | "action" | "result", string>> = {
  en: { situation: "situation", task: "task", action: "action", result: "result" },
  es: { situation: "situación", task: "tarea", action: "acción", result: "resultado" },
};
export const STAR_ALL: Record<CvLang, string> = {
  en: "Your answer covers all four STAR parts: situation, task, action and result.",
  es: "Tu respuesta cubre las cuatro partes de STAR: situación, tarea, acción y resultado.",
};
export const starSome = (found: string[], lang: CvLang): string => {
  const list = found.length > 1 ? `${found.slice(0, -1).join(", ")} ${lang === "en" ? "and" : "y"} ${found[found.length - 1]}` : found[0];
  return lang === "en" ? `Your answer covers ${list}.` : `Tu respuesta cubre ${list}.`;
};

export const NOTE_NO_QUOTE: Record<CvLang, string> = {
  en: "We could not quote this answer; try a longer one.",
  es: "No pudimos citar esta respuesta; prueba con una más larga.",
};

export type ErrorCode = "invalid_transcript" | "answer_too_long" | "transcript_too_long" | "format" | "empty" | "short" | "long" | "type" | "rate" | "budget" | "model" | "feedback_unavailable" | "secret" | "daily_limit" | "feedback_daily_limit" | "busy" | "crowded" | "interview_used";
export const ERRORS: Record<ErrorCode, Record<CvLang, string>> = {
  invalid_transcript: { en: "This interview can no longer be used: it expired or was changed. Start a new one.", es: "Esta entrevista ya no se puede usar: venció o fue modificada. Empieza una nueva." },
  answer_too_long: { en: `Each answer can have at most ${MAX_ANSWER_CHARS} characters.`, es: `Cada respuesta puede tener como máximo ${MAX_ANSWER_CHARS} caracteres.` },
  transcript_too_long: { en: "The interview is too long.", es: "La entrevista es demasiado larga." },
  format: { en: "The request is not in the expected format.", es: "La solicitud no tiene el formato esperado." },
  empty: { en: "Paste the text of your CV to start.", es: "Pega el texto de tu hoja de vida para empezar." },
  short: { en: "The text is too short to be a CV or a job posting. Check the file.", es: "El texto es muy corto para ser una hoja de vida o una oferta. Revisa el archivo." },
  long: { en: "The text is too long. Check that it is only your CV and the posting.", es: "El texto es demasiado largo. Revisa que sea solo tu hoja de vida y la oferta." },
  type: { en: "Send the request as JSON.", es: "Envía la solicitud como JSON." },
  rate: { en: "You can practice one interview per hour. Come back in an hour.", es: "Puedes practicar una entrevista por hora. Vuelve en una hora." },
  budget: { en: "You reached the limit of the hour for the interview. Come back in an hour.", es: "Llegaste al límite de la hora para la entrevista. Vuelve en una hora." },
  model: { en: "We could not write your interview right now. Try again in a few minutes.", es: "No pudimos preparar tu entrevista en este momento. Intenta de nuevo en unos minutos." },
  feedback_unavailable: { en: "Feedback is not available right now. Your questions and answers are still on this page.", es: "La retroalimentación no está disponible ahora. Tus preguntas y respuestas siguen en esta página." },
  interview_used: { en: "The feedback of this interview was already requested. Start a new interview.", es: "Ya se pidió la retroalimentación de esta entrevista. Empieza una nueva." },
  daily_limit: { en: "The service reached its daily limit of analyses today. Come back tomorrow; meanwhile you can see the examples.", es: "Hoy se alcanzó el límite diario de análisis del servicio. Vuelve mañana; mientras tanto puedes ver los ejemplos." },
  feedback_daily_limit: { en: "There is no room for your feedback right now. Try again in 20 minutes; if it still fails, there may be no room left today. Your questions and answers are still on this page.", es: "No hay cupo para tu retroalimentación en este momento. Intenta de nuevo en 20 minutos; si vuelve a fallar, es posible que hoy ya no haya cupo. Tus preguntas y respuestas siguen en esta página." },
  crowded: { en: "Many people are using the service right now. Try again in a minute.", es: "Muchas personas están usando el servicio en este momento. Intenta de nuevo en un minuto." },
  busy: { en: "Too many interviews are open right now. Try again later; meanwhile you can see the example.", es: "Hay demasiadas entrevistas abiertas en este momento. Intenta más tarde; mientras tanto puedes ver el ejemplo." },
  secret: { en: "The interview is not available right now.", es: "La entrevista no está disponible en este momento." },
};
