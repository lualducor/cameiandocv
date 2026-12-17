// Every constant of the match module. The page and the route share MATCH_DELIMITER.
/** The body of POST /api/match is `<CV><delimiter><posting>`; the delimiter is a line of its own and must appear exactly once. */
export const MATCH_DELIMITER = "\n<<<CAMEIANDO-POSTING>>>\n";
export const WEIGHT = { required: 2, nice: 1 } as const; // chosen: a required requirement counts double
export const MAX_REQUIREMENTS = 25; // chosen: keeps the answer of both calls inside MAX_TOKENS
export const MAX_REQUIREMENT_CHARS = 160;
export const MAX_QUOTE_CHARS = 300;
export const MIN_QUOTE_CHARS = 3; // a shorter quote would match anywhere
export const MATCH_RUNS = 3; // votes of call B; call A runs once: at most 4 model calls per match when nothing is retried
export const ERROR_FORMAT = {
  es: "Envía la hoja de vida y la oferta separadas por la línea de separación.",
  en: "Send the CV and the job posting separated by the separator line.",
};
