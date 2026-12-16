import type { Lang } from "./i18n";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "./sample-cv";
import { SAMPLE_RESULT, SAMPLE_RESULT_EN } from "./sample-result";

/** The stored example for each interface language: its CV text and the result the model gave for it. No request is made to show it. */
export const SAMPLES: Record<Lang, { cv: string; result: typeof SAMPLE_RESULT }> = {
  es: { cv: SAMPLE_CV_TEXT, result: SAMPLE_RESULT },
  en: { cv: SAMPLE_CV_TEXT_EN, result: SAMPLE_RESULT_EN },
};
