import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(new URL("../.github/" + file, import.meta.url), "utf8");

it("keeps prefilled issue links open alongside the structured bug report", () => {
  expect(parse(read("ISSUE_TEMPLATE/config.yml")).blank_issues_enabled).toBe(true);
  const form = parse(read("ISSUE_TEMPLATE/bug.yml"));
  const required = form.body.filter((field: { validations?: { required?: boolean } }) => field.validations?.required);
  expect(required.map((field: { id: string }) => field.id)).toEqual(expect.arrayContaining(["version", "os", "steps", "surface"]));
  expect(form.body.find((field: { id?: string }) => field.id === "logs").validations.required).toBe(false);
});
