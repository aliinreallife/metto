import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import serverManifest from "../../../../server.json";
import { ALL_TOOL_NAMES, TOOL_DESCRIPTIONS } from "@/lib/mcp/tool-defs";
import { GET } from "./route";

describe("MCP Registry manifest & Server Card (/.well-known/mcp/server-card.json)", () => {
  it("server.json has valid MCP Registry metadata and hosted Streamable HTTP remote", () => {
    expect(serverManifest.name).toBe("ir.metto/mcp");
    expect(serverManifest.description.length).toBeLessThanOrEqual(100);
    expect(serverManifest.description.toLowerCase()).toContain("official");
    expect(serverManifest.remotes).toEqual([
      { type: "streamable-http", url: "https://metto.ir/mcp" },
    ]);
    expect(serverManifest.repository.url).toBe("https://github.com/aliinreallife/metto");
  });

  it("GET /api/mcp/server-card returns a valid SEP-1649/SEP-2127 card matching canonical tools", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");

    const text = await res.text();
    expect(Buffer.byteLength(text, "utf8")).toBeLessThan(1_000_000);
    const card = JSON.parse(text) as {
      name: string;
      authentication: { required: boolean; schemes: string[] };
      transport: { type: string; endpoint: string };
      tools: Array<{
        name: string;
        title: string;
        description: string;
        annotations: { readOnlyHint: boolean };
      }>;
    };

    expect(card.name).toBe("ir.metto/mcp");
    expect((card as unknown as { protocolVersion: string }).protocolVersion).toBe("2025-11-25");
    expect(card.authentication.required).toBe(false);
    expect(card.transport).toEqual({
      type: "streamable-http",
      endpoint: "https://metto.ir/mcp",
    });
    expect(card.tools.map((t) => t.name)).toEqual([...ALL_TOOL_NAMES]);
    for (const tool of card.tools) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,64}$/);
      expect(tool.title.length).toBeGreaterThan(0);
      expect(tool.description).toBe(TOOL_DESCRIPTIONS[tool.name]);
      expect(tool.annotations.readOnlyHint).toBe(true);
    }
  });

  it("README.md and public/llms.txt include standard MCP ownership markers", () => {
    const readme = readFileSync(path.join(process.cwd(), "README.md"), "utf8");
    const llms = readFileSync(path.join(process.cwd(), "public", "llms.txt"), "utf8");
    expect(readme).toContain("<!-- mcp-name: ir.metto/mcp -->");
    expect(llms).toContain("https://github.com/aliinreallife/metto");
    expect(llms).toContain("https://metto.ir/.well-known/mcp/server-card.json");
  });
});
