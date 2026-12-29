import { createHash } from "node:crypto";
import { sendBatch } from "@vercel/queue";
import * as webpush from "web-push";
import { z } from "zod";
import { redisFromEnv, resolveRedisConfig } from "../holidays/store";

// Only the opaque ride ID and event number enter the delivery queue.
// A subscription is a capability. Never log it or the provider's response.
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const environment = process.env.VERCEL_ENV ?? "local";
const branch = process.env.VERCEL_GIT_COMMIT_REF ?? "";
const preview = environment === "preview" &&
  ["feat/ride-web-push", "feat/ride-card-polish"].includes(branch);
// Keep synthetic preview rides, rate counters and VAPID keys distinct by
// project and branch. Never reuse production signing keys in any preview.
const scope = "ride:v1:" + environment + ":" + (environment === "preview"
  ? digest((process.env.VERCEL_PROJECT_ID || "metto") + "|" + branch) + ":" : "");
const redisKey = (id: string) => scope + "session:" + id;
const signingKey = scope + "preview-key";

export function configured() {
  if (!resolveRedisConfig()) return false;
  if (environment === "preview") return preview;
  return !!(process.env.METTO_VAPID_PUBLIC_KEY && process.env.METTO_VAPID_PRIVATE_KEY);
}

export async function signingKeys() {
  if (environment !== "preview") {
    const publicKey = process.env.METTO_VAPID_PUBLIC_KEY;
    const privateKey = process.env.METTO_VAPID_PRIVATE_KEY;
    if (publicKey && privateKey) return { publicKey, privateKey };
  }
  if (!preview) throw new Error("Push is off");
  // Isolate the protected feature preview from production and from Jishoo.
  const redis = redisFromEnv();
  const current = await redis.get<webpush.VapidKeys>(signingKey);
  if (current) return current;
  const keys = webpush.generateVAPIDKeys();
  if (await redis.set(signingKey, keys, { nx: true, ex: 7 * 86400 })) return keys;
  const other = await redis.get<webpush.VapidKeys>(signingKey);
  if (!other) throw new Error("Preview unavailable");
  return other;
}

const trusted = (raw: string) => {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && !u.hash &&
      raw === u.href && u.pathname.length > 1 &&
      (u.hostname === "fcm.googleapis.com" || u.hostname === "web.push.apple.com" ||
       u.hostname.endsWith(".push.services.mozilla.com") || u.hostname.endsWith(".notify.windows.com"));
  } catch { return false; }
};
const subscription = z.strictObject({
  endpoint: z.string().max(2000).refine(trusted),
  keys: z.strictObject({
    auth: z.string().regex(/^[a-zA-Z0-9_-]{22}$/),
    p256dh: z.string().regex(/^[a-zA-Z0-9_-]{87}$/).refine(k => Buffer.from(k, "base64url")[0] === 4),
  }),
});

export const cancelSchema = z.strictObject({ id: z.uuidv4() });
export const scheduleSchema = cancelSchema.extend({
  subscription,
  events: z.array(z.strictObject({
    index: z.int().min(0).max(11),
    inSeconds: z.int().min(1).max(21600),
    validFor: z.int().min(1).max(120),
  })).min(1).max(12),
}).refine(plan => plan.events.every((e, i, all) => e.inSeconds + e.validFor <= 21600 &&
  (!i || (e.index > all[i - 1].index && e.inSeconds > all[i - 1].inSeconds))));
const job = cancelSchema.extend({ index: z.int().min(0).max(11) });
type RecordData = {
  subscription: webpush.PushSubscription;
  events: { index: number; due: number; expires: number }[];
};

export async function withinBudget(ip: string, endpoint: string) {
  const redis = redisFromEnv();
  const period = Math.floor(Date.now() / 600000);
  const limits = await Promise.all([ip, endpoint].map(async (value, i) => {
    const key = scope + "rate:" + i + ":" + digest(period + "|" + value);
    const [hits] = await redis.multi().incr(key).expire(key, 600).exec<[number, number]>();
    return hits <= (i === 0 ? 120 : 12);
  }));
  return limits.every(Boolean);
}

export async function cancel(id: string) {
  await redisFromEnv().del(redisKey(id));
}

export async function schedule(plan: z.infer<typeof scheduleSchema>) {
  const redis = redisFromEnv();
  const now = Date.now();
  const events = plan.events.map(e => ({
    index: e.index, due: now + e.inSeconds * 1000, expires: now + (e.inSeconds + e.validFor) * 1000,
  }));
  const ttl = Math.max(...events.map(e => (e.expires - now) / 1000));
  if (!await redis.set(redisKey(plan.id), { subscription: plan.subscription, events }, { nx: true, ex: ttl }))
    return false;
  try {
    const result = await sendBatch("ride-alerts", plan.events.map(e => ({
      payload: { id: plan.id, index: e.index },
      delaySeconds: e.inSeconds,
      retentionSeconds: Math.max(60, e.inSeconds + e.validFor),
      idempotencyKey: plan.id + "-" + e.index,
    })));
    if (result.length !== events.length || result.some(r => r.status === "failed"))
      throw new Error("Queue unavailable");
    return true;
  } catch {
    // Invalidate even a partially accepted batch.
    await cancel(plan.id);
    throw new Error("Could not schedule alerts");
  }
}

export async function deliver(raw: unknown) {
  const parsed = job.safeParse(raw);
  if (!parsed.success || !configured()) return;
  const { id, index } = parsed.data;
  const redis = redisFromEnv();
  const record = await redis.get<RecordData>(redisKey(id));
  const event = record?.events.find(e => e.index === index);
  if (!record || !event || Date.now() < event.due - 1000 || Date.now() >= event.expires) return;
  const vapid = await signingKeys();
  const remaining = Math.floor((event.expires - Date.now()) / 1000);
  if (remaining < 1) return;
  const claim = redisKey(id) + ":sent:" + index;
  if (!await redis.set(claim, 1, { ex: remaining, nx: true })) return;
  try {
    await webpush.sendNotification(record.subscription, JSON.stringify({ id, index }), {
      TTL: remaining, urgency: "high", timeout: 4000,
      vapidDetails: { ...vapid, subject: "https://metto.ir" },
    });
  } catch (err) {
    const status = (err as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) return cancel(id);
    if (status && status < 500 && status !== 429) return;
    await redis.del(claim);
    throw new Error("Temporary push failure");
  }
  if (index === record.events.at(-1)?.index) await cancel(id);
}
