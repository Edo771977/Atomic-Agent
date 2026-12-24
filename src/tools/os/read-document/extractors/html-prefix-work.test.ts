import { expect, it } from "vitest";
import { FragmentBudget } from "./fragment-budget.js";
import { boundedHtmlToMarkdown } from "./html-markdown.js";

const prefix = "A".repeat(280_000);
const siblings = "<b>x</b><i>y</i>".repeat(2_900);
const link = '<a href="/detail">Tail</a>';

it("bounds cumulative prefix scans below the single-group width limit", () => {
  const budget = new FragmentBudget();
  const wide = "<div>" + prefix + siblings + link + "</div>";
  const warnings: string[] = [];
  const render = (html: string) => boundedHtmlToMarkdown(html, warnings, false, budget).text;
  expect(render(wide)).toContain("[Tail](/detail)");
  expect(warnings).toEqual([]);
  expect(render(wide)).toContain("Tail");
  expect(warnings).toContainEqual(expect.stringMatching(/budget exhausted.*plain text/i));
  expect(render(link)).toBe("[Tail](/detail)");
});

it("does not charge a long text in a different group or after the siblings", () => {
  const budget = new FragmentBudget();
  const warnings: string[] = [];
  for (const html of [
    "<div>" + prefix + "</div><div>" + siblings + link + "</div>",
    "<div>" + siblings + prefix + link + "</div>",
  ]) {
    for (let i = 0; i < 2; i++) {
      expect(boundedHtmlToMarkdown(html, warnings, false, budget).text).toContain("[Tail](/detail)");
    }
  }
  expect(warnings).toEqual([]);
});
