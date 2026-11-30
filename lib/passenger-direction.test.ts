import { describe, expect, it } from "vitest";
import { passengerDirectionTerminal } from "./passenger-direction";
import { computeRouteTopology } from "./route";

describe("passenger-facing direction names", () => {
  it("uses Allameh Jafari rather than unfinished Chaharbagh on line 4", () => {
    const topology = computeRouteTopology("shahrak-e-ekbatan", "eram-e-sabz")!;
    const leg = topology.segments.find(s => s.line === 4)!;
    expect(leg.terminal).toBe("chaharbagh");
    expect(passengerDirectionTerminal({ ...leg, physicalTerminal: leg.terminal })).toBe("allameh-jafari");
    expect(passengerDirectionTerminal({ ...leg, physicalTerminal: leg.terminal, trainTerminal: "chaharbagh" })).toBe("allameh-jafari");
  });
  it("preserves eastbound direction and real short-turn destinations", () => {
    expect(passengerDirectionTerminal({ line: 4, routeId: "line-4-main", stations: ["eram-e-sabz", "shahrak-e-ekbatan"], physicalTerminal: "shahid-kolahdooz" })).toBe("shahid-kolahdooz");
    expect(passengerDirectionTerminal({ line: 4, routeId: "line-4-main", stations: ["shahrak-e-ekbatan", "eram-e-sabz"], physicalTerminal: "chaharbagh", trainTerminal: "eram-e-sabz" })).toBe("eram-e-sabz");
  });
  it("uses Golshahr for the main service but not rides beyond Golshahr", () => {
    const main = { line: 5, routeId: "line-5-main", stations: ["tehran-sadeghiyeh", "karaj"], physicalTerminal: "shahid-sepahbod-qasem-soleimani" };
    expect(passengerDirectionTerminal(main)).toBe("golshahr");
    expect(passengerDirectionTerminal({ ...main, stations: ["golshahr", "shahid-sepahbod-qasem-soleimani"] })).toBe("shahid-sepahbod-qasem-soleimani");
  });
  it("uses Dowlat Abad for ordinary line 6 journeys and preserves branch terminals", () => {
    expect(passengerDirectionTerminal({ line: 6, routeId: "line-6-main", stations: ["kouhsar", "shahran"], physicalTerminal: "haram-e-hazrat-e-abdol-azim" })).toBe("shohada-ye-dowlat-abad");
    expect(passengerDirectionTerminal({ line: 4, routeId: "line-4-mehrabad", stations: ["bimeh", "mehrabad-airport-terminal-1-2"], physicalTerminal: "mehrabad-airport-terminal-4-6" })).toBe("mehrabad-airport-terminal-4-6");
  });
});
