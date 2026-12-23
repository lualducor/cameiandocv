import { ERROR_EMPTY, ERROR_MODEL, ERROR_TOO_LONG, ERROR_TOO_SHORT, ERROR_TYPE } from "./constants.ts";
import type { CvLang } from "./lang.ts";

export type ErrorKey = "model" | "empty" | "type" | "short" | "long" | "daily" | "crowded";

const ES: Record<ErrorKey, string> = { model: ERROR_MODEL, empty: ERROR_EMPTY, type: ERROR_TYPE, short: ERROR_TOO_SHORT, long: ERROR_TOO_LONG, daily: "Hoy se alcanzó el límite diario de análisis del servicio. Vuelve mañana; mientras tanto puedes ver los ejemplos.", crowded: "Muchas personas están usando el servicio en este momento. Intenta de nuevo en un minuto." };
const EN: Record<ErrorKey, string> = {
  model: "We could not compute your result right now. Try again in a few minutes.",
  empty: "Paste the text of your CV to get the result.",
  type: "Send the text as plain text.",
  short: "The text is too short to be a CV or a job posting. Check the file.",
  long: "The text is too long. Check that it is only your CV and the posting.",
  daily: "The service reached its daily limit of analyses today. Come back tomorrow; meanwhile you can see the examples.",
  crowded: "Many people are using the service right now. Try again in a minute.",
};

/** The server's error text in the language of the CV; Spanish when the language is not known (the service was built for Colombia). */
export const errorText = (key: ErrorKey, lang: CvLang | null): string => (lang === "en" ? EN : ES)[key];

/** Error body with `Content-Language`, so the page can mark the message's language without a new JSON field. */
export function errorResponse(key: ErrorKey, status: number, lang: CvLang | null, headers: Record<string, string> = {}): Response {
  return Response.json({ error: errorText(key, lang) }, { status, headers: { "Content-Language": lang ?? "es", ...headers } });
}

/** 503 with `code: "daily_limit"`: the site-wide daily call limit is reached. The page words its own card from the code. */
export const dailyResponse = (lang: CvLang | null): Response =>
  Response.json({ error: errorText("daily", lang), code: "daily_limit" }, { status: 503, headers: { "Content-Language": lang ?? "es" } });

/** 503 with `code: "crowded"`: Bedrock still throttled the calls when the time was over. */
export const crowdedResponse = (lang: CvLang): Response =>
  Response.json({ error: errorText("crowded", lang), code: "crowded" }, { status: 503, headers: { "Content-Language": lang } });

/** Short code of an AWS SDK error for the server log. */
export function reasonOf(e: unknown): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "TimeoutError" || name === "AbortError") return "timeout";
  if (/^[A-Za-z]{1,40}$/.test(name) && name !== "Error") return name.slice(0, 40); // AWS error class, e.g. CredentialsProviderError, ThrottlingException
  return "network";
}
