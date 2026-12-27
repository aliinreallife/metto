import type { Reporter, Suite, FullConfig } from "@playwright/test/reporter";
import { relative } from "node:path";
import { writeFileSync } from "node:fs";
import weights from "./preview-weights.json";

// --list sees the exact preview filters without running global setup.
// Seconds from hosted run 52067334782, prorated for split suites and
// discounted for the simulated retry. Estimates only affect scheduling.
export default class PreviewPlan implements Reporter {
  onBegin(_config: FullConfig, suite: Suite) {
    const files = new Map<string, string[]>();
    for (const test of suite.allTests()) {
      const file = relative(process.cwd(), test.location.file);
      const ids = files.get(file) ?? [];
      ids.push(test.id);
      files.set(file, ids);
    }
    const seconds: Record<string, number> = weights;
    const groups = Array.from({ length: 3 }, () => ({
      seconds: 0, files: [] as string[], ids: [] as string[],
    }));
    const jobs = Array.from(files, ([file, ids]) => ({
      file, ids, cost: seconds[file.slice("tests/".length, -".spec.ts".length)] ?? ids.length * 3,
    }));
    // Longest first, stable tie breaks across runners. Never split a file.
    for (const job of jobs.sort((a, b) => b.cost - a.cost || a.file.localeCompare(b.file))) {
      const group = groups.reduce((a, b) => a.seconds <= b.seconds ? a : b);
      group.files.push(job.file);
      group.ids.push(...job.ids);
      group.seconds += job.cost;
    }
    writeFileSync("preview-plan.json", JSON.stringify(groups));
  }
}
