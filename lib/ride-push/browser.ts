import { alertDelay, describeStop, type RidePlan } from "../ride-alerts";
import { clearNotices, storeNotices, type Notice } from "./inbox";

const api = "/api/ride-alerts";
const request = {
  cache: "no-store", referrerPolicy: "no-referrer", credentials: "same-origin",
} as const;

export type PushOption = { registration: ServiceWorkerRegistration; key: string };

// Prepare only when the confirmation opens. Never subscribe or request
// permission until a rider chooses background delivery and confirms.
export async function pushOption(): Promise<PushOption | null> {
  if (!navigator.onLine || !window.isSecureContext || !("PushManager" in window) ||
      !("serviceWorker" in navigator) || !("indexedDB" in window)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active || !registration.pushManager) return null;
  const res = await fetch(api, { ...request, signal: AbortSignal.timeout(4500) });
  if (!res.ok) return null;
  const { publicKey } = await res.json();
  return typeof publicKey === "string" && /^[A-Za-z0-9_-]{87}$/.test(publicKey)
    ? { registration, key: publicKey } : null;
}

export function subscribe(option: PushOption) {
  // Invoked in the button gesture. subscribe() requests notification
  // permission itself, including on installed iOS web apps.
  const encoded = option.key.replace(/-/g, "+").replace(/_/g, "/") + "=";
  const applicationServerKey = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  return option.registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey,
  });
}

export async function cancelPush(id: string) {
  // Cancel locally first, including in a tunnel. Server records also expire
  // automatically if the request cannot leave the device.
  await clearNotices(id).catch(() => {});
  await fetch(api, { ...request, method: "DELETE", keepalive: true,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
  }).catch(() => {});
}

export type ActiveRide = RidePlan & { started: number; index: number; pushId?: string; soundTipEmphasized?: boolean };

export function noticesFor(ride: ActiveRide, id: string, now: number): Notice[] {
  return ride.stops.flatMap((stop, index) => {
    const at = ride.started + alertDelay(ride.stops, index) * 1000;
    if (index < ride.index || at <= now) return [];
    return [{
      id, index, at, until: ride.started + stop.seconds * 1000, lang: ride.lang,
      ...describeStop(stop, ride.lang, ride.test),
    }];
  });
}

export async function schedulePush(ride: ActiveRide, sub: PushSubscription, active: () => boolean) {
  const id = crypto.randomUUID();
  const notices = noticesFor(ride, id, Date.now());
  if (!notices.length || !active()) return false;
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys) return false;
  await storeNotices(notices);
  if (!active()) { await clearNotices(id); return false; }
  const now = Date.now();
  const events = notices.filter(n => n.at > now && n.index >= ride.index).map(n => ({
    index: n.index, inSeconds: Math.ceil((n.at - now) / 1000),
    validFor: Math.max(1, Math.floor((n.until - n.at) / 1000)),
  }));
  if (!events.length) { await clearNotices(id); return false; }
  ride.pushId = id;
  try {
    const response = await fetch(api, { ...request, method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, subscription: { endpoint, keys }, events }),
    });
    if (response.status === 201 && active()) return true;
  } catch { /* The original timer is already running. */ }
  delete ride.pushId;
  void cancelPush(id);
  return false;
}
