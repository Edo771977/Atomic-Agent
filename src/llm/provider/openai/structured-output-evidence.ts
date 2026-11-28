/** Pure response-shape evidence, evaluated before diagnostic redaction. */
export function structuredOutputRefused(status: number | null, text: string, sizeRejected: boolean): boolean {
  if (status === 404) return isRoutingRefusal(text);
  return (status === 400 || status === 422) && !JSON_WORD_REQUIRED.test(text) && !sizeRejected && FEATURE_WORDING.test(text);
}

const FEATURE_WORDING =
  /response_format|json_schema|json_object|structured[\s_-]*outputs?/i;
const JSON_WORD_REQUIRED = /must contain the word\W+json/i;
const NO_ENDPOINTS = /no endpoints found/i;
const REQUESTED_PARAMETERS = /requested parameters/i;
const PARAMETER_STEP = /filter by parameters/i;
/** The step before `Filter by Parameters`, then that step: two counts. */
const PARAMETER_STEP_COUNTS =
  /"endpoint_count"\s*:\s*(\d+)\s*\}\s*,\s*\{\s*"step"\s*:\s*"Filter by Parameters"\s*,\s*"endpoint_count"\s*:\s*(\d+)/i;

function isRoutingRefusal(text: string): boolean {
  if (!NO_ENDPOINTS.test(text)) return false;
  if (REQUESTED_PARAMETERS.test(text) || FEATURE_WORDING.test(text)) {
    return true;
  }
  if (!PARAMETER_STEP.test(text)) return false;
  const counts = PARAMETER_STEP_COUNTS.exec(text);
  // Unreadable counts (a reshaped funnel, a cut preview): the step's
  // presence is the evidence, and the confirming retry is the backstop.
  if (!counts) return true;
  return Number(counts[2]) < Number(counts[1]);
}
