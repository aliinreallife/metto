"use client";

import { useSyncExternalStore } from "react";
import { isScheduleDataLoaded, onScheduleDataReady } from "./schedule-utils";

const inactive = () => false;

export function useScheduleData(enabled = true): boolean {
  return useSyncExternalStore(
    onScheduleDataReady,
    enabled ? isScheduleDataLoaded : inactive,
    // The timetable never loads during SSR; the client snapshot takes over.
    inactive,
  );
}
