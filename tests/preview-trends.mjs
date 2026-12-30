import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const { GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: current, GITHUB_STEP_SUMMARY: summary } = process.env;
const dir = mkdtempSync(join(tmpdir(), "metto-history-"));
function api(path, args = []) {
  return execFileSync("gh", ["api", "repos/" + repo + "/actions/" + path, ...args],
    { maxBuffer: 8 * 1024 * 1024 });
}
// Only accept results produced by this workflow. Bound both API usage and
// decompressed size. Never execute, extract paths or print raw artifacts.
const runs = JSON.parse(api("workflows/e2e.yml/runs?per_page=30", ["--jq", "[.workflow_runs[].id]"]));
const artifacts = JSON.parse(api("artifacts?per_page=100")).artifacts;
const files = [];
const covered = new Set();
const currentShards = new Set();
for (const item of artifacts) {
  const match = /^preview-results-([123])-attempt-(\d+)$/.exec(item.name);
  const run = item.workflow_run?.id;
  if (!match || item.expired || !runs.includes(run) || item.size_in_bytes > 1048576 ||
      Date.parse(item.created_at) < Date.now() - 30 * 86400000) continue;
  const [, shard, attempt] = match;
  const zip = join(dir, item.id + ".zip");
  writeFileSync(zip, api("artifacts/" + item.id + "/zip"));
  const raw = execFileSync("unzip", ["-p", zip, "preview-results-" + shard + ".json"],
    { maxBuffer: 2097152 });
  const result = JSON.parse(raw);
  if (String(result.run) !== String(run) || String(result.shard) !== shard ||
      String(result.attempt) !== attempt || !result.sha) throw Error("Inconsistent preview metadata");
  const file = join(dir, item.id + ".json");
  writeFileSync(file, raw);
  files.push(file);
  covered.add(run);
  if (String(run) === current) currentShards.add(shard);
}
if (!files.length) throw Error("No preview results found");
const rows = JSON.parse(execFileSync(process.execPath, ["tests/preview-history.mjs", ...files],
  { maxBuffer: 4194304 }));
const mixed = rows.filter(r => r.mixedOnSameCommit);
const repeated = rows.filter(r => r.failures >= 2 && !r.mixedOnSameCommit);
const lines = ["## Preview stability", "",
  covered.size + " runs · " + files.length + " reports · " + currentShards.size + "/3 current shards",
  "Window limited to 30 days, 30 latest workflow runs and 100 newest repository artifacts.",
  "Mixed outcomes on the same commit: " + mixed.length + ". Other repeated failures: " + repeated.length + ".", ""];
for (const row of [...mixed, ...repeated].slice(0, 20)) {
  const name = row.title.replace(/[^\p{L}\p{N} .()›/_-]/gu, " ").slice(0, 180);
  const line = (row.mixedOnSameCommit ? "Intermittent" : "Repeated failure") +
    " (" + row.failures + "/" + row.samples + ") " + name;
  console.log("::warning::" + line);
  lines.push("- " + line);
}
appendFileSync(summary, lines.join("\n") + "\n");
if (currentShards.size !== 3) throw Error("Incomplete current preview reports");

