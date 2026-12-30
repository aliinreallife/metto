import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const temp = process.env.RUNNER_TEMP;
const executable = join(temp, "lab/node_modules/.bin/lighthouse");
const samples = [];
const summary = ["## /route · Lighthouse median of three cold runs per build", "",
  "| Device | Metric | Base | PR | Regression if increase exceeds |", "|---|---|---:|---:|---:|"];
const regressions = [];

function measure(device, port, index) {
  const file = join(temp, "report-" + device + "-" + port + "-" + index + ".json");
  execFileSync(executable, ["http://127.0.0.1:" + port + "/route",
    "--only-categories=performance", "--quiet", "--output=json", "--output-path=" + file,
    "--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage",
    ...(device === "desktop" ? ["--preset=desktop"] : [])], { stdio: "inherit" });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const { audits } = report;
  const bytes = type => audits["resource-summary"].details.items.find(r => r.resourceType === type)?.transferSize;
  if (report.runtimeError || report.categories.performance.score == null ||
      new URL(report.finalDisplayedUrl).pathname !== "/route") throw Error("Invalid planner audit");
  const values = {
    score: report.categories.performance.score * 100,
    TBTms: audits["total-blocking-time"].numericValue,
    LCPms: audits["largest-contentful-paint"].numericValue,
    CLS: audits["cumulative-layout-shift"].numericValue,
    JSbytes: bytes("script"), CSSbytes: bytes("stylesheet"),
  };
  if (!Object.values(values).every(Number.isFinite) || values.JSbytes <= 0) throw Error("Missing planner metrics");
  console.log(device, port, index, JSON.stringify(values));
  samples.push({ device, port, index, values });
  writeFileSync("planner-metrics.json", JSON.stringify(samples, null, 2));
}

for (const device of ["mobile", "desktop"]) {
  // Alternate order to limit runner drift and keep each navigation isolated.
  for (let i = 0; i < 3; i++) {
    for (const port of (i % 2 ? [3200, 3100] : [3100, 3200])) measure(device, port, i);
  }
  const median = (port, field) => samples.filter(s => s.device === device && s.port === port)
    .map(s => s.values[field]).sort((a, b) => a - b)[1];
  for (const field of ["score", "TBTms", "LCPms", "CLS", "JSbytes", "CSSbytes"]) {
    const base = median(3100, field), pr = median(3200, field);
    const budget = { score: 5, TBTms: Math.max(100, base * 0.25), LCPms: Math.max(300, base * 0.25),
      CLS: 0.05, JSbytes: 10240, CSSbytes: 2048 }[field];
    const delta = field === "score" ? base - pr : pr - base;
    const fmt = n => String(Number(n.toFixed(3)));
    summary.push("| " + [device, field, fmt(base), fmt(pr), (field === "score" ? "drop of " : "") + fmt(budget)].join(" | ") + " |");
    if (delta > budget + 1e-6) regressions.push(device + " " + field + " changed from " + fmt(base) + " to " + fmt(pr));
    if ((field === "score" && pr < (device === "mobile" ? 95 : 99)) || (field === "TBTms" && pr > 200)) {
      console.log("::warning::" + device + " " + field + " outside target at " + fmt(pr));
    }
  }
}
appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
for (const message of regressions) console.log("::error::" + message);
if (regressions.length) process.exitCode = 1;
