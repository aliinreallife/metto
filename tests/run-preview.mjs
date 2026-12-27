import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = ["exec", "playwright", "test", "--grep-invert", "@local-only"];
const run = (...extra) => execFileSync("pnpm", [...args, ...extra], { stdio: "inherit" });
run("--list", "--reporter=./tests/preview-plan.ts");
const groups = JSON.parse(readFileSync("preview-plan.json", "utf8"));
const ids = groups.flatMap(group => group.ids);
if (groups.some(group => !group.ids.length) || ids.length !== new Set(ids).size) {
  throw new Error("Empty or overlapping preview shards");
}
const group = groups[Number(process.env.PREVIEW_SHARD) - 1];
console.log("Preview inventory:", ids.length, "tests. This shard:", group.ids.length, group.files);
// Playwright's positional arguments are regular expressions, not literal paths.
const filters = group.files.map(file => "/" + file.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "$");
run("--reporter=list,github,./tests/preview-results.ts", ...filters);
