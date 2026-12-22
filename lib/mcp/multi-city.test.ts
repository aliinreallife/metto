// Multi-city coverage for the shared MCP server, WebMCP client executors,
// and REST API route handlers (Tehran, Mashhad, Isfahan, Tabriz).
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { GET as getCitiesRoute } from "../../app/api/cities/route";
import { GET as getRouteApi } from "../../app/api/route/route";
import { GET as getStationsApi } from "../../app/api/stations/route";
import { GET as getStationApi } from "../../app/api/station/[id]/route";
import { GET as getNearbyApi } from "../../app/api/nearby/route";
import { executeWebMcpTool } from "./client-executors";
import { createMettoMcpServer } from "./create-server";

const TUESDAY_MORNING = "2026-11-03T10:00:00+03:30";

async function withMcpClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createMettoMcpServer();
  await server.connect(serverTransport);
  const client = new Client({ name: "multi-city-test", version: "0.0.0" });
  await client.connect(clientTransport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

describe("multi-city MCP & WebMCP", () => {
  it("lists stations for each city and all cities combined", async () => {
    const all = await executeWebMcpTool("list_stations", { city: "all" });
    expect(all.isError).not.toBe(true);
    const allData = all.structuredContent as { count: number; stations: { city: string }[] };
    expect(allData.count).toBeGreaterThan(200);
    const cities = new Set(allData.stations.map((s) => s.city));
    expect(cities).toEqual(new Set(["tehran", "mashhad", "isfahan", "tabriz"]));

    const isfahan = await executeWebMcpTool("list_stations", { city: "isfahan" });
    expect(isfahan.isError).not.toBe(true);
    expect((isfahan.structuredContent as { count: number }).count).toBe(20);

    const tabriz = await executeWebMcpTool("list_stations", { city: "tabriz", search: "ساعت" });
    expect(tabriz.isError).not.toBe(true);
    expect((tabriz.structuredContent as { count: number }).count).toBe(1);
  });

  it("plans Mashhad path-only routes and rejects timing arguments", async () => {
    const ok = await executeWebMcpTool("get_route", {
      from: "mashhad:station:airport",
      to: "mashhad:station:tabarsi",
    });
    expect(ok.isError).not.toBe(true);
    const data = ok.structuredContent as {
      city: string;
      status: string;
      timing: string;
      stops: number;
      transfers: number;
      travelTimeMinutes: number | null;
      estimatedArrival: string | null;
      canonicalUrl: string;
    };
    expect(data.city).toBe("mashhad");
    expect(data.status).toBe("path_only");
    expect(data.timing).toBe("unavailable");
    expect(data.stops).toBeGreaterThan(10);
    expect(data.transfers).toBe(1);
    expect(data.travelTimeMinutes).toBeNull();
    expect(data.estimatedArrival).toBeNull();
    expect(data.canonicalUrl).toContain("/mashhad/route?");

    const timed = await executeWebMcpTool("get_route", {
      city: "mashhad",
      from: "airport",
      to: "tabarsi",
      depart_at: TUESDAY_MORNING,
    });
    expect(timed.isError).toBe(true);
  });

  it("plans Isfahan and Tabriz timetable routes via MCP", async () => {
    await withMcpClient(async (client) => {
      const isfahanRes = (await client.callTool({
        name: "get_route",
        arguments: {
          city: "isfahan",
          from: "qods",
          to: "defa-e-moghaddas",
          depart_at: TUESDAY_MORNING,
        },
      })) as { isError?: boolean; structuredContent: Record<string, unknown> };
      expect(isfahanRes.isError).not.toBe(true);
      expect(isfahanRes.structuredContent.city).toBe("isfahan");
      expect(isfahanRes.structuredContent.status).toBe("complete");
      expect(isfahanRes.structuredContent.timing).toBe("timetable");
      expect(isfahanRes.structuredContent.departedAt).toMatch(/^\d{2}:\d{2}$/);
      expect(isfahanRes.structuredContent.estimatedArrival).toMatch(/^\d{2}:\d{2}$/);

      const tabrizRes = (await client.callTool({
        name: "get_route",
        arguments: {
          from: "tabriz:station:el-goli",
          to: "tabriz:station:noor",
          depart_at: TUESDAY_MORNING,
        },
      })) as { isError?: boolean; structuredContent: Record<string, unknown> };
      expect(tabrizRes.isError).not.toBe(true);
      expect(tabrizRes.structuredContent.city).toBe("tabriz");
      expect(tabrizRes.structuredContent.status).toBe("complete");
      expect(tabrizRes.structuredContent.departedAt).toMatch(/^\d{2}:\d{2}$/);
      expect(tabrizRes.structuredContent.estimatedArrival).toMatch(/^\d{2}:\d{2}$/);

      const crossCity = (await client.callTool({
        name: "get_route",
        arguments: {
          from: "isfahan:station:qods",
          to: "tabriz:station:noor",
        },
      })) as { isError?: boolean };
      expect(crossCity.isError).toBe(true);

      const resources = await client.listResources();
      expect(resources.resources.map((r) => r.uri)).toContain("metro://cities");
    });
  });

  it("finds regional stations by ID and nearby coordinates", async () => {
    const station = await executeWebMcpTool("get_station", {
      id: "mashhad:station:shariati",
    });
    expect(station.isError).not.toBe(true);
    const stData = station.structuredContent as { city: string; lines: number[]; connectedTo: string[] };
    expect(stData.city).toBe("mashhad");
    expect(stData.lines).toEqual([1, 2]);
    expect(stData.connectedTo.length).toBeGreaterThan(2);

    const nearby = await executeWebMcpTool("find_nearby", {
      lat: 36.231,
      lng: 59.643,
      city: "mashhad",
      limit: 3,
    });
    expect(nearby.isError).not.toBe(true);
    const results = (nearby.structuredContent as { results: { station: { id: string; city: string } }[] }).results;
    expect(results.length).toBe(3);
    expect(results[0].station.city).toBe("mashhad");
    expect(results[0].station.id).toBe("mashhad:station:airport");
  });
});

describe("multi-city REST API routes", () => {
  it("GET /api/cities lists all enabled cities", async () => {
    const res = await getCitiesRoute();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; cities: { slug: string }[] };
    expect(body.count).toBe(4);
    expect(body.cities.map((c) => c.slug)).toEqual([
      "tehran",
      "mashhad",
      "isfahan",
      "tabriz",
    ]);
  });

  it("GET /api/stations supports city filtering and rejects unknown city", async () => {
    const res = await getStationsApi(
      new NextRequest("http://localhost/api/stations?city=tabriz"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { city: string; count: number };
    expect(body.city).toBe("tabriz");
    expect(body.count).toBe(18);

    const bad = await getStationsApi(
      new NextRequest("http://localhost/api/stations?city=atlantis"),
    );
    expect(bad.status).toBe(400);
  });

  it("GET /api/station/[id] resolves Tehran and regional station IDs", async () => {
    const res = await getStationApi(
      new NextRequest("http://localhost/api/station/isfahan%3Astation%3Aqods"),
      { params: Promise.resolve({ id: "isfahan%3Astation%3Aqods" }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { city: string; id: string; neighbors: unknown[] };
    expect(body.city).toBe("isfahan");
    expect(body.id).toBe("isfahan:station:qods");
    expect(body.neighbors.length).toBe(1);
  });

  it("GET /api/nearby locates stations across cities without Tehran bias", async () => {
    const res = await getNearbyApi(
      new NextRequest("http://localhost/api/nearby?lat=38.074&lng=46.297&limit=2"),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { stations: { city: string; id: string }[] };
    expect(body.stations.length).toBe(2);
    expect(body.stations[0].city).toBe("tabriz");
    expect(body.stations[0].id).toBe("tabriz:station:meydan-saat");
  });

  it("GET /api/route supports Mashhad path-only, Isfahan timetable, and rejects cross-city", async () => {
    const mashhad = await getRouteApi(
      new NextRequest(
        "http://localhost/api/route?from=mashhad:station:airport&to=mashhad:station:tabarsi",
      ),
    );
    expect(mashhad.status).toBe(200);
    const mBody = (await mashhad.json()) as {
      city: string;
      timing: string;
      route: { status: string; estimatedMinutes: number | null };
    };
    expect(mBody.city).toBe("mashhad");
    expect(mBody.timing).toBe("unavailable");
    expect(mBody.route.status).toBe("path_only");
    expect(mBody.route.estimatedMinutes).toBeNull();

    const mashhadTimed = await getRouteApi(
      new NextRequest(
        `http://localhost/api/route?city=mashhad&from=airport&to=tabarsi&departAt=${encodeURIComponent(TUESDAY_MORNING)}`,
      ),
    );
    expect(mashhadTimed.status).toBe(400);

    const isfahan = await getRouteApi(
      new NextRequest(
        `http://localhost/api/route?city=isfahan&from=qods&to=defa-e-moghaddas&departAt=${encodeURIComponent(TUESDAY_MORNING)}`,
      ),
    );
    expect(isfahan.status).toBe(200);
    const iBody = (await isfahan.json()) as {
      city: string;
      timing: string;
      route: { status: string; departedAt: string; estimatedArrival: string };
    };
    expect(iBody.city).toBe("isfahan");
    expect(iBody.timing).toBe("timetable");
    expect(iBody.route.status).toBe("complete");
    expect(iBody.route.departedAt).toMatch(/^\d{2}:\d{2}$/);
    expect(iBody.route.estimatedArrival).toMatch(/^\d{2}:\d{2}$/);

    const cross = await getRouteApi(
      new NextRequest(
        "http://localhost/api/route?from=tajrish&to=mashhad:station:airport",
      ),
    );
    expect(cross.status).toBe(400);
  });
});
