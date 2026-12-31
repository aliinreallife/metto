"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Analytics } from "@vercel/analytics/next";
import { useMetro } from "@/app/providers";
import { STRINGS } from "@/lib/i18n";
import {
  analyticsAllowed, analyticsPublicUrl, analyticsReferrerSafe, readAnalyticsChoice, setAnalyticsChoice,
  type AnalyticsChoice,
  subscribeAnalyticsChoice, syncAnalytics,
} from "@/lib/analytics";
import { PerformanceMonitor } from "./performance-monitor";

const OPEN = "metto:analytics-settings";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const serverChoice = () => undefined;

export function AnalyticsSettingsButton({ compact = false, textOnly = false }: { compact?: boolean; textOnly?: boolean }) {
  const { lang } = useMetro();
  const label = STRINGS[lang].analyticsSettings;
  return <button type="button" aria-label={label} title={label}
    data-testid="analytics-settings"
    onClick={event => window.dispatchEvent(new CustomEvent(OPEN, { detail: event.currentTarget }))}
    className={textOnly
      ? "inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-xs font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground " + focus
      : compact
      ? "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-background hover:bg-accent " + focus
      : "inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent " + focus}>
    {!textOnly && <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />}
    {(!compact || textOnly) && label}
  </button>;
}

/** Non-modal, in-flow first choice. A settings button can reopen the same
 * choice without a navigation, including on an offline installed PWA. */
export function AnalyticsConsent() {
  const { lang } = useMetro();
  const t = STRINGS[lang];
  const pathname = usePathname();
  const choice = useSyncExternalStore<AnalyticsChoice | undefined>(subscribeAnalyticsChoice, readAnalyticsChoice, serverChoice);
  const [opened, setOpened] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { syncAnalytics(); }, [pathname, choice]);

  useEffect(() => {
    function open(event: Event) {
      trigger.current = (event as CustomEvent<HTMLElement>).detail;
      setOpened(true);
    }
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);
  useEffect(() => {
    if (opened) heading.current?.focus({ preventScroll: true });
  }, [opened]);

  function close() {
    setOpened(false);
    trigger.current?.focus({ preventScroll: true });
    trigger.current = null;
  }

  function choose(value: "granted" | "denied") {
    setAnalyticsChoice(value);
    close();
  }

  // A cold landing anchor must align with the viewport, not be shifted by
  // a consent strip inserted after hydration. The footer settings button
  // remains available, and an undecided visitor is still never tracked.
  const directLandingAnchor = pathname === "/" && typeof window !== "undefined" && window.location.hash.length > 1;
  // Keep the same initial markup on the server and during hydration.
  // Returning choices/hash navigation are hidden by the pre-paint hint;
  // the resolved client choice then controls visibility normally.
  const initial = choice === undefined && !opened;
  const visible = initial || (choice === null && !directLandingAnchor) || opened;
  return <>
    {visible && <section data-testid="analytics-consent" data-analytics-initial={initial ? "" : undefined}
      aria-labelledby="metto-analytics-heading" lang={lang} dir={lang === "fa" ? "rtl" : "ltr"}
      onKeyDown={event => { if (opened && choice !== null && event.key === "Escape") close(); }}
      className="shrink-0 border-b border-border bg-card px-4 py-2 text-foreground">
      <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="metto-analytics-heading" ref={heading} tabIndex={-1} className="text-sm font-semibold">{t.analyticsTitle}</h2>
          <p className="text-xs leading-5 text-muted-foreground">{t.analyticsDescription}{" "}
            <Link prefetch={false} href="/privacy" className={"font-medium text-primary underline underline-offset-2 " + focus}>{t.privacyLink}</Link>
          </p>
          {choice !== null && choice !== undefined && <p role="status" className="text-xs leading-5">{choice === "granted" ? t.analyticsEnabled : t.analyticsDisabled}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="analytics-accept" onClick={() => choose("granted")}
            className={"min-h-11 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent " + focus}>{t.analyticsAccept}</button>
          <button type="button" data-testid="analytics-decline" onClick={() => choose("denied")}
            className={"min-h-11 rounded-lg border border-border px-3 text-sm font-medium hover:bg-accent " + focus}>{t.analyticsDecline}</button>
          {opened && choice !== null && <button type="button" onClick={close}
            className={"min-h-11 rounded-lg px-2 text-sm hover:bg-accent " + focus}>{t.close}</button>}
        </div>
      </div>
    </section>}
    {choice === "granted" && typeof window !== "undefined" && window.location.hostname === "metto.ir" && <>
      <Analytics beforeSend={event => {
        if (!analyticsAllowed() || event.type !== "pageview" || !analyticsReferrerSafe(document.referrer)) return null;
        const url = analyticsPublicUrl(event.url);
        return url ? { type: "pageview", url } : null;
      }} />
    </>}
    {choice === "granted" && <PerformanceMonitor />}
  </>;
}
