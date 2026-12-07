import { describe, expect, it } from "vitest";
import type { AtomicAgentConfig } from "../config/index.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";
import { captureOwnCommandRoute } from "./own-command-route.js";

function fixture() {
  const local = { id:"local-llama", kind:"llama-server" as const, model:"fixture" };
  const remote = { id:"cloud", kind:"openai-compatible" as const, defaultChatModel:"remote" };
  const config = { localModels:{managed:{modelId:"fixture"}}, llm:{activeTextProvider:local.id,providers:[local, remote]} };
  const localProvider = {id:local.id,textRequestBaseUrl:"http://localhost:9001/internal"};
  const handles = new Map<string, {id:string;textRequestBaseUrl?:string}>([[local.id,localProvider],[remote.id,{id:remote.id}]]);
  const inputs = {
    config: config as unknown as AtomicAgentConfig,
    candidates:[local.id,remote.id],
    standing:null as string|null,
    registry:{
      get activeTextProviderId() { return config.llm.activeTextProvider; },
      getProvider: (id:string) => handles.get(id) as LlmProvider | undefined,
      getLoadedEntrySnapshot:(id:string) => [local,remote].find(p=>p.id === id),
    },
  };
  return { inputs, config, localProvider, handles, capture:()=>captureOwnCommandRoute(()=>inputs) };
}

describe("reviewed TUI routing", () => {
  it("shows primary and fallback choices with no endpoint paths and rechecks the same live handles", () => {
    const f=fixture(), route=f.capture();
    expect(route.label).toContain("local-llama / fixture");
    expect(route.label).toContain("cloud / remote");
    expect(route.label).not.toContain("internal");
    expect(()=>route.recheck()).not.toThrow();
    f.localProvider.textRequestBaseUrl="http://localhost:9002/other";
    expect(()=>route.recheck()).toThrow(/route changed/i);
    expect(f.capture().label).not.toBe(route.label);
  });
  it.each(["active","fallback","standing","handle","model"] as const)("invalidates a changed %s", change => {
    const f=fixture(), route=f.capture();
    if(change==="active") f.config.llm.activeTextProvider="cloud";
    if(change==="fallback") f.inputs.candidates=["local-llama"];
    if(change==="standing") f.inputs.standing="cloud";
    if(change==="handle") f.handles.set("local-llama",{...f.localProvider});
    if(change==="model") f.config.localModels.managed.modelId="other";
    expect(()=>route.recheck()).toThrow(/route changed/i);
  });
  it("refuses a switch into unpreviewed fusion or a message-dependent router", () => {
    const f=fixture(), route=f.capture();
    Object.assign(f.config.llm,{runMode:{mode:"fusion"}});
    expect(()=>route.recheck()).toThrow(/Fusion/);
    Object.assign(f.config.llm,{runMode:undefined,router:{enabled:true,rules:[{}]}});
    expect(()=>route.recheck()).toThrow(/routing/);
  });
});
it("reviews exactly the per-turn favorite model even when its provider has a different default", () => {
  const f = fixture();
  const favorite = {provider:"cloud",model:"reviewed-model"};
  const route = captureOwnCommandRoute(() => ({...f.inputs, favorite}));
  expect(route.label).toContain("cloud / reviewed-model");
  expect(route.label).not.toContain("local-llama");
  expect(route.label).not.toContain(" / remote");
  favorite.model = "another-model";
  expect(route.recheck).toThrow(/route changed/i);
});
