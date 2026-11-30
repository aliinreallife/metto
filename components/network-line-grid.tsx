"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import type { MouseEvent } from "react";
import type { NetworkLineSummary } from "@/lib/line-seo";
import { STRINGS, persianDigits, type Lang } from "@/lib/i18n";

export function NetworkLineGrid({ lines, lang, offline, onOfflineLine }: {
  lines: NetworkLineSummary[];
  lang: Lang;
  offline: boolean;
  onOfflineLine: (number: string) => void;
}) {
  const t = STRINGS[lang];
  const Arrow = lang === "fa" ? ArrowLeft : ArrowRight;
  if (!lines.length) return null;

  function handleClick(event: MouseEvent<HTMLAnchorElement>, number: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // Line hubs are not in the service worker precache. Keep offline users
    // on the existing station directory, filtered to the selected line.
    if (offline || navigator.onLine === false) {
      event.preventDefault();
      onOfflineLine(number);
    }
  }

  return (
    <section aria-labelledby="network-lines-heading" data-testid="network-line-grid">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="network-lines-heading" className="text-base font-extrabold sm:text-lg">{t.lineGuideLinks}</h2>
        <span className="text-xs text-muted-foreground">{persianDigits(lines.length, lang)} {t.cityLines}</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
        {lines.map(line => {
          const label = t.line + " " + persianDigits(line.number, lang);
          return (
            <a key={line.number} href={line.href + (lang === "en" ? "?lang=en" : "")}
              onClick={event => handleClick(event, line.number)}
              aria-label={label + " · " + line.first[lang] + " — " + line.last[lang]}
              data-testid="network-line-card"
              className="group relative isolate flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl p-3 text-start transition-transform hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-4"
              style={{ backgroundColor: line.color, color: line.onColor }}>
              <span aria-hidden="true" className="pointer-events-none absolute -end-12 -top-16 size-40 rounded-full border-[20px] border-current opacity-[0.07]" />
              <div className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold">{t.line}</span>
                  <span className="text-3xl font-extrabold leading-none tabular-nums sm:text-4xl">{persianDigits(line.number, lang)}</span>
                </span>
                <Arrow aria-hidden="true" className="size-4 shrink-0 transition-transform group-hover:scale-110" />
              </div>
              <div className="relative mt-4 flex flex-col gap-1">
                <div className="flex min-h-10 items-center gap-2">
                  <span aria-hidden="true" className="flex h-9 w-2.5 shrink-0 flex-col items-center">
                    <span className="size-2.5 shrink-0 rounded-full border-2 border-current" />
                    <span className="w-px flex-1 bg-current" />
                    <span className="size-2.5 shrink-0 rounded-full border-2 border-current" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1 text-xs font-semibold leading-5 sm:text-sm">
                    <span>{line.first[lang]}</span><span>{line.last[lang]}</span>
                  </span>
                </div>
                {line.serviceNote && <p className="mt-1 text-[11px] font-medium leading-4">{line.serviceNote[lang]}</p>}
                <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 border-t border-current/30 pt-2 text-[11px] font-medium leading-4">
                  <span>{persianDigits(line.count, lang)} {t.stops}</span>
                  {line.sections > 1 && <span>· {persianDigits(line.sections, lang)} {t.lineGuideBranches}</span>}
                </div>
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}
