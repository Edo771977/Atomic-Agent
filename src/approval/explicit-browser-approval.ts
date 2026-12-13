/** Host-only consumer scope. No model argument, durable policy or global level mutation. */
import { AsyncLocalStorage } from "node:async_hooks";
const scope = new AsyncLocalStorage<boolean>();
export const withExplicitBrowserApprovals = <T>(run: () => T): T => scope.run(true, run);
export const requiresExplicitBrowserApproval = (tool: string, category: string): boolean =>
  scope.getStore() === true && (tool.startsWith("browser.") || category.startsWith("browser_"));
