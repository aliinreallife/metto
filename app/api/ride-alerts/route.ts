import { cancel, cancelSchema, configured, schedule, scheduleSchema, signingKeys, withinBudget } from "@/lib/ride-push/server";

export const runtime = "nodejs";
const reply = (status: number, body: object = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  if (!configured()) return reply(200, { available: false });
  try {
    const { publicKey } = await signingKeys();
    return reply(200, { publicKey });
  } catch { return reply(200, { available: false }); }
}

async function update(req: Request, remove: boolean) {
  if (req.headers.get("origin") !== new URL(req.url).origin ||
      !req.headers.get("content-type")?.startsWith("application/json")) return reply(403);
  if (Number(req.headers.get("content-length")) > 5000) return reply(413);
  if (!configured()) return reply(503);
  try {
    const input = await req.json().catch(() => null);
    if (remove) {
      const data = cancelSchema.safeParse(input);
      if (!data.success) return reply(400);
      await cancel(data.data.id);
      return reply(200);
    }
    const plan = scheduleSchema.safeParse(input);
    if (!plan.success) return reply(400);
    const ip = req.headers.get("x-vercel-forwarded-for") || req.headers.get("x-real-ip") || "local";
    if (!await withinBudget(ip, plan.data.subscription.endpoint)) return reply(429);
    return reply(await schedule(plan.data) ? 201 : 409);
  } catch { return reply(503); }
}

export function POST(req: Request) { return update(req, false); }
export function DELETE(req: Request) { return update(req, true); }
