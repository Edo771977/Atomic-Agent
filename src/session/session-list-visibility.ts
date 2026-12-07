import { FUSION_WORKER_ID_PREFIX, FUSION_WORKER_METADATA_KEY } from "./fusion-worker-session.js";

// Public lists mirror classifySessionForSearch's metadata rules, while incognito
// follows normalized session privacy (objects and legacy arrays). Apply after
// json_valid(payload), before LIMIT or projecting titles/first messages.
const flags = ["subagent", "private", "hidden", "withheld"];
// Match readFusionWorkerMeta: the shared key can also hold the operator's
// preferred-worker setting. Only nonempty parent/task strings prove identity.
const workerPath = `$.metadata.${FUSION_WORKER_METADATA_KEY}`;
const validWorkerStamp = [
  `json_type(payload, '${workerPath}') IS 'object'`,
  `json_type(payload, '${workerPath}.parentSessionId') IS 'text'`,
  `length(json_extract(payload, '${workerPath}.parentSessionId')) > 0`,
  `json_type(payload, '${workerPath}.taskId') IS 'text'`,
  `length(json_extract(payload, '${workerPath}.taskId')) > 0`,
].join(" AND ");
export const SESSION_LIST_VISIBLE_SQL = [
  "json_type(payload, '$.incognito') IS NOT 'object'",
  "json_type(payload, '$.incognito') IS NOT 'array'",
  `substr(id, 1, ${FUSION_WORKER_ID_PREFIX.length}) <> '${FUSION_WORKER_ID_PREFIX}'`,
  `NOT (${validWorkerStamp})`,
  "json_type(payload, '$.metadata.internal') IS NOT 'true'",
  ...flags.map(key => `(json_type(payload, '$.metadata.${key}') IS NULL OR json_type(payload, '$.metadata.${key}') IN ('null', 'false'))`),
].join("\n   AND ");
