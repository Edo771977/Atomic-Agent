import { afterEach, expect, it } from "vitest";
import { chromium, type Browser } from "playwright-core";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { BrowserRequestGuard } from "./browser-request-guard.js";
import { findChromeExecutable } from "./find-chrome-executable.js";
let browser: Browser | undefined, root: string | undefined;
afterEach(async () => { await browser?.close(); if (root) { if (dirname(root) !== process.cwd()) throw Error("Fixture cleanup escaped checkout."); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } }, 30000);
it("keeps the file popup guard after reconnecting to a new Chromium instance", async () => {
  root = mkdtempSync(join(process.cwd(), "browser reconnect ")); const work = join(root, "nested project"); mkdirSync(work);
  const inside = pathToFileURL(join(work, "ordinary.html")).href, outside = pathToFileURL(join(root, "outside.html")).href;
  writeFileSync(join(work, "ordinary.html"), "<p>ordinary</p><script>globalThis.ordinaryReconnectReady=1</script>"); writeFileSync(join(root, "outside.html"), "<p>outside-reconnect-sentinel</p><script>console.log('outside-reconnect-executed')</script>");
  const guard = new BrowserRequestGuard(() => true); guard.update({ policy: { blockedDomains: [], allowedDomains: [], localPages: url => url === outside ? "outside" : null }, reader: { sessionId: "reconnect", workingDir: work } });
  const executablePath = process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? findChromeExecutable({ channel: "chrome" })?.path;
  if (!executablePath) throw Error("A native Chromium executable is required.");
  for (let connection = 0; connection < 2; connection++) {
    browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX !== "1" });
    const context = await browser.newContext(), page = await context.newPage(), messages: string[] = []; context.on("console", message => messages.push(message.text()));
    await guard.bind(page); await page.goto(inside); expect(await page.locator("p").innerText()).toBe("ordinary");
    const [ordinaryPopup] = await Promise.all([context.waitForEvent("page"), page.evaluate(url => (globalThis as any).open(url), inside)]);
    await ordinaryPopup.waitForLoadState("load"); expect(await ordinaryPopup.locator("p").innerText()).toBe("ordinary"); expect(await ordinaryPopup.evaluate(() => (globalThis as any).ordinaryReconnectReady)).toBe(1); await ordinaryPopup.close();
    const [popup] = await Promise.all([context.waitForEvent("page"), page.evaluate(url => (globalThis as any).open(url), outside)]);
    await popup.waitForLoadState("load").catch(() => undefined);
    expect(messages).not.toContain("outside-reconnect-executed"); expect(await popup.locator("body").innerText().catch(() => "")).not.toContain("outside-reconnect-sentinel");
    await browser.close();
  }
}, 30000);
