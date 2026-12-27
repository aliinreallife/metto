// @ts-check
// Serwist Configurator mode (Next 16, bundler-agnostic).
// `next build && serwist build serwist.config.mjs`: Serwist runs AFTER prerendering so it can
// deterministically precache prerendered HTML + hashed _next/static assets.
// Docs: https://serwist.pages.dev/docs/next/config
import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { serwist } from "@serwist/next/config";
import { adapterPrecacheEntries, collectPrerenderedAppHtml } from "./scripts/prerendered-html.mjs";

// Revision for the dynamic /manifest.webmanifest route (not a static file,
// so Serwist cannot hash it automatically). Tied to the manifest source.
let manifestRevision = "v1";
try {
  manifestRevision = createHash("sha1")
    .update(readFileSync(new URL("./app/manifest.ts", import.meta.url)))
    .digest("hex")
    .slice(0, 12);
} catch {
  // Source unreadable — fall back to a static revision.
}

// On Vercel builds with Next 16.3.5+ Build Adapter, prerendered HTML lives in
// `.next/server/route-cache/APP_PAGE/<hash>/$/...` rather than `.next/server/app`.
// Mirror those App Router shells into additionalPrecacheEntries so Vercel
// precaches the exact same offline shell set as local/CI builds (fail-closed if
// neither layout contains prerendered HTML).
const { source: htmlSource, files: documents } = collectPrerenderedAppHtml(".next");
const adapterHtmlEntries = adapterPrecacheEntries(".next");
if (htmlSource === "none") {
  throw new Error("serwist.config.mjs: no prerendered App Router HTML found in .next/server/app or .next/server/route-cache");
}

// First visits can load fonts before the SW controls the page. Include the
// emitted hashed WOFF2 assets explicitly so the next launch can use them.
const fontPaths = new Set(globSync("static/**/*.woff2", { cwd: ".next" })
  .map(file => `/_next/${file.split("\\").join("/")}`));
// Some build adapters move static media before Serwist runs. The route
// document still names the hashed preloads for both Arabic and Latin.
if (!fontPaths.size) {
  const route = documents.find(file => file.relPath === "route.html");
  if (route) {
    const html = readFileSync(route.absPath, "utf8");
    for (const url of html.match(/\/_next\/static\/media\/[a-zA-Z0-9._-]+\.woff2/g) ?? []) {
      fontPaths.add(url);
    }
  }
}
const fonts = [...fontPaths].sort().map(url => ({ url, revision: null }));
if (!fonts.length) console.warn("Using offline font discovery from the emitted stylesheets");

export default serwist({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  // schedule-data.json is ~5.4MB; the Workbox default 2MB cap would skip it.
  maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
  // Search-console verification HTML is never part of the offline core; its
  // transformed precache URL would 404 and fail the whole install.
  // holidays.version.json is intentionally NOT precached: the client polls
  // it at startup to discover dataset updates, so it must revalidate over
  // the network (runtime NetworkFirst) instead of serving a frozen copy.
  // metro-data-manifest.json is the same kind of update pointer for the
  // hot-updatable timetable — same treatment, same reason.
  // public/data/* (content-addressed schedule/station chunks) is update-only:
  // the bare precached /schedule-data.json monolith stays the offline
  // bootstrap, so precaching every chunk too would duplicate ~5MB. Chunks
  // are cached on demand by the runtime CacheFirst route instead.
  globIgnores: [
    ".next/static/**/*.woff2",
    // Station and line guide HTML (~194 pages across cities) is cached on demand
    // when visited (versioned runtime cache `metto-guides-*`) instead of bulk
    // precaching every guide on every install and deploy. Unvisited guides fall
    // back to the precached `/offline-guide` shell. Preserve interactive city
    // tabs (stored at `.next/server/app/<city>/stations.html`).
    ".next/server/app/*/stations/*.html",
    ".next/server/app/*/lines/*.html",
    // Tehran tab aliases duplicate the canonical root tabs (/route, /map,
    // /stations, /nearby). Offline fallback maps them to their canonical root
    // precache entry so every install/deploy avoids 4 redundant HTML requests.
    // Keep `/tehran` (.next/server/app/tehran.html), which is distinct from `/`.
    ".next/server/app/tehran/route.html",
    ".next/server/app/tehran/map.html",
    ".next/server/app/tehran/stations.html",
    ".next/server/app/tehran/nearby.html",
    // Secondary pages not required for offline transit routing/navigation.
    ".next/server/app/privacy.html",
    ".next/server/app/rate.html",
    // Non-app public files (social previews, crawler specs, placeholders).
    "public/timetable.worker.js", // versioned explicitly below, even if public JS globs change
    "public/socialprev.png",
    "public/placeholder*",
    "public/openapi.json",
    "public/llms.txt",
    "public/google*.html",
    "public/holidays.version.json",
    "public/metro-data-manifest.json",
    "public/data/*",
  ],
  additionalPrecacheEntries: [
    ...fonts,
    { url: "/manifest.webmanifest", revision: manifestRevision },
    {
      url: "/timetable.worker.js",
      revision: createHash("sha256").update(readFileSync("public/timetable.worker.js")).digest("hex"),
    },
    ...adapterHtmlEntries,
  ],
});
