import { describe, expect, it } from "vitest";
import { rideNotificationAttention } from "./inbox";

describe("ride reminder attention", () => {
  it("requests system attention for a background or unsounded reminder", () => {
    expect(rideNotificationAttention()).toEqual({ silent: false, renotify: true, vibrate: [250, 100, 250] });
  });
  it("does not duplicate an already-played foreground chime", () => {
    expect(rideNotificationAttention(true)).toEqual({ silent: true, renotify: false });
  });
});
