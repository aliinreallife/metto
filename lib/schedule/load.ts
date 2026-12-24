import { prepareSchedule, type PreparedSchedule } from "./bootstrap";
import { appendRow, type ScheduleMessage } from "./worker-messages";

function startWorker(): Worker {
  // A precached response can replace the worker URL and strip Turbopack's
  // #params bootstrap fragment. This entry has no runtime chunk dependencies.
  return new Worker("/timetable.worker.js", { name: "metto-timetable" });
}

// A stale SW, an embedded browser or CSP can prevent starting a worker.
// On infrastructure failure, release the partial clone and run the original
// repository path in this page. The provider still owns retry/backoff.
export async function loadPreparedSchedule(): Promise<PreparedSchedule | null> {
  if (process.env.NODE_ENV === "development" ||
      typeof window === "undefined" || typeof Worker === "undefined") return prepareSchedule();
  let worker: Worker;
  try {
    worker = startWorker();
  } catch {
    return prepareSchedule();
  }
  // null means a completed repository miss. Only infrastructure errors
  // (undefined) need a second attempt without a worker.
  const result = await new Promise<PreparedSchedule | null | undefined>((resolve) => {
    const data: PreparedSchedule["data"] = [];
    // Repository fetches already abort at 30s. Bound startup and transport
    // as well (including a blocked IndexedDB open or missing worker script).
    const timeout = setTimeout(() => finish(), 35_000);
    function finish(value?: PreparedSchedule | null) {
      clearTimeout(timeout);
      worker.terminate();
      resolve(value);
    }
    worker.onerror = (event) => {
      event.preventDefault();
      finish();
    };
    worker.onmessageerror = () => finish();
    worker.onmessage = ({ data: message }: MessageEvent<ScheduleMessage>) => {
      if (message.type === "unavailable") {
        finish(null);
      } else if (message.type === "row" && (message.start || data.length > 0)) {
        appendRow(data, message);
      } else if (message.type === "done" && data.length && data.length === message.rows) {
        finish({ data, version: message.version, source: message.source });
      } else {
        finish();
      }
    };
    try {
      worker.postMessage("start");
    } catch {
      finish();
    }
  });
  return result === undefined ? prepareSchedule() : result;
}
