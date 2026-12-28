import type { FullConfig, FullResult, Reporter, Suite } from "@playwright/test/reporter";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

export default class PreviewResults implements Reporter {
  private suite!: Suite;

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  async onEnd(result: FullResult) {
    const shard = Number(process.env.PREVIEW_SHARD);
    const plan = JSON.parse(readFileSync("preview-plan.json", "utf8"))[shard - 1];
    const tests = this.suite.allTests();
    const rows = tests.map(test => ({
      title: test.titlePath().filter(Boolean).join(" › "),
      outcome: test.outcome(),
      attempts: test.results.map(r => ({ status: r.status, ms: r.duration })),
      ms: test.results.reduce((sum, r) => sum + r.duration, 0),
    })).sort((a, b) => b.ms - a.ms);
    // Allow-list only timings and test names. No URLs, headers or errors.
    const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt, PREVIEW_SHA: sha } = process.env;
    writeFileSync(`preview-results-${shard}.json`, JSON.stringify({ run, attempt, sha, shard, rows }));
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) {
      const flagged = rows.filter(r => r.outcome !== "expected");
      const lines = [...new Set([...flagged, ...rows.slice(0, 5)])].map(r =>
        "- " + r.outcome + " · " + r.ms + " ms · " + r.title.replace(/[<>\r\n]/g, " "));
      appendFileSync(summary, [
        "### Preview shard " + shard + " · attempt " + attempt,
        rows.length + " collected, " + flagged.length + " unexpected, flaky or skipped. Showing these and the five slowest.", "",
        ...lines, "",
      ].join("\n"));
    }
    if (!isDeepStrictEqual(tests.map(t => t.id).sort(), plan.ids.sort())) {
      console.error("Preview inventory differs from Playwright discovery");
      return { status: "failed" as const };
    }
    return { status: result.status };
  }
}
