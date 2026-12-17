import type { Lang } from "./i18n";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "./sample-cv";
import type { MatchResult } from "./match-client";
import { SAMPLE_MATCH, SAMPLE_MATCH_EN } from "./sample-match";
import { SAMPLE_POSTING_EN, SAMPLE_POSTING_ES } from "./sample-posting";
import { SAMPLE_RESULT, SAMPLE_RESULT_EN } from "./sample-result";

/** The stored example for each interface language: its CV text and the result the model gave for it. No request is made to show it. */
export const SAMPLES: Record<Lang, { cv: string; result: typeof SAMPLE_RESULT }> = {
  es: { cv: SAMPLE_CV_TEXT, result: SAMPLE_RESULT },
  en: { cv: SAMPLE_CV_TEXT_EN, result: SAMPLE_RESULT_EN },
};

/** The stored match example for each interface language: the sample CV above against an invented posting. No request is made to show it. */
export const MATCH_SAMPLES: Record<Lang, { posting: string; result: MatchResult }> = {
  es: { posting: SAMPLE_POSTING_ES, result: SAMPLE_MATCH },
  en: { posting: SAMPLE_POSTING_EN, result: SAMPLE_MATCH_EN },
};
