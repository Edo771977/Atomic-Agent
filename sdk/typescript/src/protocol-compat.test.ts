import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import ts from "typescript";

import { HOST_REQUEST_TYPES, SIDECAR_EVENT_TYPES } from "./protocol.js";
import { REQUEST_ERROR_MESSAGES } from "./transport.js";
import { REQUEST_ERROR_MESSAGES as FORK_ERRORS } from "../../../src/sidecar/request-error.js";

// The SDK mirrors the sidecar's wire types instead of importing them (it
// must install on its own). This reads the source of truth and fails when
// the request or event names drift, so the mirror is updated in the same
// change as src/sidecar/sidecar-events.ts.
const SOURCE = fileURLToPath(
  new URL("../../../src/sidecar/sidecar-events.ts", import.meta.url),
);

function unionMembers(source: string, typeName: string): string[] {
  const match = new RegExp(`export type ${typeName} =([^;]+);`).exec(source);
  if (!match?.[1]) throw new Error(`${typeName} not found in sidecar-events.ts`);
  return [...match[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1] as string);
}

describe("protocol mirror", () => {
  const source = readFileSync(SOURCE, "utf8");

  it("lists the same host request types as the sidecar", () => {
    expect([...HOST_REQUEST_TYPES].sort()).toEqual(
      unionMembers(source, "HostRequestType").sort(),
    );
  });

  it("lists the same event types as the sidecar", () => {
    expect([...SIDECAR_EVENT_TYPES].sort()).toEqual(
      unionMembers(source, "SidecarEventType").sort(),
    );
  });

  it("preserves the fork's core payload shapes, approval categories and risk levels", () => {
    function declarations(paths: string[]) {
      const declarations = new Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>();
      for (const path of paths) {
        const file = ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
        for (const node of file.statements) {
          if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) declarations.set(node.name.text, node);
        }
      }
      const printer = ts.createPrinter({ removeComments: true });
      function shape(node: ts.Node): unknown {
        if (ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)) return node.members.map(member => {
          if (!ts.isPropertySignature(member) || !member.type || !member.name) throw new Error("Unsupported wire member");
          return [member.name.getText(), !!member.questionToken, shape(member.type)];
        }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
        if (ts.isTypeAliasDeclaration(node)) return shape(node.type);
        if (ts.isArrayTypeNode(node)) return ["array", shape(node.elementType)];
        if (ts.isUnionTypeNode(node)) return node.types.map(shape).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        if (ts.isTypeReferenceNode(node)) {
          if (node.typeName.getText() === "Array") return ["array", shape(node.typeArguments![0]!)];
          const target = declarations.get(node.typeName.getText());
          if (target) return shape(target);
        }
        return printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile()).replace(/\s/g, "");
      }
      return (name: string) => {
        const node = declarations.get(name);
        if (!node) throw new Error(`Missing wire type ${name}`);
        return shape(node);
      };
    }
    const fork = declarations(["../../../src/sidecar/sidecar-events.ts", "../../../src/approval/approval-level.ts",
      "../../../src/approval/risk-review.ts", "../../../src/approval/user-question.ts"]);
    const sdk = declarations(["./protocol.ts"]);
    for (const name of ["StartSessionPayload", "SendMessagePayload", "ApprovalResponsePayload", "ApprovalRequestPayload", "UserQuestion"]) {
      expect(sdk(name), name).toEqual(fork(name));
    }
  });

  it("uses exactly the fork's closed request-error vocabulary", () => {
    expect(REQUEST_ERROR_MESSAGES).toEqual(FORK_ERRORS);
  });

  it("keeps the package private, with a separate build in both CI test jobs", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(pkg.private).toBe(true);
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(Object.keys(pkg.scripts).sort()).toEqual(["build", "test", "typecheck:tests"]);
    const workflow = readFileSync(new URL("../../../.github/workflows/test.yml", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(workflow.match(/npm run build --prefix sdk\/typescript/g)).toHaveLength(2);
    expect(workflow.match(/npm run typecheck:tests --prefix sdk\/typescript/g)).toHaveLength(2);
    expect(workflow.match(/ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT: "1"/g)).toHaveLength(2);
    for (const section of [workflow.split("  test:")[1]!.split("  offline-smoke:")[0]!, workflow.split("  windows-core:")[1]!]) {
      const rootBuild = section.indexOf("run: npm run build\n");
      const sdkBuild = section.indexOf("run: npm run build --prefix sdk/typescript");
      const types = section.indexOf("run: npm run typecheck:tests --prefix sdk/typescript");
      expect(rootBuild).toBeGreaterThan(0); expect(sdkBuild).toBeGreaterThan(rootBuild); expect(types).toBeGreaterThan(sdkBuild);
    }
  });
});
