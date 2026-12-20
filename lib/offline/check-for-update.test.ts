import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SW_UPDATE_CHECK_INTERVAL_MS,
  SW_UPDATE_CHECK_KEY,
  __resetAppUpdateCheckForTests,
  watchForAppUpdates,
} from "./check-for-update";

function createStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

function setupBrowser(opts?: { onLine?: boolean; hidden?: boolean }) {
  let onLine = opts?.onLine ?? true;
  let hidden = opts?.hidden ?? false;
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const update = vi.fn(async () => {});
  const registration = { active: {}, installing: null, waiting: null, update };
  const storage = createStorage();

  const windowStub = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: (t: string, fn: () => void) => {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: () => void) => {
      winListeners.get(t)?.delete(fn);
    },
    dispatch: (t: string) => winListeners.get(t)?.forEach((fn) => fn()),
  };
  const documentStub = {
    get hidden() {
      return hidden;
    },
    addEventListener: (t: string, fn: () => void) => {
      if (!docListeners.has(t)) docListeners.set(t, new Set());
      docListeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: () => void) => {
      docListeners.get(t)?.delete(fn);
    },
    dispatch: (t: string) => docListeners.get(t)?.forEach((fn) => fn()),
  };
  const navigatorStub = {
    get onLine() {
      return onLine;
    },
    serviceWorker: {
      getRegistration: vi.fn(async () => registration),
    },
  };

  vi.stubGlobal("window", windowStub);
  vi.stubGlobal("document", documentStub);
  vi.stubGlobal("navigator", navigatorStub);
  vi.stubGlobal("localStorage", storage);

  return {
    storage,
    update,
    window: windowStub,
    document: documentStub,
    setOnLine: (v: boolean) => {
      onLine = v;
    },
    setHidden: (v: boolean) => {
      hidden = v;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});

afterEach(() => {
  __resetAppUpdateCheckForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("watchForAppUpdates", () => {
  it("persists a 60-minute throttle in localStorage across events and relaunches", async () => {
    const env = setupBrowser();
    const stop1 = watchForAppUpdates();
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.update).toHaveBeenCalledTimes(1);
    expect(Number(env.storage.getItem(SW_UPDATE_CHECK_KEY))).toBe(Date.now());

    // Repeated visibility/pageshow events within 60 minutes are skipped.
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    env.window.dispatch("pageshow");
    env.document.dispatch("visibilitychange");
    await vi.advanceTimersByTimeAsync(0);
    expect(env.update).toHaveBeenCalledTimes(1);

    // Cold relaunch (new watcher) still respects persisted localStorage timestamp.
    stop1();
    const stop2 = watchForAppUpdates();
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.update).toHaveBeenCalledTimes(1);

    // Once 60 minutes have elapsed, the next check runs.
    await vi.advanceTimersByTimeAsync(SW_UPDATE_CHECK_INTERVAL_MS);
    env.document.dispatch("visibilitychange");
    await vi.advanceTimersByTimeAsync(0);
    expect(env.update).toHaveBeenCalledTimes(2);
    stop2();
  });

  it("skips checks while offline or hidden", async () => {
    const env = setupBrowser({ onLine: false });
    const stop = watchForAppUpdates();
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.update).toHaveBeenCalledTimes(0);

    env.setOnLine(true);
    env.setHidden(true);
    env.window.dispatch("online");
    await vi.advanceTimersByTimeAsync(0);
    expect(env.update).toHaveBeenCalledTimes(0);

    env.setHidden(false);
    env.document.dispatch("visibilitychange");
    await vi.advanceTimersByTimeAsync(0);
    expect(env.update).toHaveBeenCalledTimes(1);
    stop();
  });
});
