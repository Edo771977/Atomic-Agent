import type { ToolDescriptor } from "../../prompt/stable-prefix.js";

export const RESEARCH_DEEP_TOOL = "research.deep";
export const RESEARCH_MAX_MINUTES = 2;
export const RESEARCH_DEEP_DESCRIPTOR: ToolDescriptor = {
  name: RESEARCH_DEEP_TOOL,
  summary: "Check quotations against selected static web pages and publish a new scoped Markdown report. Model and budget require operator consent.",
  argsSchema: "{ question: string, sourceUrls: string[], model: string /* provider:model */, budgetUsd: number, maxMinutes?: number /* 1–2 */, judgeContradictions?: boolean }",
  tier: "rare",
};

export const RESEARCH_DEEP_SCHEMA = {
  type: "object",
  properties: {
    question: { type: "string", minLength: 1, maxLength: 2000 },
    sourceUrls: { type: "array", minItems: 1, maxItems: 5, items: { type: "string", maxLength: 2000 } },
    model: { type: "string", description: "Explicit provider:model" },
    budgetUsd: { type: "number", exclusiveMinimum: 0 },
    maxMinutes: { type: "integer", minimum: 1, maximum: RESEARCH_MAX_MINUTES },
    judgeContradictions: { type: "boolean", description: "Label flagged numerical differences with the same approved model" },
  },
  required: ["question", "sourceUrls", "model", "budgetUsd"],
  additionalProperties: false,
};
