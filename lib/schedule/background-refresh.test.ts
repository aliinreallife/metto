import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshScheduleDataMock = vi.fn(async () => ({ status: "up-to-date" }));

vi.mock("../schedule-utils", () => ({
  refreshScheduleData: () => refreshScheduleDataMock(),
}));

import {
  SCHEDULE_REFRESH_INTERVAL_MS,
  SCHEDULE_REFRESH_KEY,
  __resetBackgroundScheduleRefreshForTests,
  queueBackgroundScheduleRefresh,
} from "./background-refresh";

function createStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
  refreshScheduleDataMock.mockClear();
});

afterEach(() => {
  __resetBackgroundScheduleRefreshForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("queueBackgroundScheduleRefresh", () => {
  it("persists a 6-hour throttle in localStorage across calls and relaunches", async () => {
    const storage = createStorage();
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("document", { hidden: false });
    vi.stubGlobal("localStorage", storage);

    queueBackgroundScheduleRefresh();
    await vi.advanceTimersByTimeAsync(1500);
    expect(refreshScheduleDataMock).toHaveBeenCalledTimes(1);
    expect(Number(storage.getItem(SCHEDULE_REFRESH_KEY))).toBe(Date.now());

    // Subsequent attempts inside the 6-hour TTL do not refetch manifest.
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    queueBackgroundScheduleRefresh();
    await vi.advanceTimersByTimeAsync(1500);
    expect(refreshScheduleDataMock).toHaveBeenCalledTimes(1);

    // After 6 hours, a refresh is allowed again.
    await vi.advanceTimersByTimeAsync(SCHEDULE_REFRESH_INTERVAL_MS);
    queueBackgroundScheduleRefresh();
    await vi.advanceTimersByTimeAsync(1500);
    expect(refreshScheduleDataMock).toHaveBeenCalledTimes(2);
  });

  it("skips while offline or hidden without advancing the throttle", async () => {
    const storage = createStorage();
    let hidden = true;
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("document", { get hidden() { return hidden; } });
    vi.stubGlobal("localStorage", storage);

    queueBackgroundScheduleRefresh();
    await vi.advanceTimersByTimeAsync(1500);
    expect(refreshScheduleDataMock).toHaveBeenCalledTimes(0);
    expect(storage.getItem(SCHEDULE_REFRESH_KEY)).toBeNull();

    hidden = false;
    queueBackgroundScheduleRefresh();
    await vi.advanceTimersByTimeAsync(1500);
    expect(refreshScheduleDataMock).toHaveBeenCalledTimes(1);
  });
});
