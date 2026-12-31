import type { TrainSchedule, DayType, LineScheduleData } from "./schedule-data";
export type { DayType } from "./schedule-data";
import {
  getStation,
  getOperationalStationLines,
  canBoardAtStation,
  resolveStationId,
} from "./metro/selectors";
import { parseServiceTimeToMinutes, tehranParts } from "./tehran-time";
import {
  getMetroScheduleDayType,
  scheduleDayToDayType,
} from "./holidays/schedule-day";
import type { IsHolidayDate } from "./holidays/types";
import {
  refreshScheduleData as refreshScheduleDataRepo,
} from "./schedule/repository";
import { loadPreparedSchedule } from "./schedule/load";
import { remapScheduleIds } from "./schedule/bootstrap";
export { remapScheduleIds } from "./schedule/bootstrap";
import { BUNDLED_SCHEDULE_VERSION } from "./schedule/bundled-meta";

// Lazy-loaded schedule data cache with listener system.
// Source selection lives in lib/schedule/repository.ts: last-known-good
// dynamic timetable (IndexedDB) → rollback entry → bundled precache
// fallback (content-identified at build time) → silent background refresh.
// This module owns the in-memory activation point so every consumer
// (planner, departures, server loader) reads the same data. Expensive
// normalization runs once per activation — never per screen render.
let _scheduleData: LineScheduleData[] | null = null;
let _schedulePromise: Promise<LineScheduleData[]> | null = null;
let _listeners: Array<() => void> = [];
// Advertised manifest version of the active timetable. Starts at the
// generated bundled baseline so a fresh online launch compares versions
// instead of blindly redownloading the ~5MB monolith.
let _activeScheduleVersion = BUNDLED_SCHEDULE_VERSION;
let _storedSchedule = false;

export function hasStoredSchedule(): boolean {
  return _storedSchedule;
}
let _refreshPromise: Promise<boolean> | null = null;
// Compact per-line/day stop references; rebuild lazily after data activation.
const departureIndexes = new Map<string, Map<string, IndexedDeparture[]>>();
let timetablePresence: Set<string> | null = null;

function notifyListeners() {
  for (const fn of _listeners) fn();
  _listeners = [];
}

/** Single activation point: publish normalized rows, record version, wake listeners. */
function activateScheduleData(data: LineScheduleData[], version: string, stored: boolean): void {
  _scheduleData = data;
  _storedSchedule = stored;
  departureIndexes.clear();
  tripIndexes.clear();
  timetablePresence = null;
  _activeScheduleVersion = version;
  notifyListeners();
}

async function getScheduleData(): Promise<LineScheduleData[]> {
  if (_scheduleData) return _scheduleData;
  if (_schedulePromise) return _schedulePromise;

  _schedulePromise = loadPreparedSchedule().then((result) => {
    if (!result) throw new Error("schedule data unavailable");
    activateScheduleData(result.data, result.version, result.source !== "bundled");
    return result.data;
  }).finally(() => {
    _schedulePromise = null;
  });
  return _schedulePromise;
}

// Normalize legacy English-name IDs at the entry of every public helper so
// callers can pass either form regardless of schedule-data.json vintage.
function normId(id: string): string {
  return resolveStationId(id) ?? id;
}

export function isScheduleDataLoaded(): boolean {
  return _scheduleData !== null;
}

/** Test-only seam: inject schedule rows without fetching. Not for production. */
export function __setScheduleDataForTests(
  data: LineScheduleData[] | null,
): void {
  if (data === null) {
    _scheduleData = null;
    _storedSchedule = false;
    departureIndexes.clear();
    tripIndexes.clear();
    timetablePresence = null;
    _schedulePromise = null;
    _refreshPromise = null;
    _activeScheduleVersion = BUNDLED_SCHEDULE_VERSION;
    return;
  }
  setServerScheduleData(data);
}

/**
 * Explicit production setter for server-side schedule loading
 * (see lib/schedule-server.ts). Normalizes IDs exactly like the
 * client fetch path. Notifies listeners, same as a completed fetch.
 * Server/bundled data carries the generated baseline version.
 */
export function setServerScheduleData(data: LineScheduleData[]): void {
  _schedulePromise = null;
  activateScheduleData(remapScheduleIds(data), BUNDLED_SCHEDULE_VERSION, false);
}

/** Advertised manifest version of the active timetable. */
export function getActiveScheduleVersion(): string {
  return _activeScheduleVersion;
}

/**
 * Non-blocking background refresh: adopt a newer validated + persisted
 * timetable when the manifest advertises one. Deduped across callers.
 * Never throws; any failure leaves the active timetable untouched.
 */
export function refreshScheduleData(): Promise<boolean> {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = refreshScheduleDataRepo(_activeScheduleVersion, {
    activate: (data, version) => activateScheduleData(remapScheduleIds(data), version, true),
    // Unchanged chunks reuse the in-memory dataset — no IndexedDB re-read,
    // no repeated parse, no redundant download.
    readActiveData: () => _scheduleData,
  })
    .catch(() => false)
    .finally(() => {
      _refreshPromise = null;
    });
  return _refreshPromise;
}

export function onScheduleDataReady(callback: () => void): () => void {
  if (_scheduleData) {
    callback();
    return () => {};
  }
  _listeners.push(callback);
  return () => {
    _listeners = _listeners.filter((fn) => fn !== callback);
  };
}

export { getScheduleData as loadScheduleData };

function getSchedules(): LineScheduleData[] {
  return _scheduleData ?? [];
}

export type Departure = {
  time: string;
  direction: string;
  directionName: string;
  isExpress: boolean;
  line: number;
  minutesUntil: number;
};

export function getCurrentDayType(at?: Date, isHolidayDate?: IsHolidayDate): DayType {
  if (isHolidayDate) {
    return scheduleDayToDayType(
      getMetroScheduleDayType(at ?? new Date(), isHolidayDate),
    );
  }
  return tehranParts((at ?? new Date()).getTime()).dayType;
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

type IndexedDeparture = { train: TrainSchedule; stopIndex: number; minute: number };

/** Previously each card scanned all trains for its line. Build a single
 * index per line/service day, sharing stop references rather than copying
 * the entire timetable for every station. Keep at most two days per line
 * worth of indexes across the app. Ordering and terminal exclusion match
 * the original selectors exactly. */
function departuresByStation(line: number, day: DayType) {
  const key = `${line}:${day}`;
  const cached = departureIndexes.get(key);
  if (cached) {
    departureIndexes.delete(key);
    departureIndexes.set(key, cached);
    return cached;
  }
  const index = new Map<string, IndexedDeparture[]>();
  for (const group of getSchedules()) {
    if (group.line !== line) continue;
    for (const train of group.trains) {
      if (train.dayType !== day || !train.stops.length) continue;
      const terminal = train.stops[train.stops.length - 1].stationId;
      const seen = new Set<string>();
      for (const [stopIndex, stop] of train.stops.entries()) {
        if (stop.stationId === terminal || seen.has(stop.stationId)) continue;
        seen.add(stop.stationId);
        const entries = index.get(stop.stationId) ?? [];
        entries.push({ train, stopIndex, minute: timeToMinutes(stop.time) });
        index.set(stop.stationId, entries);
      }
    }
  }
  for (const entries of index.values()) entries.sort((a, b) => a.minute - b.minute);
  departureIndexes.set(key, index);
  while (departureIndexes.size > 14) departureIndexes.delete(departureIndexes.keys().next().value!);
  return index;
}

function materializeDeparture(row: IndexedDeparture, nowMinutes = 0): Departure {
  const { train, stopIndex, minute } = row;
  const directionId = train.stops[train.stops.length - 1].stationId;
  return {
    time: train.stops[stopIndex].time,
    direction: directionId,
    directionName: getStation(directionId)?.name.fa ?? directionId,
    isExpress: train.isExpress,
    line: train.line,
    minutesUntil: minute - nowMinutes,
  };
}

/** A cheap availability query for the directory's timetable button.
 * Do not build three full daily schedules for every rendered station. */
export function hasStationTimetable(stationIdInput: string, line: number): boolean {
  const stationId = normId(stationIdInput);
  if (!canBoardAtStation(stationId, line)) return false;
  if (!timetablePresence) {
    timetablePresence = new Set();
    for (const group of getSchedules()) {
      for (const train of group.trains) {
        if (!["saturday_wednesday", "thursday", "friday"].includes(train.dayType) || !train.stops.length) continue;
        const terminal = train.stops[train.stops.length - 1].stationId;
        for (const stop of train.stops) {
          if (stop.stationId !== terminal) timetablePresence.add(`${group.line}:${stop.stationId}`);
        }
      }
    }
  }
  return timetablePresence.has(`${line}:${stationId}`);
}

export function getNextDepartures(
  stationIdInput: string,
  line: number,
  dayType?: DayType,
  maxResults: number = 5,
  at?: Date,
): Departure[] {
  const stationId = normId(stationIdInput);
  if (!canBoardAtStation(stationId, line)) return [];
  const dt = dayType ?? getCurrentDayType();
  // Tehran wall clock; never use the device timezone for departure filtering.
  const nowMinutes = tehranParts((at ?? new Date()).getTime()).minuteOfDay;
  const rows = departuresByStation(line, dt).get(stationId) ?? [];
  return rows.filter(row => !(row.minute < nowMinutes)).slice(0, maxResults)
    .map(row => materializeDeparture(row, nowMinutes));
}

export function getStationDepartures(
  stationIdInput: string,
  dayType?: DayType,
  maxPerLine: number = 3,
): { line: number; departures: Departure[] }[] {
  const stationId = normId(stationIdInput);
  const station = getStation(stationId);
  if (!station) return [];
  return getOperationalStationLines(stationId).map((line) => ({
    line,
    departures: getNextDepartures(stationId, line, dayType, maxPerLine),
  }));
}

export function getAllDepartures(
  stationIdInput: string,
  line: number,
  dayType?: DayType,
): Departure[] {
  const stationId = normId(stationIdInput);
  if (!canBoardAtStation(stationId, line)) return [];
  const rows = departuresByStation(line, dayType ?? getCurrentDayType()).get(stationId) ?? [];
  return rows.map(row => materializeDeparture(row));
}

export function getScheduleTravelTime(
  fromIdInput: string,
  toIdInput: string,
  line: number,
  dayType?: DayType,
): number | null {
  const fromId = normId(fromIdInput);
  const toId = normId(toIdInput);
  const dt = dayType ?? getCurrentDayType();

  for (const ls of getSchedules()) {
    if (ls.line !== line) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const fromIdx = train.stops.findIndex((s) => s.stationId === fromId);
      const toIdx = train.stops.findIndex((s) => s.stationId === toId);
      if (fromIdx === -1 || toIdx === -1) continue;
      if (toIdx <= fromIdx) continue;
      return (timeToMinutes(train.stops[toIdx].time) - timeToMinutes(train.stops[fromIdx].time)) * 60;
    }
  }
  return null;
}

export function getBestSegmentTime(
  fromIdInput: string,
  toIdInput: string,
  line: number,
  dayType?: DayType,
): number | null {
  const fromId = normId(fromIdInput);
  const toId = normId(toIdInput);
  const dt = dayType ?? getCurrentDayType();
  let best: number | null = null;

  for (const ls of getSchedules()) {
    if (ls.line !== line) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const fromIdx = train.stops.findIndex((s) => s.stationId === fromId);
      const toIdx = train.stops.findIndex((s) => s.stationId === toId);
      if (fromIdx === -1 || toIdx === -1) continue;
      if (toIdx <= fromIdx) continue;
      const diff = (timeToMinutes(train.stops[toIdx].time) - timeToMinutes(train.stops[fromIdx].time)) * 60;
      if (diff > 0 && (best === null || diff < best)) best = diff;
    }
  }
  return best;
}

export type TripResult = {
  train: TrainSchedule;
  departTime: string;
  arriveTime: string;
  travelMinutes: number;
};

export function findBestTrip(
  fromIdInput: string,
  toIdInput: string,
  line: number,
  afterMinutes: number,
  dayType?: DayType,
  options?: { expressOnly?: boolean; localOnly?: boolean },
): TripResult | null {
  const fromId = normId(fromIdInput);
  const toId = normId(toIdInput);
  const dt = dayType ?? getCurrentDayType();
  let bestArrival = Infinity;
  let bestResult: TripResult | null = null;

  for (const ls of getSchedules()) {
    if (ls.line !== line) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const fromIdx = train.stops.findIndex((s) => s.stationId === fromId);
      const toIdx = train.stops.findIndex((s) => s.stationId === toId);
      if (fromIdx === -1 || toIdx === -1) continue;
      if (toIdx <= fromIdx) continue;
      if (options?.expressOnly && !train.isExpress) continue;
      if (options?.localOnly && train.isExpress) continue;

      const departMin = timeToMinutes(train.stops[fromIdx].time);
      const arriveMin = timeToMinutes(train.stops[toIdx].time);
      if (departMin < afterMinutes) continue;

      if (arriveMin < bestArrival) {
        bestArrival = arriveMin;
        bestResult = {
          train,
          departTime: train.stops[fromIdx].time,
          arriveTime: train.stops[toIdx].time,
          travelMinutes: arriveMin - departMin,
        };
      }
    }
  }
  return bestResult;
}

export type TripLookupResult =
  | { status: "found"; trip: TripResult }
  | { status: "missing_schedule_data" }
  | { status: "no_service" };

// Keep timetable order for ties and cache only the last 48 requested
// segments. null means no timetable, [] means no train on this segment.
type Ride = { train: TrainSchedule; fromIdx: number; toIdx: number; departMin: number; arriveMin: number };
const tripIndexes = new Map<string, Ride[] | null>();
function ridesBetween(line: number, day: DayType, from: string, to: string) {
  const key = JSON.stringify([line, day, from, to]);
  const cached = tripIndexes.get(key);
  if (cached !== undefined) {
    tripIndexes.delete(key);
    tripIndexes.set(key, cached);
    return cached;
  }
  let rides: Ride[] | null = null;
  for (const group of getSchedules()) {
    if (group.line !== line) continue;
    for (const train of group.trains) {
      if (train.dayType !== day) continue;
      rides ??= [];
      const fromIdx = train.stops.findIndex(s => s.stationId === from);
      if (fromIdx < 0) continue;
      const toIdx = train.stops.findIndex(s => s.stationId === to);
      if (toIdx <= fromIdx) continue;
      const departMin = parseServiceTimeToMinutes(train.stops[fromIdx].time);
      let arriveMin = parseServiceTimeToMinutes(train.stops[toIdx].time);
      if (arriveMin < departMin) arriveMin += 24 * 60;
      rides.push({ train, fromIdx, toIdx, departMin, arriveMin });
    }
  }
  if (tripIndexes.size >= 48) tripIndexes.delete(tripIndexes.keys().next().value!);
  tripIndexes.set(key, rides);
  return rides;
}

/**
 * Typed timetable lookup for one ride leg (specific line/from/to/dayType).
 * - "found": a train departs at/after afterMinutes (service-minute clock,
 *   24h+ aware so post-midnight times like 24:06 work).
 * - "missing_schedule_data": no schedule rows exist for this line/dayType
 *   (data not loaded, or the line has no published service) — geometric
 *   fallback is allowed.
 * - "no_service": the timetable covers this line/dayType but offers no
 *   departure for this lookup — never synthesize a fallback train.
 * Forward and reverse lookups share the same bounded segment index.
 */
export function findTripDetailed(
  fromIdInput: string,
  toIdInput: string,
  line: number,
  afterMinutes: number,
  dayType?: DayType,
  options?: { expressOnly?: boolean; localOnly?: boolean },
): TripLookupResult {
  const fromId = normId(fromIdInput);
  const toId = normId(toIdInput);
  const dt = dayType ?? getCurrentDayType();
  if (_scheduleData === null) return { status: "missing_schedule_data" };
  const rides = ridesBetween(line, dt, fromId, toId);
  if (!rides) return { status: "missing_schedule_data" };

  let bestArrival = Infinity;
  let bestResult: TripResult | null = null;
  for (const { train, fromIdx, toIdx, departMin, arriveMin } of rides) {
    if (options?.expressOnly && !train.isExpress) continue;
    if (options?.localOnly && train.isExpress) continue;
    if (departMin < afterMinutes) continue;

    if (arriveMin < bestArrival) {
      bestArrival = arriveMin;
      bestResult = {
        train,
        departTime: train.stops[fromIdx].time,
        arriveTime: train.stops[toIdx].time,
        travelMinutes: arriveMin - departMin,
      };
    }
  }
  if (!bestResult) return { status: "no_service" };
  return { status: "found", trip: bestResult };
}

/** Latest compatible departure in an inclusive service-minute window.
 * Boarding is not an earliest-arrival search: a later express train must
 * never replace a train that has already left.
 */
export function findRecentBoardingTrip(
  fromId: string, toId: string, line: number,
  earliestMinute: number, latestMinute: number, dayType: DayType,
): TripResult | null {
  const rides = ridesBetween(line, dayType, normId(fromId), normId(toId));
  let best: Ride | undefined;
  for (const ride of rides ?? []) {
    if (ride.departMin < earliestMinute || ride.departMin > latestMinute || ride.arriveMin <= ride.departMin) continue;
    if (!best || ride.departMin > best.departMin ||
        (ride.departMin === best.departMin && ride.arriveMin < best.arriveMin)) best = ride;
  }
  return best ? {
    train: best.train,
    departTime: best.train.stops[best.fromIdx].time,
    arriveTime: best.train.stops[best.toIdx].time,
    travelMinutes: best.arriveMin - best.departMin,
  } : null;
}

/**
 * Reverse timetable lookup for one ride leg (specific line/from/to/dayType).
 * Mirror of findTripDetailed over arrivals instead of departures:
 * - "found": the train serving from->to with the LATEST departure whose
 *   arrival is at/before beforeMinutes (service-minute clock, 24h+ aware so
 *   post-midnight arrivals like 24:06 compare correctly). Selection order:
 *   latest departure, then earliest arrival, then first row in dataset order
 *   (deterministic final tie-break — never input-dependent randomness).
 * - "missing_schedule_data": no schedule rows exist for this line/dayType —
 *   the caller's geometric fallback is allowed.
 * - "no_service": the timetable covers this line/dayType but no train
 *   arrives in time — never synthesize a fallback train.
 */
export function findTripArrivingByDetailed(
  fromIdInput: string,
  toIdInput: string,
  line: number,
  beforeMinutes: number,
  dayType?: DayType,
  options?: { expressOnly?: boolean; localOnly?: boolean },
): TripLookupResult {
  const fromId = normId(fromIdInput);
  const toId = normId(toIdInput);
  const dt = dayType ?? getCurrentDayType();
  if (_scheduleData === null) return { status: "missing_schedule_data" };
  const rides = ridesBetween(line, dt, fromId, toId);
  if (!rides) return { status: "missing_schedule_data" };

  let best: { depart: number; arrive: number; result: TripResult } | null = null;
  for (const { train, fromIdx, toIdx, departMin, arriveMin } of rides) {
    if (options?.expressOnly && !train.isExpress) continue;
    if (options?.localOnly && train.isExpress) continue;
    if (arriveMin > beforeMinutes) continue;

    const candidate: TripResult = {
      train,
      departTime: train.stops[fromIdx].time,
      arriveTime: train.stops[toIdx].time,
      travelMinutes: arriveMin - departMin,
    };
    if (
      !best ||
      departMin > best.depart ||
      (departMin === best.depart && arriveMin < best.arrive)
    ) {
      best = { depart: departMin, arrive: arriveMin, result: candidate };
    }
  }
  if (!best) return { status: "no_service" };
  return { status: "found", trip: best.result };
}

export function getTrainArrivalAtStation(
  stationIdInput: string,
  line: number,
  dayType?: DayType,
): number | null {
  const stationId = normId(stationIdInput);
  const dt = dayType ?? getCurrentDayType();

  for (const ls of getSchedules()) {
    if (ls.line !== line) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const stop = train.stops.find((s) => s.stationId === stationId);
      if (stop) return timeToMinutes(stop.time);
    }
  }
  return null;
}

export function getArrivalFromOrigin(
  originIdInput: string,
  destIdInput: string,
  line: number,
  afterMinutes: number,
  dayType?: DayType,
): number | null {
  const originId = normId(originIdInput);
  const destId = normId(destIdInput);
  const dt = dayType ?? getCurrentDayType();

  for (const ls of getSchedules()) {
    if (ls.line !== line) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const originIdx = train.stops.findIndex((s) => s.stationId === originId);
      const destIdx = train.stops.findIndex((s) => s.stationId === destId);
      if (originIdx === -1 || destIdx === -1) continue;
      if (destIdx <= originIdx) continue;
      const departMinutes = timeToMinutes(train.stops[originIdx].time);
      if (departMinutes < afterMinutes) continue;
      return timeToMinutes(train.stops[destIdx].time);
    }
  }
  return null;
}

export function checkConnection(
  transferStationIdInput: string,
  nextLine: number,
  arrivalMinutes: number,
  dayType?: DayType,
): { available: boolean; nextDeparture: number | null } {
  const transferStationId = normId(transferStationIdInput);
  const dt = dayType ?? getCurrentDayType();
  let earliest = Infinity;

  for (const ls of getSchedules()) {
    if (ls.line !== nextLine) continue;
    for (const train of ls.trains) {
      if (train.dayType !== dt) continue;
      const stop = train.stops.find((s) => s.stationId === transferStationId);
      if (!stop) continue;
      const depMinutes = timeToMinutes(stop.time);
      if (depMinutes > arrivalMinutes && depMinutes < earliest) earliest = depMinutes;
    }
  }

  return {
    available: earliest < Infinity,
    nextDeparture: earliest < Infinity ? earliest : null,
  };
}
