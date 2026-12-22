import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/sdk/types.js";
import serverManifest from "../../../../server.json";
import {
  ALL_TOOL_NAMES,
  METRO_TOOL_ANNOTATIONS,
  TOOL_DESCRIPTIONS,
  TOOL_FIND_NEARBY,
  TOOL_GET_ROUTE,
  TOOL_GET_STATION,
  TOOL_INPUT_SCHEMAS,
  TOOL_LIST_STATIONS,
} from "@/lib/mcp/tool-defs";

// Standard MCP Server Card (SEP-1649 / SEP-2127), served at
// `/.well-known/mcp/server-card.json` via rewrite in next.config.mjs.
// Built dynamically from `server.json` and `lib/mcp/tool-defs.ts` so tool
// metadata, schemas, and read-only annotations never drift from `/mcp`.

const TOOL_TITLES: Record<(typeof ALL_TOOL_NAMES)[number], string> = {
  [TOOL_GET_ROUTE]: "Plan metro route",
  [TOOL_LIST_STATIONS]: "List metro stations",
  [TOOL_GET_STATION]: "Get station details",
  [TOOL_FIND_NEARBY]: "Find nearby stations",
};

export function buildMcpServerCard() {
  const endpoint = serverManifest.remotes[0].url;
  const iconUrl = serverManifest.icons[0].src;
  return {
    name: serverManifest.name,
    title: serverManifest.title,
    description: serverManifest.description,
    version: serverManifest.version,
    websiteUrl: serverManifest.websiteUrl,
    repository: serverManifest.repository,
    icons: serverManifest.icons,
    remotes: serverManifest.remotes,
    protocolVersion: LATEST_PROTOCOL_VERSION,
    supportedProtocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    serverInfo: {
      name: "metto-metro",
      title: serverManifest.title,
      version: serverManifest.version,
      description: serverManifest.description,
      websiteUrl: serverManifest.websiteUrl,
      icons: serverManifest.icons,
    },
    transport: {
      type: "streamable-http",
      endpoint,
    },
    capabilities: {
      tools: { listChanged: false },
      resources: { listChanged: false },
      prompts: { listChanged: false },
    },
    authentication: {
      required: false,
      schemes: [] as string[],
    },
    documentationUrl: serverManifest.repository.url,
    iconUrl,
    tools: ALL_TOOL_NAMES.map((name) => ({
      name,
      title: TOOL_TITLES[name],
      description: TOOL_DESCRIPTIONS[name],
      inputSchema: TOOL_INPUT_SCHEMAS[name],
      annotations: {
        title: TOOL_TITLES[name],
        ...METRO_TOOL_ANNOTATIONS,
      },
    })),
  };
}

export async function GET() {
  return Response.json(buildMcpServerCard(), {
    headers: {
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
