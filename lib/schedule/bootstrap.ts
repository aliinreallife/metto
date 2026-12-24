import type { LineScheduleData } from "../schedule-data";
import { resolveStationId } from "../metro/selectors";
import { ensureScheduleData, type ScheduleSource } from "./repository";

export interface PreparedSchedule {
  data: LineScheduleData[];
  version: string;
  source: ScheduleSource;
}

// Copy the input so durable, caller-owned and test objects stay untouched.
// Timetables repeat the same small set of legacy IDs across thousands of trains.
export function remapScheduleIds(data: LineScheduleData[]): LineScheduleData[] {
  const ids = new Map<string, string>();
  function mapId(id: string): string {
    const known = ids.get(id);
    if (known !== undefined) return known;
    const slug = resolveStationId(id) ?? id;
    ids.set(id, slug);
    return slug;
  }
  return data.map((ls) => ({
    ...ls,
    terminalA: mapId(ls.terminalA),
    terminalB: mapId(ls.terminalB),
    trains: ls.trains.map((train) => ({
      ...train,
      direction: mapId(train.direction),
      stops: train.stops.map((stop) => ({ ...stop, stationId: mapId(stop.stationId) })),
    })),
  }));
}

// The worker and the compatibility path use precisely the same source order,
// validation and ID mapping. Neither path publishes a partial timetable.
export async function prepareSchedule(): Promise<PreparedSchedule | null> {
  let result: PreparedSchedule | null = null;
  await ensureScheduleData({
    isLoaded: () => false,
    activate(data, version, source) {
      result = { data: remapScheduleIds(data), version, source };
    },
  });
  return result;
}
