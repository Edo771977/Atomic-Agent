// Compatibility module for the upstream report readers. There is one bounded
// parser/writer implementation, owned by the protected history store.
export { readUsageHistory, readUsageHistoryForWrite, parseUsageHistory, pruneUsageHistory } from "./usage-history.js";
export { cleanUsageNumber as cleanNumber } from "./usage-history-projection.js";
