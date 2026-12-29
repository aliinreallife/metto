import { handleCallback } from "@vercel/queue";
import { deliver } from "@/lib/ride-push/server";

export const runtime = "nodejs";
const receive = handleCallback(deliver, {
  retry: (_, meta) => meta.deliveryCount >= 3 ? { acknowledge: true } : { afterSeconds: 5 },
});

export function POST(request: Request) {
  return receive(request);
}
