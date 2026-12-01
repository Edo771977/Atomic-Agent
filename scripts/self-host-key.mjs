// Image-only preparation; real arguments still go unchanged to the CLI.
import { parseArgs } from "../dist/cli/serve-args.js";
import { resolveServeApiKey } from "../dist/cli/serve-api-key.js";
import { AGENT_TOOL_CHILD_ENV } from "../dist/sandbox/command-env.js";

const args = process.argv.slice(2);
if (args[0] === "serve") {
  if (process.env.ATOMIC_AGENT_API_KEY !== undefined) {
    process.stderr.write("self-host: use the protected serve key file; environment credentials are refused\n");
    process.exitCode = 1;
  } else if (process.env[AGENT_TOOL_CHILD_ENV] !== undefined) {
    process.stderr.write("self-host: start serve from the operator's terminal, outside an agent tool process\n");
    process.exitCode = 1;
  } else {
    const index = args.indexOf("--api-key-file");
    if (index >= 1 && args[index + 1] === "/data/serve-api.key") {
      // Validate before creating anything. Stdin is only a parser substitute
      // for our not-yet-created file; no stdin is read and argv is not changed.
      const validation = args.slice(1);
      validation.splice(index - 1, 2, "--api-key-stdin");
      const parsed = parseArgs(validation);
      if (!("error" in parsed) && !("help" in parsed)) {
        const result = resolveServeApiKey(null, "/data");
        if ("error" in result) {
          process.stderr.write("self-host: " + result.error + "\n");
          process.exitCode = 1;
        }
      }
    }
  }
}
