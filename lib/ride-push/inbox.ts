// Shared by the page and active service worker. The provider receives only
// { id, index }. Never render text, commands or URLs supplied by a push.
export const RIDE_NOTIFICATION_ICONS = { icon: "/icon-192.png", badge: "/notification-badge.png" } as const;

// A visible page may play its own tone. Otherwise request an ordinary
// audible/vibrating system notification; the OS keeps final control.
export function rideNotificationAttention(sounded = false) {
  return sounded
    ? { silent: true, renotify: false }
    : { silent: false, renotify: true, vibrate: [250, 100, 250] };
}

export type Notice = {
  id: string;
  index: number;
  at: number;
  until: number;
  title: string;
  body: string;
  lang: "fa" | "en";
};

function transaction<T>(run: (store: IDBObjectStore, result: (value: T) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("metto-ride-alerts", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("notices", { keyPath: ["id", "index"] });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("notices", "readwrite");
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error);
      try { run(tx.objectStore("notices"), v => { value = v; }); }
      catch (e) { tx.abort(); reject(e); }
      finally { db.close(); }
    };
  });
}

export function storeNotices(notices: Notice[]) {
  return transaction<void>(store => {
    // Remove expired entries left by missed pushes or a closed tab.
    const scan = store.openCursor();
    scan.onsuccess = () => {
      const cursor = scan.result;
      if (!cursor) return;
      if (cursor.value.until <= Date.now()) cursor.delete();
      cursor.continue();
    };
    for (const n of notices) store.put(n);
  });
}

export function clearNotices(id: string) {
  return transaction<void>(store => {
    store.delete(IDBKeyRange.bound([id, 0], [id, 11]));
  });
}

// An IndexedDB read-write transaction serializes a timer and a simultaneous
// background push across windows. Only one of them can consume the notice.
export function takeNotice(id: string, index: number) {
  return transaction<Notice | null>((store, result) => {
    const request = store.get([id, index]);
    request.onsuccess = () => {
      const n: Notice | undefined = request.result;
      const now = Date.now();
      if (!n || n.at > now + 1000) return result(null);
      store.delete([id, index]);
      result(now < n.until ? n : null);
    };
  });
}

export async function showPush(registration: ServiceWorkerRegistration, payload: unknown) {
  const data = payload as { id?: unknown; index?: unknown } | null;
  if (typeof data?.id !== "string" || data.id.length !== 36 ||
      typeof data.index !== "number" || !Number.isInteger(data.index) || data.index < 0 || data.index >= 12) return;
  const n = await takeNotice(data.id, data.index);
  if (!n || n.until <= Date.now()) return;
  const options: NotificationOptions & { renotify: boolean } = {
    body: n.body, tag: "metto-ride", ...rideNotificationAttention(), ...RIDE_NOTIFICATION_ICONS,
    lang: n.lang, dir: n.lang === "fa" ? "rtl" : "ltr", data: { ride: true },
  };
  await registration.showNotification(n.title, options);
}
