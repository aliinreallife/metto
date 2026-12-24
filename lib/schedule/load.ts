import { prepareSchedule, type PreparedSchedule } from "./bootstrap";
import { appendRow, type ScheduleMessage } from "./worker-messages";

function startWorker(): Worker {
  return new Worker(new URL("./bootstrap.worker.ts", import.meta.url), {
    name: "metto-timetable",
    type: "module",
  });
}

// A stale SW, an embedded browser or CSP can prevent starting a worker.
// On infrastructure failure, release the partial clone and run the original
// repository path in this page. The provider still owns retry/backoff.
export async function loadPreparedSchedule(
  createWorker = startWorker,
): Promise<PreparedSchedule | null> {
  if (typeof window === "undefined" || typeof Worker === "undefined") return prepareSchedule();
  let worker: Worker;
  try {
    worker = createWorker();
  } catch {
    return prepareSchedule();
  }
  const result = await new Promise<PreparedSchedule | null>((resolve) => {
    const data: PreparedSchedule["data"] = [];
    // Repository fetches already abort at 30s. Bound startup and transport
    // as well (including a blocked IndexedDB open or missing worker script).
    const timeout = setTimeout(() => finish(null), 35_000);
    function finish(value: PreparedSchedule | null) {
      clearTimeout(timeout);
      worker.terminate();
      resolve(value);
    }
    worker.onerror = (event) => {
      event.preventDefault();
      finish(null);
    };
    worker.onmessageerror = () => finish(null);
    worker.onmessage = ({ data: message }: MessageEvent<ScheduleMessage>) => {
      if (message.type === "row") {
        appendRow(data, message);
      } else if (message.type === "done" && data.length && data.length === message.rows) {
        finish({ data, version: message.version, source: message.source });
      } else {
        finish(null);
      }
    };
    try {
      worker.postMessage("start");
    } catch {
      finish(null);
    }
  });
  return result ?? prepareSchedule();
}
