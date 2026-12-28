"use client";

export type Access = NotificationPermission | "unsupported";

export function notificationAccess(): Access {
  try {
    if (typeof Notification !== "undefined" && typeof Notification.requestPermission === "function")
      return Notification.permission;
  } catch { /* Private browsing can restrict access. */ }
  return "unsupported";
}

// The sketch is an illustration inside Metto. Browser chrome and Android
// dialogs live outside the page and can move between devices.
export function RidePermissionGuide({ fa, native = false }: { fa: boolean; native?: boolean }) {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ||
    window.matchMedia("(display-mode: standalone)").matches;
  const hint = native
    ? fa ? "پس از «شروع»، در پیام اندروید اجازهٔ اعلان بدهید." : "After Start, allow notifications if Android asks."
    : mobile
      ? fa ? "در پیام اعلان روی صفحه، اجازه بدهید." : "Allow notifications in the prompt on your screen."
      : fa ? "در پیام اعلان کنار نوار آدرس، اجازه بدهید." : "Look for the notification prompt near the address bar.";
  return (
    <div data-testid="ride-permission-guide" className="flex items-center gap-1 rounded-xl bg-muted/60 px-3 py-2">
      <p className="min-w-0 flex-1 text-start text-xs leading-5 text-foreground">{hint}</p>
      <div className="relative h-12 w-28 shrink-0" aria-hidden="true">
        <svg viewBox="0 0 112 48" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"
          className="absolute inset-0 size-full text-primary rtl:-scale-x-100">
          <path d="M3 13Q12 6 19 14C26 23 11 31 13 22S26 15 35 26M32 16Q33 23 36 27L25 26" />
          <path d="M89 9C61 2 36 15 43 30S98 47 107 27C114 10 79 2 55 13" />
        </svg>
        <span lang="en" className="absolute inset-y-0 flex w-[68px] items-center justify-center text-sm font-semibold text-foreground end-1">Allow</span>
      </div>
    </div>
  );
}
