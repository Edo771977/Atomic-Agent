import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  "fork-ref": { type: "string", default: "origin/main" },
  "upstream-ref": { type: "string" },
  format: { type: "string", default: "json" },
} });
if (!["json", "markdown"].includes(values.format)) throw new Error("--format must be json or markdown");

function run(args, allowed = [0]) {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (!allowed.includes(result.status)) throw new Error(`git ${args[0]}: ${result.stderr}`);
  return result;
}
const git = (...args) => run(args).stdout.trimEnd();
const resolve = ref => git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}");
if (!values["upstream-ref"]) {
  if (!git("remote").split(/\r?\n/).includes("upstream")) throw new Error("Provide --upstream-ref when the upstream remote is absent");
  // Ignore opportunistic mappings and update only the upstream tracking ref.
  git("fetch", "--refmap=", "--no-tags", "--no-write-fetch-head", "upstream", "+refs/heads/main:refs/remotes/upstream/main");
}
const upstream = resolve(values["upstream-ref"] ?? "refs/remotes/upstream/main");
const fork = resolve(values["fork-ref"]);
const base = git("merge-base", fork, upstream);
const forkTree = git("rev-parse", fork + "^{tree}");
const cherry = new Map(git("cherry", fork, upstream, base).split(/\r?\n/).filter(Boolean).map(line => [line.slice(2), line[0]]));
const range = base + ".." + upstream;
const history = git("log", "--topo-order", "--format=%H%x09%P%x09%s", range).split(/\r?\n/).filter(Boolean);
const mainline = new Set(git("rev-list", "--first-parent", range).split(/\r?\n/));
const merges = new Map();
const commits = [];
for (const line of history) {
  const [sha, parents, ...rest] = line.split("\t");
  const title = rest.join("\t");
  const [first, ...sides] = parents.split(" ");
  const match = title.match(/^Merge pull request #(\d+)\b/i) ?? title.match(/\(#(\d+)\)\s*$/);
  const pr = match ? Number(match[1]) : merges.get(sha);
  // A merge's PR describes its side history, never its first-parent mainline.
  if (merges.has(sha) && !mainline.has(first) && !merges.has(first)) merges.set(first, merges.get(sha));
  if (sides.length) {
    for (const side of sides) if (pr) merges.set(side, pr);
  } else if (cherry.get(sha) === "+") commits.push({ sha, title, pr: pr ?? null });
}
commits.reverse();

const triagePath = "docs/user/upstream-2026-11-triage.md";
const triage = git("ls-tree", fork, "--", triagePath) ? git("show", fork + ":" + triagePath) : "";
const byPr = new Map(), bySha = new Map();
let section = "";
for (const line of triage.split(/\r?\n/)) {
  if (/^#{2,3} /.test(line)) section = line.replace(/^#+ /, "");
  if (!line.startsWith("|")) continue;
  const fields = line.split("|").slice(1, -1).map(s => s.trim());
  const prMatch = fields[0]?.match(/github\.com\/AtomicBot-ai\/atomic-agent\/pull\/(\d+)/i);
  if (!prMatch) continue;
  const pr = Number(prMatch[1]), note = { section, decision: fields.at(-1) };
  byPr.set(pr, note);
  for (const sha of (fields[1] ?? "").split(/<br>\s*(?:M|MB|INT):/i)[0].match(/[a-f0-9]{40}/g) ?? []) bySha.set(sha, { pr, note });
}
const restricted = {
  "#307/#320": /^src\/(?:tools\/(?:os\/shell|verify\/)|policy\/|approval\/)/,
  "#334": /^src\/tools\/(?:os\/git|read-scope)\//,
  "#337": /^src\/local-llm\/(?:server\/|core\/core-process-identity)/,
  "#339": /^src\/(?:agent\/(?:step|docs\/recovery\.md$)|llm\/grammar\/)/,
  "#341": /^src\/(?:cli\/(?:run|headless)|session\/|import\/)/,
};
const exclusive = ["imap-mail", "telephony"];
const counts = { identical: [...cherry.values()].filter(s => s === "-").length, presente: 0, pulito: 0, conflitto: 0 };
const byArea = Object.create(null), byPullRequest = Object.create(null);
function count(table, key, status) {
  const row = table[key] ??= { presente: 0, pulito: 0, conflitto: 0 };
  row[status]++;
}
for (const c of commits) {
  const result = run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "--merge-base=" + c.sha + "^", fork, c.sha], [0, 1]);
  const [tree, ...paths] = result.stdout.split("\0");
  c.status = result.status === 1 ? "conflitto" : tree === forkTree ? "presente" : "pulito";
  c.conflicts = paths.filter(Boolean);
  // Disabling rename detection includes both endpoints for the path restrictions.
  c.files = run(["diff-tree", "--no-commit-id", "--no-renames", "--name-only", "-r", "-z", c.sha + "^", c.sha]).stdout.split("\0").filter(Boolean);
  const row = bySha.get(c.sha);
  c.pr = row?.pr ?? c.pr;
  c.triage = byPr.get(c.pr) ?? row?.note ?? null;
  c.blockedBy = Object.entries(restricted).filter(([, re]) => c.files.some(f => re.test(f))).map(([k]) => k);
  c.exclusive = exclusive.filter(area => c.files.some(f => f.startsWith("src/" + area + "/")));
  c.exclusionReasons = Object.fromEntries(c.exclusive.map(area => [area,
    area === "imap-mail" ? "fuori identità — #475" : "decisione del proprietario — #475",
  ]));
  c.areas = [...new Set(c.files.map(f => f.match(/^src\/(tools\/[^/]+|llm\/provider|[^/]+)/)?.[1] ?? (f.includes("/") ? f.split("/")[0] : "root")))].sort();
  counts[c.status]++;
  count(byPullRequest, c.pr ?? "unknown", c.status);
  for (const area of c.areas) count(byArea, area, c.status);
}
const report = { base, fork, upstream, total: cherry.size, counts, byArea, byPullRequest, commits };
if (values.format === "json") console.log(JSON.stringify(report, null, 2));
else {
  console.log(`# Stato degli import\n\nFork \`${fork}\` · Upstream \`${upstream}\` · Base \`${base}\`\n\nTotale ${report.total}. Patch identiche ${counts.identical}.\n`);
  for (const [label, rows] of [["Stato", { Totale: counts }], ["Area", byArea], ["PR upstream", byPullRequest]]) {
    console.log(`| ${label} | Presente | Pulito | Conflitto |\n|---|---:|---:|---:|`);
    for (const [key, row] of Object.entries(rows)) console.log(`| ${key} | ${row.presente} | ${row.pulito} | ${row.conflitto} |`);
    console.log("");
  }
}
