import type { Lang } from "./i18n";
import type { FeedbackItem, QuestionType } from "./interview-client";

// shortcut: example from the mock, regenerate from a real answer at the gate
// Invented answers for the sample CV of the same language (an invented person). Quotes are spans of the answers; the STAR answer has no result, so that part is missing.
type Qa = { type: QuestionType; question: string; answer: string };

const EN: { qa: Qa[]; items: FeedbackItem[] } = {
  qa: [
    { type: "fit", question: "Why does this junior analyst role fit your background and what you want to do next?", answer: "I am finishing a data analysis degree and I want to work with sales data every day. My internship showed me that I enjoy turning numbers into clear weekly reports." },
    { type: "skill", question: "Which requirement of this role is your strongest, and where in your CV can we see it?", answer: "SQL is my strongest skill. I used it to clean the sales tables during my internship, and it is on my skills line." },
    { type: "star", question: "Tell me about a time you made a slow process faster: the situation, your task, what you did and the result.", answer: "At my internship the weekly sales report took two days to build. My task was to make it faster. I wrote SQL queries and a pivot table that build it by themselves." },
    { type: "gap", question: "What is the biggest gap between your CV and this posting, and how are you closing it?", answer: "My biggest gap is dashboards. I am learning Power BI with a free course on weekends." },
    { type: "scenario", question: "In your first weeks, a teammate gives you a task you have never done. What would you do?", answer: "I would ask my teammate for an example, read the documentation, and try it on a small copy of the data first." },
  ],
  items: [
    { n: 1, type: "fit", quote: "I want to work with sales data every day", strength: "You tie the role to something specific you want to do.", improve: "Name one result from your internship that shows you can already do it." },
    { n: 2, type: "skill", quote: "SQL is my strongest skill", strength: "You name the skill and say where you used it.", improve: "Add how much data or how often, so the skill has a size." },
    { n: 3, type: "star", quote: "My task was to make it faster", strength: "The situation, the task and the action are clear and in order.", improve: "End with the result: how long the report takes now.", star: { situation: "At my internship the weekly sales report took two days to build", task: "My task was to make it faster", action: "I wrote SQL queries and a pivot table that build it by themselves", result: null } },
    { n: 4, type: "gap", quote: "I am learning Power BI with a free course on weekends", strength: "You name the gap yourself and show a plan.", improve: "Say what you will have built when the course ends." },
    { n: 5, type: "scenario", quote: "try it on a small copy of the data first", strength: "A safe first step before touching real data.", improve: "Say when you would ask for help if you get stuck." },
  ],
};

const ES: { qa: Qa[]; items: FeedbackItem[] } = {
  qa: [
    { type: "fit", question: "¿Por qué este cargo de analista junior encaja con tu experiencia y con lo que quieres hacer después?", answer: "Terminé una tecnología en análisis de datos y quiero trabajar todos los días con datos de ventas. Mi práctica me mostró que disfruto convertir cifras en reportes semanales claros." },
    { type: "skill", question: "¿Cuál requisito de este cargo es tu mayor fortaleza y dónde se ve en tu hoja de vida?", answer: "SQL es mi mayor fortaleza. Lo usé para depurar las tablas de ventas durante mi práctica, y está en mi línea de habilidades." },
    { type: "star", question: "Cuéntame de una vez en que hiciste más rápido un proceso lento: la situación, tu tarea, lo que hiciste y el resultado.", answer: "En mi práctica el reporte semanal de ventas tardaba dos días en armarse. Mi tarea era hacerlo más rápido. Escribí consultas en SQL y una tabla dinámica que lo arman solas." },
    { type: "gap", question: "¿Cuál es la mayor brecha entre tu hoja de vida y esta oferta, y cómo la estás cerrando?", answer: "Mi mayor brecha son los tableros. Estoy aprendiendo Power BI con un curso gratuito los fines de semana." },
    { type: "scenario", question: "En tus primeras semanas, un compañero te da una tarea que nunca has hecho. ¿Qué harías?", answer: "Le pediría un ejemplo a mi compañero, leería la documentación y lo probaría primero en una copia pequeña de los datos." },
  ],
  items: [
    { n: 1, type: "fit", quote: "quiero trabajar todos los días con datos de ventas", strength: "Unes el cargo con algo concreto que quieres hacer.", improve: "Nombra un resultado de tu práctica que muestre que ya puedes hacerlo." },
    { n: 2, type: "skill", quote: "SQL es mi mayor fortaleza", strength: "Nombras la habilidad y dices dónde la usaste.", improve: "Agrega cuántos datos o con qué frecuencia, para darle tamaño a la habilidad." },
    { n: 3, type: "star", quote: "Mi tarea era hacerlo más rápido", strength: "La situación, la tarea y la acción están claras y en orden.", improve: "Cierra con el resultado: cuánto tarda ahora el reporte.", star: { situation: "En mi práctica el reporte semanal de ventas tardaba dos días en armarse", task: "Mi tarea era hacerlo más rápido", action: "Escribí consultas en SQL y una tabla dinámica que lo arman solas", result: null } },
    { n: 4, type: "gap", quote: "Estoy aprendiendo Power BI con un curso gratuito los fines de semana", strength: "Tú misma nombras la brecha y muestras un plan.", improve: "Di qué tendrás construido cuando termine el curso." },
    { n: 5, type: "scenario", quote: "lo probaría primero en una copia pequeña de los datos", strength: "Un primer paso seguro antes de tocar datos reales.", improve: "Di cuándo pedirías ayuda si te atascas." },
  ],
};

export const INTERVIEW_SAMPLES: Record<Lang, { qa: Qa[]; items: FeedbackItem[] }> = { en: EN, es: ES };
