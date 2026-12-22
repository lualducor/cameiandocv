export const JOBS_PER_HOUR = 10; // one is too few: the question needs a second request. No request costs money; this bounds CPU.
export const JOBS_MAX = 5;
export const MIN_ROLE_CHARS = 2;
export const MAX_ROLE_CHARS = 80;
export const MIN_ROLE_TITLES = 3; // a word is a job word when this many titles hold it
export const CITY_BOOST = 1.25;

export const ERROR_FORMAT = 'Send JSON with "cv" and, optionally, "role". / Envía JSON con "cv" y, si quieres, "role".';
export const ERROR_RATE = "You searched too many times. Come back in an hour. / Buscaste demasiadas veces. Vuelve en una hora.";
export const ERROR_NO_SNAPSHOT = "The job list is not available now. / La lista de ofertas no está disponible ahora.";

// Words that say how senior a person is, not what they do.
export const SENIORITY = ["senior", "junior", "semisenior", "semi", "sr", "jr", "lead", "ssr"];

// English and Spanish job words, taken from the most frequent title words of the store; applied to role terms both ways.
export const ROLE_PAIRS: [string, string][] = [
  ["assistant", "auxiliar"], ["assistant", "asistente"], ["advisor", "asesor"], ["technician", "técnico"], ["analyst", "analista"],
  ["operator", "operario"], ["executive", "ejecutivo"], ["apprentice", "aprendiz"], ["intern", "practicante"], ["coordinator", "coordinador"],
  ["driver", "conductor"], ["salesperson", "vendedor"], ["seller", "vendedor"], ["sales", "ventas"], ["sales", "comercial"],
  ["manager", "jefe"], ["manager", "gerente"], ["manager", "administrador"], ["engineer", "ingeniero"], ["cashier", "cajero"],
  ["leader", "líder"], ["mechanic", "mecánico"], ["doctor", "médico"], ["physician", "médico"], ["merchandiser", "mercaderista"],
  ["consultant", "consultor"], ["auditor", "auditor"], ["nurse", "enfermero"], ["waiter", "mesero"], ["waitress", "mesero"],
  ["cook", "cocinero"], ["cook", "cocina"], ["chef", "cocinero"], ["developer", "desarrollador"], ["receptionist", "recepcionista"], ["accountant", "contador"],
  ["lawyer", "abogado"], ["attorney", "abogado"], ["teacher", "docente"], ["teacher", "profesor"], ["psychologist", "psicólogo"],
  ["architect", "arquitecto"], ["designer", "diseñador"], ["electrician", "electricista"], ["warehouse", "bodega"], ["warehouse", "almacén"],
  ["security", "seguridad"], ["kitchen", "cocina"], ["cleaner", "aseo"], ["butcher", "carnicero"], ["welder", "soldador"],
  ["administrative", "administrativo"], ["marketing", "mercadeo"], ["data", "datos"], ["customer", "cliente"], ["purchasing", "compras"],
  ["accounting", "contable"], ["logistics", "logística"], ["maintenance", "mantenimiento"], ["representative", "representante"],
  ["planner", "planeador"], ["treasury", "tesorería"], ["finance", "finanzas"],
];
