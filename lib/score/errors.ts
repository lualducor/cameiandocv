import { ERROR_EMPTY, ERROR_MODEL, ERROR_TOO_LONG, ERROR_TOO_SHORT, ERROR_TYPE } from "./constants.ts";
import type { CvLang } from "./lang.ts";

export type ErrorKey = "model" | "empty" | "type" | "short" | "long";

const ES: Record<ErrorKey, string> = { model: ERROR_MODEL, empty: ERROR_EMPTY, type: ERROR_TYPE, short: ERROR_TOO_SHORT, long: ERROR_TOO_LONG };
const EN: Record<ErrorKey, string> = {
  model: "We could not compute your result right now. Try again in a few minutes.",
  empty: "Paste the text of your CV to get the result.",
  type: "Send the text as plain text.",
  short: "The text is too short to be a CV or a job posting. Check the file.",
  long: "The text is too long. Check that it is only your CV and the posting.",
};

/** The server's error text in the language of the CV; Spanish when the language is not known (the service was built for Colombia). */
export const errorText = (key: ErrorKey, lang: CvLang | null): string => (lang === "en" ? EN : ES)[key];

/** Error body with `Content-Language`, so the page can mark the message's language without a new JSON field. */
export function errorResponse(key: ErrorKey, status: number, lang: CvLang | null, headers: Record<string, string> = {}): Response {
  return Response.json({ error: errorText(key, lang) }, { status, headers: { "Content-Language": lang ?? "es", ...headers } });
}
