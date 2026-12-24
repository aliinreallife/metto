import type { LineScheduleData } from "../schedule-data";
import type { PreparedSchedule } from "./bootstrap";

// Structured-cloning 109k stops back in one message can itself block input.
// Send bounded slices in order. A row is not uniquely identified by line
// number or scheduleKey (branches and repeated groups must stay distinct).
export type ScheduleMessage =
  | { type: "row"; start: boolean; row: LineScheduleData }
  | { type: "done"; version: string; source: PreparedSchedule["source"]; rows: number }
  | { type: "unavailable" };

export function sendSchedule(result: PreparedSchedule, send: (message: ScheduleMessage) => void) {
  const batch = 64;
  for (const row of result.data) {
    for (let i = 0; i < row.trains.length; i += batch) {
      send({
        type: "row",
        start: i === 0,
        row: { ...row, trains: row.trains.slice(i, i + batch) },
      });
    }
  }
  send({ type: "done", version: result.version, source: result.source, rows: result.data.length });
}

export function appendRow(rows: LineScheduleData[], message: Extract<ScheduleMessage, { type: "row" }>) {
  if (message.start) rows.push(message.row);
  else rows[rows.length - 1].trains.push(...message.row.trains);
}
