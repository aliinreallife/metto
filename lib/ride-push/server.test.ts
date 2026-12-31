import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as webpush from "web-push";
import { cancel, deliver, schedule, scheduleSchema } from "./server";
import { DELETE, POST } from "../../app/api/ride-alerts/route";
import { noticesFor } from "./browser";

const data = vi.hoisted(() => new Map<string, unknown>());
const batch = vi.hoisted(() => vi.fn());
vi.mock("web-push", { spy: true });
vi.mock("@vercel/queue", () => ({ sendBatch: batch }));
vi.mock("../holidays/store", () => ({
  resolveRedisConfig: () => true,
  redisFromEnv: () => ({
    set: (k: string, v: unknown, opts: { nx: boolean }) => {
      if (opts.nx && data.has(k)) return null;
      data.set(k, v);
      return "OK";
    },
    get: (k: string) => data.get(k),
    del: (k: string) => data.delete(k),
    multi: () => ({ incr: () => ({ expire: () => ({ exec: () => [1, 1] }) }) }),
  }),
}));
const id = "52fdbfe7-e472-4722-adf9-a2c1523204a6";
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/example",
  keys: { auth: "A".repeat(22), p256dh: "B" + "A".repeat(86) },
};
const plan = { id, subscription, events: [{ index: 0, inSeconds: 10, validFor: 120 }] };
const request = (body: unknown, origin = "https://metto.ir") =>
  new Request("https://metto.ir/api/ride-alerts", {
    method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("METTO_VAPID_PUBLIC_KEY", "test");
  vi.stubEnv("METTO_VAPID_PRIVATE_KEY", "test");
  data.clear();
  batch.mockReset().mockResolvedValue([{ status: "sent" }]);
  vi.mocked(webpush.sendNotification).mockClear().mockResolvedValue({ statusCode: 201, headers: {}, body: "" });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("requires same-origin opt-in with bounded anonymous timing and validated provider data", async () => {
  expect((await POST(request(plan, "https://other.invalid"))).status).toBe(403);
  for (const bad of [
    { ...plan, station: "Aliabad" }, { ...plan, events: [] },
    { ...plan, events: [{ index: 0, inSeconds: 21600, validFor: 120 }] },
    { ...plan, events: [plan.events[0], plan.events[0]] },
    { ...plan, subscription: { ...subscription, endpoint: "https://other.invalid/example" } },
  ]) expect((await POST(request(bad))).status).toBe(400);
  expect(batch).not.toHaveBeenCalled();
});

it("queues only IDs, caps provider lifetime and consumes a delivery once", async () => {
  expect((await POST(request(plan))).status).toBe(201);
  expect(batch).toHaveBeenCalledWith("ride-alerts", [expect.objectContaining({
    delaySeconds: 10, retentionSeconds: 130, payload: { id, index: 0 },
  })]);
  const job = batch.mock.calls[0][1][0].payload;
  expect(JSON.stringify(batch.mock.calls)).not.toContain(subscription.endpoint);
  await deliver(job);
  expect(webpush.sendNotification).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20_000);
  await deliver(job);
  await deliver(job);
  expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  expect(webpush.sendNotification).toHaveBeenCalledWith(subscription, JSON.stringify(job),
    expect.objectContaining({ TTL: 110, urgency: "high" }));
  expect([...data.values()]).not.toContainEqual(expect.objectContaining({ subscription }));
});

it("drops late and cancelled deliveries and invalidates partial batches", async () => {
  await schedule(plan);
  vi.advanceTimersByTime(131_000);
  await deliver({ id, index: 0 });
  await cancel(id);
  await schedule(plan);
  expect((await DELETE(request({ id }))).status).toBe(200);
  vi.advanceTimersByTime(10_000);
  await deliver({ id, index: 0 });
  batch.mockResolvedValue([{ status: "failed" }]);
  await expect(schedule(plan)).rejects.toThrow();
  vi.advanceTimersByTime(10_000);
  await deliver({ id, index: 0 });
  expect(webpush.sendNotification).not.toHaveBeenCalled();
});

it("keeps instructions local and ignores a stop already handled during permission setup", () => {
  const start = Date.now();
  const notices = noticesFor({ lang: "en", started: start, index: 1, stops: [
    { station: "First", seconds: 100, line: 2, direction: "West" },
    { station: "Aliabad", seconds: 360 },
  ] }, id, start);
  expect(notices).toMatchObject([{ index: 1, at: start + 240000, until: start + 360000 }]);
  expect(notices[0].title).toContain("Aliabad");
  expect(scheduleSchema.safeParse({ ...plan, events: notices }).success).toBe(false);
});


it("isolates protected feature preview signing keys and rejects production keys in unrelated previews", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_PROJECT_ID", "fixture-project");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "unrelated-preview");
  vi.resetModules();
  const unrelated = await import("./server");
  expect(unrelated.configured()).toBe(false);
  await expect(unrelated.signingKeys()).rejects.toThrow("Push is off");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "feat/ride-web-push");
  vi.resetModules();
  const first = await import("./server");
  expect(first.configured()).toBe(true);
  const firstKeys = await first.signingKeys();
  expect(firstKeys.publicKey).not.toBe("test");
  expect(await first.signingKeys()).toEqual(firstKeys);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "feat/ride-card-polish");
  vi.resetModules();
  const second = await import("./server");
  expect(second.configured()).toBe(true);
  expect((await second.signingKeys()).publicKey).not.toBe(firstKeys.publicKey);
});

it("isolates two simultaneous riders, rejects ride-ID replacement, and cancels only the selected ride", async () => {
  const otherId = "b1822b7c-a830-4eb4-99aa-2668190d31a5";
  const otherSubscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/isolated-second-fixture",
    keys: { auth: "C".repeat(22), p256dh: "B" + "C".repeat(86) },
  };
  const a = { ...plan, events: [
    { index: 0, inSeconds: 10, validFor: 120 },
    { index: 1, inSeconds: 30, validFor: 120 },
  ] };
  batch.mockImplementation(async (_topic, jobs) => jobs.map(() => ({ status: "sent" })));
  expect(await schedule(a)).toBe(true);
  const b = { ...plan, id: otherId, subscription: otherSubscription };
  expect(await schedule(b)).toBe(true);
  // Even with a valid schema, a duplicate ride ID cannot replace A's endpoint.
  expect(await schedule({ ...a, subscription: otherSubscription })).toBe(false);
  expect(batch).toHaveBeenCalledTimes(2);

  vi.advanceTimersByTime(10_000);
  await deliver({ id, index: 0 });
  expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  expect(webpush.sendNotification).toHaveBeenNthCalledWith(1, subscription,
    JSON.stringify({ id, index: 0 }), expect.anything());
  await cancel(id);
  await deliver({ id: otherId, index: 0 });
  expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
  expect(webpush.sendNotification).toHaveBeenNthCalledWith(2, otherSubscription,
    JSON.stringify({ id: otherId, index: 0 }), expect.anything());
  vi.advanceTimersByTime(20_000);
  await deliver({ id, index: 1 });
  expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
});
