import { prepareSchedule } from "./bootstrap";
import { sendSchedule, type ScheduleMessage } from "./worker-messages";

const send = (message: ScheduleMessage) => self.postMessage(message);

self.onmessage = async () => {
  try {
    const result = await prepareSchedule();
    if (result) sendSchedule(result, send);
    else send({ type: "unavailable" });
  } catch {
    send({ type: "unavailable" });
  }
};
