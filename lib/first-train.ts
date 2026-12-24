import { PLAN_HORIZON_DAYS, shiftTehranDate } from "./route-planning";
import { tehranMinuteToInstant, tehranParts } from "./tehran-time";
import { findIsfahanTrips } from "./isfahan-timetable";
import { findTabrizTrips } from "./tabriz-timetable";
import type { HolidayDataset } from "./holidays/local-dataset";

export { firstTehranTrainForRoute } from "./first-tehran-train";

export function firstCityTrainForRoute(
  city: "isfahan" | "tabriz",
  from: string,
  to: string,
  notBeforeMs: number,
  nowMs: number,
  holidays: HolidayDataset | null,
): number | null {
  const today = tehranParts(nowMs).dateStr;
  const horizonDate = shiftTehranDate(today, PLAN_HORIZON_DAYS);
  for (let offset = 0; offset <= PLAN_HORIZON_DAYS; offset++) {
    const date = shiftTehranDate(today, offset);
    const readyAtMs = Math.max(nowMs, notBeforeMs, tehranMinuteToInstant(date, 0));
    if (tehranParts(readyAtMs).dateStr !== date) continue;
    const result = city === "isfahan"
      ? findIsfahanTrips(from, to, readyAtMs, holidays)
      : findTabrizTrips(from, to, readyAtMs, holidays);
    if (!result.applicable || result.blocked) continue;
    const first = result.trips[0]?.departureMs;
    if (first !== undefined && first >= readyAtMs &&
      tehranParts(first).dateStr <= horizonDate) return first;
  }
  return null;
}
