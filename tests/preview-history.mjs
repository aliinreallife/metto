// Download preview-results-* artifacts into separate run/attempt directories.
// node tests/preview-history.mjs ./history/*/*/preview-results-*.json
import { readFileSync } from "node:fs";

const files = process.argv.slice(2);
if (!files.length) throw new Error("Supply downloaded preview-results JSON paths");
const history = new Map();
for (const file of files) {
  const { rows, sha, run, attempt } = JSON.parse(readFileSync(file, "utf8"));
  for (const row of rows) {
    const samples = history.get(row.title) ?? new Map();
    samples.set(run + "/" + attempt, { ...row, sha });
    history.set(row.title, samples);
  }
}
const report = Array.from(history, ([title, samples]) => {
  const rows = [...samples.values()];
  const ms = rows.flatMap(row => row.attempts.filter(a => a.status === "passed").map(a => a.ms)).sort((a, b) => a - b);
  const failures = rows.filter(r => ["flaky", "unexpected"].includes(r.outcome));
  const mixed = failures.some(f => f.outcome === "flaky" || rows.some(r => r.sha === f.sha && r.outcome === "expected"));
  return { title, samples: rows.length, failures: failures.length, mixedOnSameCommit: mixed,
    p50ms: ms[Math.ceil(ms.length * 0.5) - 1] ?? null, p95ms: ms[Math.ceil(ms.length * 0.95) - 1] ?? null };
});
console.log(JSON.stringify(report.sort((a, b) => b.failures - a.failures || b.p95ms - a.p95ms), null, 2));
