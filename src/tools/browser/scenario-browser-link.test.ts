import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it } from "vitest";
import { probeVerifyBrowser } from "../verify/verify-browser-test-fixture.js";
import { PlaywrightBackend, scenarioFrameId } from "./playwright-backend.js";
import { checkScenarioState, checkScenarioText, checkScenarioValue } from "./scenario-check.js";

const hint = "Update the internal Playwright frame bridge in playwright-backend.ts";
it.for(["selected box", "static text", "field value", "password"])("checks %s with and without a cross-site frame in real Chromium", { timeout: 30_000 }, async (kind, ctx) => {
  if (!process.env.ATAG_VERIFY_REQUIRE_BROWSER) return ctx.skip("Set ATAG_VERIFY_REQUIRE_BROWSER to probe Chromium");
  const probe = await probeVerifyBrowser({ browser: {
    enabled: true, channel: "chrome", headless: true, cdpUrl: null, connect: "agent", userChromeDataDir: null,
    executablePath: null, noSandbox: false, launchTimeoutMs: 20_000, blockedDomains: [], allowedDomains: [],
  } });
  if ("skipReason" in probe) return ctx.skip(probe.skipReason);
  const browser = await probe.launch();
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(req.url === "/widget" ? "<button>Widget</button>" :
      '<link rel="icon" href="data:,"><label><input type="checkbox" checked>Saved</label><div>Ordine salvato</div>' +
      '<input aria-label="Quantity" value="3"><input type="password" aria-label="Private">' +
      '<div style="height:0;overflow:hidden"><div>Ordine salvato</div></div>' +
      '<span style="position:absolute;width:1px;height:1px;clip:rect(0,0,0,0)">Ordine salvato</span>' +
      '<style>.generated::before,.generated::after{content:"Ordine salvato"}</style><div class="generated"></div>' +
      '<h2 aria-label="Ordine salvato">Heading</h2><p hidden>Ordine salvato</p><p style="opacity:0">Ordine salvato</p>' +
      '<p><input value="Ordine salvato"><input type="password" value="Ordine salvato"><textarea>Ordine salvato</textarea>' +
      '<select><option>Ordine salvato</option></select></p><div contenteditable><p>Ordine salvato</p></div>' +
      (req.url === "/cross" ? '<iframe src="' + widget + '"></iframe>' : ""));
  });
  let widget = "";
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    widget = "http://127.0.0.1:" + port + "/widget";
    const page = await browser.newPage();
    const backend = new PlaywrightBackend({ userDataDir: "", channel: "chrome", headless: true, launchTimeoutMs: 15000 });
    Object.assign(backend, { replayContextOnly: true, requireActivePage: async () => page });
    for (const path of ["/", "/cross"]) {
      await page.goto("http://localhost:" + port + path);
      expect(page.frames().map(frame => frame.url())).toEqual(path === "/" ? [page.url()] : [page.url(), widget]);
      const main = page.mainFrame();
      expect(scenarioFrameId(main, main), hint).toBeTruthy();
      // A renamed pending flag could silently turn a navigation into a stable document.
      const client = main as unknown as { _connection: { toImpl(frame: typeof main): object } };
      expect(client._connection.toImpl(main), hint).toHaveProperty("_pendingDocument");
      if (kind === "field value" || kind === "password") {
        const target = { role: "textbox", name: kind === "password" ? "Private" : "Quantity" } as const;
        const result = checkScenarioValue({ kind: "value", target, value: "3" }, "3", 1, new AbortController().signal,
          async () => {}, () => backend.snapshot({ full: true }), url => backend.scenarioValueState(target, "3", url));
        if (kind === "password") await expect(result).rejects.toThrow(/^passo 1: campo non verificabile$/);
        else await result;
        continue;
      }
      if (kind === "static text") {
        await checkScenarioText({ kind: "text", text: "Ordine salvato" }, 1, new AbortController().signal,
          async () => {}, () => backend.snapshot({ full: true }), (url, text) => backend.scenarioTextState(text, url))
          .catch(cause => { throw new Error(hint, { cause }); });
        continue;
      }
      const target = { role: "checkbox", name: "Saved" } as const;
      await checkScenarioState({ kind: "check", target, state: "checked" }, 1, new AbortController().signal,
        500, async () => {}, () => backend.snapshot({ full: true }),
        (url, explicit) => backend.scenarioCheckedState(target.role, target.name, url, explicit))
        .catch(cause => { throw new Error(hint, { cause }); });
    }
  } finally {
    try { await browser.close(); } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
});
