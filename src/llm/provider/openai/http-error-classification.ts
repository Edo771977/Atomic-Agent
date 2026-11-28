import type { TemperatureLesson } from "./allowed-temperature.js";
import type { ToolSchemaError } from "./tool-schema-rejection.js";
import type { RequestSizeEvidence } from "../../reliability/request-size-evidence.js";
import type { LocalBadRequestKind } from "./local-bad-request.js";

export interface HttpErrorClassification {
  temperature?: TemperatureLesson;
  size: RequestSizeEvidence;
  structuredOutput: boolean;
  toolSchema: ToolSchemaError | null;
  invalidSampling: string | null;
  nativeShape: boolean;
  localKind: LocalBadRequestKind | null;
  localAdvice?: string;
}

// Private control evidence, computed before redaction. No raw body/message or
// credential is retained, and schema pointers never become error properties.
const classifications = new WeakMap<object, HttpErrorClassification>();
export function setHttpErrorClassification(error: object, value: HttpErrorClassification): void {
  classifications.set(error, value);
}
export function httpErrorClassification(error: unknown): HttpErrorClassification | undefined {
  return error !== null && typeof error === "object" ? classifications.get(error) : undefined;
}
export function httpErrorClassificationInChain(error: unknown): HttpErrorClassification | undefined {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const value = httpErrorClassification(current);
    if (value !== undefined) return value;
    current = current.cause;
  }
  return undefined;
}
