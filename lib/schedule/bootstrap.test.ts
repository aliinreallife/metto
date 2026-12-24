import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LineScheduleData } from "../schedule-data";
import { __setScheduleDataForTests, hasStoredSchedule, loadScheduleData } from "../schedule-utils";
import { prepareSchedule, remapScheduleIds } from "./bootstrap";
import { __setScheduleBackendForTests, MemoryScheduleBackend } from "./store";
import { validateScheduleDataset } from "./validate";
import { appendRow, sendSchedule } from "./worker-messages";

const raw: LineScheduleData[] = JSON.parse(readFileSync(join(__dirname, "../../public/schedule-data.json"), "utf8"));
const one = [{ ...raw[0], trains: [raw[0].trains[0]] }];
afterEach(() => {
  __setScheduleDataForTests(null);
  __setScheduleBackendForTests(null);
  vi.unstubAllGlobals();
});

describe("planner schedule startup", () => {
  it("preserves every group, trip and stop across the worker boundary", () => {
    const data = remapScheduleIds(raw);
    const received: LineScheduleData[] = [];
    let done = false;
    sendSchedule({ data, version: "test", source: "bundled" }, message => {
      if (message.type === "row") {
        expect(message.row.trains.length).toBeLessThanOrEqual(64);
        appendRow(received, structuredClone(message));
      } else {
        expect(message).toEqual({ type: "done", version: "test", source: "bundled", rows: data.length });
        done = true;
      }
    });
    expect(done).toBe(true);
    expect(JSON.stringify(received) === JSON.stringify(data)).toBe(true);
    expect(raw[0].terminalA).toBe("Kahrizak");
    expect(received[0].terminalA).toBe("kahrizak");
  });

  it("shares one active read and counts only validated storage as durable", async () => {
    const backend = new MemoryScheduleBackend();
    await backend.write({ version: "saved", data: one, updatedAt: "today" });
    __setScheduleBackendForTests(backend);
    const read = vi.spyOn(backend, "read");
    const [x, y] = await Promise.all([loadScheduleData(), loadScheduleData()]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(x).toBe(y);
    expect(hasStoredSchedule()).toBe(true);
  });

  it("keeps the last good rollback when the active entry is corrupt", async () => {
    const backend = new MemoryScheduleBackend();
    await backend.write({ version: "bad", data: [], updatedAt: "today" });
    await backend.writePrevious({ version: "old", data: one, updatedAt: "yesterday" });
    __setScheduleBackendForTests(backend);
    const prepared = await prepareSchedule();
    expect(prepared?.source).toBe("previous");
    expect(prepared?.data).toEqual(remapScheduleIds(one));
  });

  it("never marks an invalid active entry as durable when the bundled copy wins", async () => {
    const backend = new MemoryScheduleBackend();
    await backend.write({ version: "bad", data: [], updatedAt: "today" });
    __setScheduleBackendForTests(backend);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(one)));
    expect(await loadScheduleData()).toEqual(remapScheduleIds(one));
    expect(hasStoredSchedule()).toBe(false);
  });

  it("reports every invalid occurrence even if a time repeats", () => {
    const invalid = structuredClone(one);
    for (const stop of invalid[0].trains[0].stops.slice(0, 2)) stop.time = "24:65";
    expect(validateScheduleDataset(invalid)).toHaveLength(2);
  });
});
