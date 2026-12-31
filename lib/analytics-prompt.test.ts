import { describe, expect, it } from "vitest";
import { analyticsPromptEntry } from "./analytics-prompt";

describe("optional prompt entry", () => {
  it("offers the choice on idle home and planner pages", () => {
    for (const path of ["/", "/route", "/isfahan", "/isfahan/route"]) {
      expect(analyticsPromptEntry(path, "?lang=fa", "")).toBe(true);
    }
  });
  it("never interrupts map, station, nearby, deep-linked or advanced journeys", () => {
    for (const path of ["/map", "/stations", "/nearby", "/privacy", "/isfahan/map", "/tehran/stations/tajrish"]) {
      expect(analyticsPromptEntry(path, "", "")).toBe(false);
    }
    for (const query of ["?from=a", "?to=b", "?op=x", "?dp=x", "?at=123", "?arrive=123"]) {
      expect(analyticsPromptEntry("/route", query, "")).toBe(false);
    }
    expect(analyticsPromptEntry("/", "", "#donate")).toBe(false);
  });
});
