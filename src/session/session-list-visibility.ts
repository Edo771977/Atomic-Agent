import { FUSION_WORKER_ID_PREFIX, FUSION_WORKER_METADATA_KEY } from "./fusion-worker-session.js";

// Public lists mirror classifySessionForSearch's metadata rules, while incognito
// follows normalized session privacy (objects and legacy arrays). Apply after
// json_valid(payload), before LIMIT or projecting titles/first messages.
const flags = [FUSION_WORKER_METADATA_KEY, "subagent", "private", "hidden", "withheld"];
export const SESSION_LIST_VISIBLE_SQL = [
  "json_type(payload, '$.incognito') IS NOT 'object'",
  "json_type(payload, '$.incognito') IS NOT 'array'",
  `substr(id, 1, ${FUSION_WORKER_ID_PREFIX.length}) <> '${FUSION_WORKER_ID_PREFIX}'`,
  "json_type(payload, '$.metadata.internal') IS NOT 'true'",
  ...flags.map(key => `(json_type(payload, '$.metadata.${key}') IS NULL OR json_type(payload, '$.metadata.${key}') IN ('null', 'false'))`),
].join("\n   AND ");
