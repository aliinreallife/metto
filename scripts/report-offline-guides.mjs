import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { collectPrerenderedAppHtml } from "./prerendered-html.mjs";

const GUIDE_RE = /^(tehran|isfahan|tabriz|mashhad)\/(stations|lines)\/([^/]+)\.html$/;
const { source, files } = collectPrerenderedAppHtml(".next");
let count = 0;
let bytes = 0;
let gzipBytes = 0;

for (const { relPath, absPath } of files) {
  const match = GUIDE_RE.exec(relPath.replace(/\\/g, "/"));
  if (!match || match[3] === "directory") continue;
  const data = readFileSync(absPath);
  count++;
  bytes += data.length;
  gzipBytes += gzipSync(data).length;
}

if (!count) throw new Error("No prerendered guide documents found");
console.log(
  `[prerendered guides] ${count} documents (${source}) · ${(bytes / 1048576).toFixed(2)} MiB HTML · ${(gzipBytes / 1048576).toFixed(2)} MiB estimated gzip transfer (cached on visit, excluded from precache)`,
);
