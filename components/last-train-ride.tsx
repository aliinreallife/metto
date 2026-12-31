"use client";

import { useHolidayData } from "@/lib/holidays/use-holiday-data";
import { tehranBoardingStops } from "@/lib/ride-stops";
import { STATION_MAP } from "@/lib/route";
import type { Lang } from "@/lib/i18n";
import { RideControls } from "./ride-controls";

export function LastTrainRide({ from, to, lang, nowMs, previewApk }: {
  from: string; to: string; lang: Lang; nowMs: number; previewApk: boolean;
}) {
  const { isHolidayDate } = useHolidayData();
  const name = (id: string) => STATION_MAP.get(id)?.name[lang] ?? id;
  const resolve = (at: number) => tehranBoardingStops(from, to, at, name, isHolidayDate, true);
  return <RideControls lang={lang} previewApk={previewApk} stops={resolve(nowMs)} resolveStops={resolve} />;
}
