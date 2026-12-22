// The legacy Line 1 timetable reuses one name for three different places.
// See docs/route-estimates.md, "Timetable identity exclusions". Keep the
// station guide from quoting these times pending a reviewed source update.
// At the downtown interchange Line 2 has its own unambiguous timetable.
export function unconfirmedLineOne(stationId: string): boolean {
  return stationId === "imam-khomeini" || stationId === "holy-shrine-of-imam-khomeini" ||
    stationId === "emam-khomeini-airport";
}

export function canShowGuideTimes(stationId: string, line: number) {
  return line !== 1 || !unconfirmedLineOne(stationId);
}
