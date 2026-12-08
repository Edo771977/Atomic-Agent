import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import * as ts from "typescript";
import { expect, it } from "vitest";

interface Entry { key: string; hash: string }
const ingress = new Set(["runTurn", "executeTurn", "driveTurn", "driveTurnUntraced", "runRound", "runOneTurn", "onMessageSubmitted", "sendUserMessage", "onUserMessage"]);
const producers = new Set(["prepareInvocationText", "projectContinueMessage", "projectFollowup", "buildGoalKickoffMessage", "buildGoalContinuationMessage"]);
function nameOf(node: ts.Node): string {
  if (!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node)) return "";
  return ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : "";
}
function calleeName(node: ts.Expression): string {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return calleeName(node.expression);
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return ["call", "apply", "bind"].includes(node.name.text) ? calleeName(node.expression) : node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) return node.argumentExpression.text;
  return "";
}
function scan(path: string, input: string): Entry[] {
  const text = input.replaceAll("\r\n", "\n");
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const rows: Entry[] = [], counts = new Map<string, number>();
  function context(node: ts.Node): string {
    for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
      if (ts.isFunctionLike(p)) {
        if (p.name) return p.name.getText(source);
        if (p.parent && ts.isVariableDeclaration(p.parent)) return p.parent.name.getText(source);
        if (p.parent && ts.isPropertyAssignment(p.parent)) return p.parent.name.getText(source);
      }
    }
    return "<module>";
  }
  function origins(base: ts.Node): unknown[] {
    const values: unknown[] = [];
    function visit(p: ts.Node): void {
      if (["origin", "userMessageOrigin"].includes(nameOf(p))) {
        const guards: string[] = [];
        for (let a: ts.Node | undefined = p.parent; a && a !== base; a = a.parent) {
          if (ts.isConditionalExpression(a)) guards.push(a.condition.getText(source));
          if (ts.isIfStatement(a)) guards.push(a.expression.getText(source));
        }
        values.push([p.getText(source), guards]);
      }
      ts.forEachChild(p, visit);
    }
    visit(base); return values;
  }
  function visit(node: ts.Node): void {
    let kind = "", detail: unknown;
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      if (ingress.has(name) || name === "send" && /tui\/goal\//.test(path)) {
        kind = "call:" + name;
        detail = [node.expression.getText(source), node.arguments.slice(0, 2).map(arg => ts.isObjectLiteralExpression(arg) ? "<options>" : arg.getText(source)), origins(node)];
      }
    }
    if (ts.isObjectLiteralExpression(node) && node.properties.some(p => nameOf(p) === "userMessage" ||
      nameOf(p) === "role" && ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer) && p.initializer.text === "user")) {
      kind = "message-object";
      detail = [node.properties.filter(p => ["userMessage", "role", "text", "content"].includes(nameOf(p))).map(p => p.getText(source)), origins(node)];
    }
    if (ts.isFunctionDeclaration(node) && node.name && producers.has(node.name.text)) {
      kind = "producer:" + node.name.text; detail = node.getText(source);
    }
    if (kind) {
      const prefix = `${path}|${context(node)}|${kind}`, index = (counts.get(prefix) ?? 0) + 1;
      counts.set(prefix, index);
      rows.push({ key: `${prefix}|${index}`, hash: createHash("sha256").update(JSON.stringify(detail)).digest("hex") });
    }
    ts.forEachChild(node, visit);
  }
  visit(source); return rows;
}
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) :
    /\.(ts|tsx)$/.test(entry.name) && !/(?:\.test\.|\.d\.ts$|test-fixtures|test-helpers)/.test(entry.name) ? [join(dir, entry.name)] : []);
}
function drift(current: Entry[], reviewed: Entry[]): string[] {
  const known = new Map(reviewed.map(entry => [entry.key, entry.hash]));
  return current.filter(entry => known.get(entry.key) !== entry.hash).map(entry => entry.key);
}
it("inventories every production message constructor, ingress and reviewed origin guard", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const actual = files(root).flatMap(path => scan("src/" + relative(root, path).replaceAll("\\", "/"), readFileSync(path, "utf8")))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const reviewed: Entry[] = JSON.parse(readFileSync(new URL("./message-origin-inventory.json", import.meta.url), "utf8"));
  expect(actual).toEqual(reviewed);
});
it.each([
  'runtime.runTurn(session, "@new.txt");',
  'runtime["runTurn"](session, "@new.txt");',
  '(runtime.runTurn)(session, "@new.txt");',
  'const message = { userMessage: "@new.txt" };',
  'const message = { role: "user", content: "@new.txt" };',
])("a new unmarked generated message fails the guard: %s", source => {
  expect(drift(scan("src/runtime/unreviewed.ts", source), [])).not.toEqual([]);
});
it("removing runtime origin or its condition fails even at a known ingress", () => {
  const path = "src/runtime/known.ts";
  const before = scan(path, 'runtime.runTurn(session, text, {...(generated ? {userMessageOrigin:"runtime"} : {})});');
  for (const source of ['runtime.runTurn(session, text, {});', 'runtime.runTurn(session, text, {...(other ? {userMessageOrigin:"runtime"} : {})});']) {
    expect(drift(scan(path, source), before)).not.toEqual([]);
  }
});
