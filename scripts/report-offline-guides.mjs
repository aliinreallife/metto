import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
const root = ".next/server/app";
let count = 0, bytes = 0, gzipBytes = 0;
for (const city of ["tehran", "isfahan", "tabriz", "mashhad"]) {
  for (const section of ["stations", "lines"]) {
    let files;
    const dir = path.join(root, city, section);
    try { files = readdirSync(dir); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
    for (const file of files) {
      if (!file.endsWith(".html") || file === "directory.html") continue;
      const data = readFileSync(path.join(dir, file));
      count++; bytes += data.length; gzipBytes += gzipSync(data).length;
    }
  }
}
if (!count) throw new Error("No prerendered guide documents found");
console.log(`[prerendered guides] ${count} documents · ${(bytes / 1048576).toFixed(2)} MiB HTML · ${(gzipBytes / 1048576).toFixed(2)} MiB estimated gzip transfer (cached on visit, excluded from precache)`);
