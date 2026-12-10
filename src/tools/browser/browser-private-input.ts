/** Host-only sensitivity receipt; never a model argument or serialized state. */
import { AsyncLocalStorage } from "node:async_hooks";
const sensitivity = new AsyncLocalStorage<boolean>();
export const isPrivateBrowserInput = () => sensitivity.getStore() === true;
export const withPrivateBrowserInput = <T>(sensitive: boolean, run: () => T): T => sensitivity.run(sensitive, run);
