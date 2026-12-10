import { expect, it } from "vitest";
import { ApprovalGate } from "./approval-gate.js";
import { withApprovalPresentation } from "./approval-presentation.js";
import { runWithApprovalLedger, type ToolApprovalRecord } from "./approval-ledger.js";
import { maskSecrets } from "../error-reporting/secret-detector.js";

it.each(["low", "medium"] as const)("redacts review input and %s review output before external consumers", async risk => {
  const secret = "inert-sentinel-SECRET-9876", seen: unknown[] = [], events: unknown[] = [], ledger: ToolApprovalRecord[] = [];
  let gate: ApprovalGate; gate = new ApprovalGate({ level: 1, emit: request => { events.push(request); gate.resolve({ approvalId: request.approvalId, approved: true }); } });
  gate.setRiskReviewer({ enabled: () => true, review: async ({ request }) => { seen.push(request); return { risk, reason: secret }; } });
  const result = await runWithApprovalLedger(ledger, () => withApprovalPresentation({
    captureMask: () => text => maskSecrets(text, [{ label: "scenario-parameter", value: secret, exact: true }]), beginWait: () => () => {},
  }, () => gate.request({ sessionId: "s", tool: "browser.click", category: "browser_commit", reason: secret, preview: secret })));
  expect(result.approved).toBe(true); expect(seen).toHaveLength(1);
  expect(JSON.stringify({ seen, events, ledger, result })).not.toContain(secret);
  expect(JSON.stringify(risk === "low" ? ledger : events)).toContain("redacted");
});

it("redacts resolution errors from an outside host and settles the waiting replay", async () => {
  const secret="inert-sentinel-SECRET-9876";let id="";const gate=new ApprovalGate({emit:r=>{id=r.approvalId;}});
  const pending=withApprovalPresentation({captureMask:()=>text=>maskSecrets(text,[{label:"scenario-parameter",value:secret,exact:true}]),beginWait:()=>()=>{}},()=>gate.request({sessionId:"s",tool:"browser.click",category:"browser_commit",reason:"ordinary"}));
  const original=gate.turnWrites.grant;gate.turnWrites.grant=()=>{throw Error(secret);};
  // Host callbacks run outside the replay async scope, but the pending receipt still owns its mask.
  const validity=gate.canGrantTurn;gate.canGrantTurn=()=>true;
  let hostError:unknown;try{gate.resolve({approvalId:id,approved:true,grant:"turn"});}catch(error){hostError=error;}
  gate.turnWrites.grant=original;gate.canGrantTurn=validity;
  const replayError=await pending.catch(error=>error);expect(hostError).toBeInstanceOf(Error);expect(replayError).toBeInstanceOf(Error);
  expect(String(hostError)+String(replayError)).not.toContain(secret);expect(String(hostError)).toContain("redacted");expect(gate.pendingRequestForSession("s")).toBeNull();
});
