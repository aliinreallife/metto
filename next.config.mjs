import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Pin Turbopack + output tracing to this project. Without this, Next
  // infers the workspace root from the outermost lockfile (currently
  // /home/ali/pnpm-lock.yaml) instead of /home/ali/tehran-metro-app.
  outputFileTracingRoot: __dirname,
  turbopack: {
    root: __dirname,
  },
  // schedule-data.json is read from disk at runtime (node:fs) by the
  // route/MCP handlers. Static tracing cannot see the dynamic path, so
  // include it explicitly in those server function bundles — otherwise
  // Vercel serves the functions without the file and routing silently
  // falls back to geometric estimates.
  outputFileTracingIncludes: {
    "/api/route": ["./public/schedule-data.json"],
    "/api/mcp": ["./public/schedule-data.json"],
  },
  // Canonical MCP endpoint is /mcp; /api/mcp stays as a backwards-compatible
  // alias. Standard MCP Server Card (SEP-1649 / SEP-2127) lives at
  // /.well-known/mcp/server-card.json. Internal rewrites (not redirects) keep
  // transport and discovery behavior clean with one handler implementation each.
  async rewrites() {
    return [
      { source: "/mcp", destination: "/api/mcp" },
      {
        source: "/.well-known/mcp/server-card.json",
        destination: "/api/mcp/server-card",
      },
      {
        source: "/.well-known/mcp.json",
        destination: "/api/mcp/server-card",
      },
    ];
  },
  // Landing/app URL scheme (landing at /, planner at /route):
  // - /welcome → / (old landing URL; query such as ?lang=en is preserved).
  // - /?from=…&to=… → /route (old share/launch links keep working).
  //   The `has` guards keep plain / (and /?lang=en) rendering the landing.
  //   Unmatched query params pass through to the destination.
  async redirects() {
    return [
      // Both hosts are assigned to the production Vercel project. Route
      // www -> apex permanently rather than giving Google two domains that
      // serve identical pages and rely on canonical hints alone.
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.metto.ir" }],
        destination: "https://metto.ir/:path*",
        permanent: true,
      },
      { source: "/welcome", destination: "/", permanent: true },
      {
        source: "/",
        has: [{ type: "query", key: "from" }],
        destination: "/route",
        permanent: true,
      },
      {
        source: "/",
        has: [{ type: "query", key: "to" }],
        destination: "/route",
        permanent: true,
      },
    ];
  },
}

export default nextConfig
