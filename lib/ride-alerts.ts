import type { Lang } from "./i18n";

export type StopAlert = {
  seconds: number; // arrival relative to the tap, omitting the initial platform wait
  station: string;
  line?: number;
  direction?: string;
  sameLine?: boolean;
};
export type RidePlan = { stops: StopAlert[]; lang: Lang; test?: boolean };

// A short connecting ride must never alert before its previous transfer.
export function alertDelay(stops: StopAlert[], i: number) {
  return Math.max(0, stops[i].seconds - 120, i ? stops[i - 1].seconds + 1 : 0);
}

export function describeStop(stop: StopAlert, lang: Lang, test = false) {
  const fa = lang === "fa";
  const title = (test ? (fa ? "آزمایشی · " : "Test · ") : "") +
    (stop.line ? (fa ? "تعویض قطار" : "Change trains") : (fa ? "مقصد" : "Destination")) + " · " + stop.station;
  const line = stop.line?.toLocaleString(fa ? "fa-IR" : "en-US");
  const body = stop.line
    ? fa ? `در ${stop.station} پیاده شوید. ${stop.sameLine ? "قطار را عوض کنید و " : ""}سوار خط ${line} به سمت ${stop.direction} شوید.`
         : `Get off at ${stop.station}. ${stop.sameLine ? "Change trains on" : "Take"} Line ${line} toward ${stop.direction}.`
    : fa ? `برای پیاده شدن در ایستگاه ${stop.station} آماده شوید. این ایستگاه مقصد شماست.`
         : `Get ready to get off at ${stop.station}. This is your destination.`;
  return { title, body };
}

export function androidRideUrl(plan: RidePlan, preview = false) {
  const data = encodeURIComponent(JSON.stringify(plan));
  return "intent://ride-alert?plan=" + data + "#Intent;scheme=metto;package=ir.metto.app" + (preview ? ".ridepreview" : "") + ";end";
}
