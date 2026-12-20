import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

function walkHtmlFiles(dir, prefix = "", out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return out;
    throw error;
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walkHtmlFiles(abs, rel, out);
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      out.push({ relPath: rel, absPath: abs });
    }
  }
  return out;
}

/**
 * Collect prerendered App Router HTML files across both Next.js build layouts:
 * - Standard (`next build` locally / CI): `.next/server/app/<pathname>.html`
 * - Adapter (`config.adapterPath` on Vercel in Next 16.3.5+):
 *   `.next/server/route-cache/APP_PAGE/<owner-sha256>/$/<pathname>.html`
 */
export function collectPrerenderedAppHtml(distDir = ".next") {
  const appDir = path.join(distDir, "server", "app");
  const appFiles = walkHtmlFiles(appDir);
  if (appFiles.length > 0) {
    return { source: "app", files: appFiles };
  }
  const routeCacheDir = path.join(distDir, "server", "route-cache", "APP_PAGE");
  const files = [];
  let owners;
  try {
    owners = readdirSync(routeCacheDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === "ENOENT") return { source: "none", files: [] };
    throw error;
  }
  for (const owner of owners) {
    if (!owner.isDirectory()) continue;
    walkHtmlFiles(path.join(routeCacheDir, owner.name, "$"), "", files);
  }
  return { source: files.length > 0 ? "route-cache" : "none", files };
}

export function htmlRelPathToUrl(relPath) {
  const posix = relPath.replace(/\\/g, "/");
  if (posix === "index.html") return "/";
  if (posix.endsWith("/index.html")) return "/" + posix.slice(0, -"/index.html".length);
  return "/" + posix.slice(0, -".html".length);
}

/**
 * Mirrors `serwist.config.js` `globIgnores` and `@serwist/next`'s built-in
 * error-page exclusions for App Router prerendered HTML.
 */
export function shouldPrecacheAppHtml(relPath) {
  const posix = relPath.replace(/\\/g, "/");
  if (posix === "_not-found.html" || posix.endsWith("/_not-found.html")) return false;
  if (posix.startsWith("_global-error")) return false;
  if (posix === "privacy.html" || posix === "rate.html") return false;
  // Station and line guides are cached on visit (`metto-guides-*`), never bulk precached.
  if (/^[^/]+\/(stations|lines)\/[^/]+\.html$/.test(posix)) return false;
  // Tehran tab aliases reuse canonical root tab precache entries offline.
  if (/^tehran\/(route|map|stations|nearby)\.html$/.test(posix)) return false;
  return true;
}

/**
 * When Next.js writes prerendered HTML into `route-cache/APP_PAGE` (Vercel
 * adapter builds), `@serwist/next`'s `.next/server/{app,pages}` HTML glob
 * sees zero HTML files. Return equivalent precache entries so Vercel and local
 * builds precache the exact same App Router shells.
 */
export function adapterPrecacheEntries(distDir = ".next") {
  const { source, files } = collectPrerenderedAppHtml(distDir);
  if (source !== "route-cache") return [];
  const byUrl = new Map();
  for (const { relPath, absPath } of files) {
    if (!shouldPrecacheAppHtml(relPath)) continue;
    const url = htmlRelPathToUrl(relPath);
    const revision = createHash("md5").update(readFileSync(absPath)).digest("hex");
    byUrl.set(url, { url, revision });
  }
  return [...byUrl.values()].sort((a, b) => a.url.localeCompare(b.url));
}
