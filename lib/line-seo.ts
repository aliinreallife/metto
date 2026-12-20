import { CITY_LINES, CITY_STATIONS, CITY_EDGES, type CityStation } from "./city-catalog";
import { getUntimedCityPlanner } from "./city-previews";
import { getCityMeta, type CityId } from "./cities";
import { ROUTES } from "./metro/routes";
import { SEGMENTS } from "./metro/segments";
import { cityStationSeoPath } from "./station-seo";

export type LineGuide = {
  city: CityId;
  number: string;
  color: string;
  onColor: string;
  timing: boolean;
  groups: { id: string; stations: { id: string; name: CityStation["names"]; localId: string; href: string | null; transfers: string[] }[] }[];
};

export function lineSeoPath(city: CityId, number: string) {
  return `/${city}/lines/${number}`;
}

type RiderText = { text: CityStation["names"]; href?: string };
export type LineRiderGuide = { paragraphs: RiderText[][]; descriptionFa?: string };

/** Rider guidance for the published Tehran lines. The timetable, not the
 * ends of the track, distinguishes the main directions and short turns. */
export function lineRiderGuide(guide: LineGuide, published: readonly LineGuide[]): LineRiderGuide | undefined {
  if (guide.city !== "tehran" || !["1", "2", "5"].includes(guide.number)) return;

  const stations = guide.groups.flatMap(group => group.stations);
  const stationHref = (id: string) => stations.find(station => station.localId === id)?.href ?? undefined;
  const transferHref = (id: string, number: string) => {
    const target = published.find(line => line.city === guide.city && line.number === number);
    if (!stations.some(station => station.localId === id && station.transfers.includes(number)) ||
        !target?.groups.some(group => group.stations.some(station => station.localId === id))) return;
    return lineSeoPath(guide.city, number);
  };
  const part = (fa: string, en: string, href?: string): RiderText => ({ text: { fa, en }, href });

  switch (guide.number) {
    case "1":
      return {
        descriptionFa: "مسیر و ترتیب ایستگاه‌های خط ۱ مترو تهران از تجریش تا کهریزک، مسیر پرند از شاهد - باقرشهر و ایستگاه‌های تقاطعی.",
        paragraphs: [
          [part("مسیر اصلی خط ۱ از تجریش تا کهریزک است. بعضی قطارهای جنوب‌رو فقط تا شهر ری می‌روند. برای کهریزک، قبل از سوار شدن مقصد قطار را چک کن.",
                "Line 1 runs between Tajrish and Kahrizak. Some southbound trains end at Shahr-e Rey. If you're going to Kahrizak, check the train's destination before boarding.")],
          [part("برای پرند، در ایستگاه ", "For Parand, change trains at "),
           part("شاهد - باقرشهر", "Shahed - BagherShahr", stationHref("shahed-baghershahr")),
           part(" قطار عوض کن. در ایستگاه امام خمینی می‌توانی به ", ". Change to "),
           part("خط ۲", "Line 2", transferHref("imam-khomeini", "2")),
           part(" بروی.", " at Imam Khomeini station.")],
        ],
      };
    case "5":
      return {
        descriptionFa: "مسیر و ترتیب ایستگاه‌های خط ۵ مترو تهران از صادقیه به کرج و گلشهر، با تقاطع خط ۲ در صادقیه و خط ۴ در ارم سبز.",
        paragraphs: [
          [part("از تهران (صادقیه) قطار به‌سمت گلشهر را بگیر و برای رفتن به کرج در ", "From Tehran (Sadeghiyeh), take a train toward Golshahr and get off at "),
           part("ایستگاه کرج", "Karaj station", stationHref("karaj")),
           part(" پیاده شو. برای برگشت از کرج، قطار به‌سمت تهران (صادقیه) را بگیر.", ". From Karaj, the return direction is Tehran (Sadeghiyeh).")],
          [part("در تهران (صادقیه) می‌توانی به ", "Change to "),
           part("خط ۲", "Line 2", transferHref("tehran-sadeghiyeh", "2")),
           part(" و در ارم سبز به ", " at Tehran (Sadeghiyeh) or "),
           part("خط ۴", "Line 4", transferHref("eram-e-sabz", "4")),
           part(" بروی.", " at Eram-e Sabz.")],
        ],
      };
    case "2":
      return {
        paragraphs: [
          [part("برای تجریش یا کهریزک، در ایستگاه امام خمینی به ", "For Tajrish or Kahrizak, change at Imam Khomeini to "),
           part("خط ۱", "Line 1", transferHref("imam-khomeini", "1")),
           part(" برو. برای کرج یا گلشهر، در تهران (صادقیه) به ", ". For Karaj or Golshahr, change at Tehran (Sadeghiyeh) to "),
           part("خط ۵", "Line 5", transferHref("tehran-sadeghiyeh", "5")),
           part(" برو.", ".")],
        ],
      };
  }
}

const stationById = new Map(CITY_STATIONS.map(station => [station.id, station]));

// Preserve the source's route/branch boundaries. Split at unavailable track;
// an operational pass-through station may be omitted from the boarding list,
// but never turn an unavailable track into a passenger connection.
function operationalGroups(
  stops: readonly { id: string; boardable: boolean }[],
  connected: (a: string, b: string) => boolean,
  lineId: string,
): LineGuide["groups"][number]["stations"][] {
  const groups: LineGuide["groups"][number]["stations"][] = [];
  let group: LineGuide["groups"][number]["stations"] = [];
  function flush() {
    if (group.length >= 2) groups.push(group);
    group = [];
  }
  stops.forEach((stop, index) => {
    if (index > 0 && !connected(stops[index - 1].id, stop.id)) flush();
    const station = stationById.get(stop.id);
    if (!stop.boardable || !station || station.status !== "operational" || !station.operationalLineIds.includes(lineId)) return;
    const meta = getCityMeta(station.cityId)!;
    group.push({
      id: station.id, name: station.names, localId: station.localId,
      href: meta.timing ? cityStationSeoPath(station.cityId, station.localId) : null,
      transfers: station.operationalLineIds.filter(id => id !== lineId).map(id => id.split(":").at(-1)!),
    });
  });
  flush();
  return groups;
}

export function buildLineGuides(cityIds: readonly CityId[]): LineGuide[] {
  return CITY_LINES.flatMap(line => {
    const meta = getCityMeta(line.cityId)!;
    if (!cityIds.includes(line.cityId) || meta.release !== "public") return [];
    const number = line.id.split(":").at(-1)!;
    if (!/^\d+$/.test(number)) return [];
    const groups: LineGuide["groups"] = [];
    if (line.cityId === "tehran") {
      for (const route of ROUTES.filter(route => route.lineId === Number(number))) {
        const tracks = SEGMENTS.filter(segment => segment.routeId === route.id && segment.status === "operational");
        const stops = route.stops.map(stop => ({ id: `tehran:station:${stop.stationId}`, boardable: stop.status === "operational" }));
        const chains = operationalGroups(stops, (a, b) => tracks.some(track => {
          const from = `tehran:station:${track.from}`, to = `tehran:station:${track.to}`;
          return (a === from && b === to) || (a === to && b === from);
        }), line.id);
        chains.forEach((stations, i) => groups.push({ id: `${route.id}:${i}`, stations }));
      }
    } else {
      const planner = getUntimedCityPlanner(line.cityId);
      const tracks = CITY_EDGES.filter(edge => edge.lineId === line.id && edge.status === "operational");
      const stops = (planner?.getLineStationIds(line.id) ?? []).map(id => ({ id, boardable: true }));
      operationalGroups(stops, (a, b) => tracks.some(track =>
        (track.from === a && track.to === b) || (track.from === b && track.to === a)), line.id)
        .forEach((stations, i) => groups.push({ id: `${line.id}:${i}`, stations }));
    }
    if (!groups.length) return [];
    return [{ city: line.cityId, number, color: line.color, onColor: line.onColor, timing: meta.timing, groups }];
  });
}

/** Small serializable projection for the directory. Use the same eligibility
 * and branch boundaries as the published line pages, not the planned network. */
export type NetworkLineSummary = {
  number: string;
  href: string;
  color: string;
  onColor: string;
  count: number;
  sections: number;
  first: CityStation["names"];
  last: CityStation["names"];
};

function contrastInk(color: string, fallback: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return fallback;
  const [r, g, b] = [1, 3, 5].map(i => {
    const x = parseInt(color.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

export function networkLineSummaries(city: CityId): NetworkLineSummary[] {
  return buildLineGuides([city]).map(guide => {
    // The card identifies the longest published section and indicates other
    // sections separately; it never joins disconnected endpoints.
    const main = guide.groups.reduce((a, b) => a.stations.length >= b.stations.length ? a : b);
    return {
      number: guide.number, href: lineSeoPath(city, guide.number),
      color: guide.color, onColor: contrastInk(guide.color, guide.onColor),
      count: new Set(guide.groups.flatMap(group => group.stations.map(station => station.id))).size,
      sections: guide.groups.length,
      first: main.stations[0].name, last: main.stations.at(-1)!.name,
    };
  }).sort((a, b) => Number(a.number) - Number(b.number));
}
