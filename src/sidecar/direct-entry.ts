import { pathToFileURL } from "node:url";

/** Library imports have no matching entry path and must not bootstrap. */
export function isDirectEntry(moduleUrl: string, entryPath: string | undefined): boolean {
  return entryPath !== undefined && moduleUrl === pathToFileURL(entryPath).href;
}
