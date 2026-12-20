#!/usr/bin/env node
// Opt-in, read-only check of a trusted deployment, independent of Search Console.
// node scripts/check-seo-deployment.mjs http://localhost:3000
// node scripts/check-seo-deployment.mjs https://metto.ir
// Only request this fixed sample. Never follow redirects or URLs supplied by the site.
import { pathToFileURL } from "node:url";

const canonicalOrigin = "https://metto.ir";
const tabs = ["/route", "/map", "/stations", "/nearby"];
const sample = [
  "/", ...tabs, "/tehran", "/isfahan", "/tabriz",
  "/tehran/stations/mohammadshahr", "/tehran/lines/1",
];
const aliases = tabs.map(tab => [`/tehran${tab}`, tab]);

function trustedOrigin(base) {
  const url = new URL(base);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.href !== `${url.origin}/`) {
    throw new Error("Provide a trusted HTTPS origin or HTTP localhost without credentials, path, query or fragment.");
  }
  return url.origin;
}

function checkRobots(text, errors) {
  // Check the policy rendered by app/robots.ts, not arbitrary robots syntax.
  let relevant = false, inRules = false, wildcard = false, allowed = false, sitemap = false;
  for (const line of text.split(/\r?\n/)) {
    const [, field, value] = line.split("#")[0].trim().match(/^([\w-]+):\s*(.*)$/) ?? [];
    switch (field?.toLowerCase()) {
      case "user-agent":
        if (inRules) relevant = wildcard = inRules = false;
        wildcard ||= value === "*";
        relevant ||= wildcard || /^googlebot$/i.test(value);
        break;
      case "allow":
        inRules = true;
        allowed ||= wildcard && value === "/";
        break;
      case "disallow":
        inRules = true;
        if (relevant && value && sample.some(path => path.startsWith(value.replace(/\*$/, "")))) {
          errors.push("/robots.txt: a public sample path is disallowed");
        }
        break;
      case "sitemap":
        sitemap ||= value === `${canonicalOrigin}/sitemap.xml`;
    }
  }
  if (!allowed) errors.push("/robots.txt: missing wildcard Allow: /");
  if (!sitemap) errors.push(`/robots.txt: missing Sitemap: ${canonicalOrigin}/sitemap.xml`);
}

function checkSitemap(xml, errors) {
  const paths = new Set();
  const body = xml.replace(/<!--[\s\S]*?-->/g, "");
  const entries = [...body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)];
  if (!/<urlset\b[^>]*>[\s\S]*<\/urlset>/.test(body) ||
      entries.length !== (body.match(/<url>/g) ?? []).length) {
    errors.push("/sitemap.xml: expected a Next.js URL set with one loc per URL");
  }
  for (const [, value] of entries) {
    const url = URL.parse(value);
    if (!url || url.origin !== canonicalOrigin || url.username || url.password || url.search || url.hash) {
      errors.push(`/sitemap.xml: expected only clean ${canonicalOrigin} URLs`);
      continue;
    }
    if (paths.has(url.pathname)) errors.push(`/sitemap.xml: duplicate ${url.pathname}`);
    paths.add(url.pathname);
  }
  // The current release has 183 stations and 11 lines. Keep a floor, not an
  // exact total: additions and the optional Mashhad release must remain valid.
  if (paths.size < 200) errors.push(`/sitemap.xml: only ${paths.size} unique canonical URLs, expected at least 200`);
  for (const path of sample) {
    if (!paths.has(path)) errors.push(`/sitemap.xml: missing ${path}`);
  }
  for (const [alias, tab] of aliases) {
    if (paths.has(alias)) errors.push(`/sitemap.xml: remove alias ${alias}, keep ${tab}`);
  }
  return paths.size;
}

function checkPage(path, canonical, html, response, production, errors) {
  // Only inspect server-rendered tags, not escaped copies in Next's flight data.
  const markup = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  const links = [];
  const robots = [];
  for (const [tag] of markup.matchAll(/<(?:link|meta)\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...tag.matchAll(/\s([\w-]+)\s*=\s*(["'])(.*?)\2/g)]
      .map(([, name, , value]) => [name.toLowerCase(), value]));
    if (/^<link\b/i.test(tag) && /\bcanonical\b/i.test(attrs.rel)) links.push(attrs.href);
    if (/^<meta\b/i.test(tag) && /^(robots|googlebot)$/i.test(attrs.name)) robots.push(attrs.content);
  }
  const target = new URL(canonical, canonicalOrigin).href;
  if (links.length !== 1 || URL.parse(links[0])?.href !== target) {
    errors.push(`${path}: expected exactly one canonical pointing to ${target}`);
  }
  // Vercel deliberately sends X-Robots-Tag: noindex on previews.
  if (production) robots.push(response.headers.get("x-robots-tag"));
  if (robots.some(value => /\b(noindex|none)\b/i.test(value))) errors.push(`${path}: noindex`);
}

export async function checkSeoDeployment(base, request = fetch) {
  const origin = trustedOrigin(base);
  const errors = [];
  let sitemapCount = 0;
  async function get(path, check) {
    try {
      const response = await request(`${origin}${path}`, {
        redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(15000),
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        errors.push(`${path}: HTTP ${response.status}, expected 200`);
        return;
      }
      check(await response.text(), response);
    } catch (error) {
      errors.push(`${path}: ${error.message}`);
    }
  }
  await Promise.all([
    get("/robots.txt", text => checkRobots(text, errors)),
    get("/sitemap.xml", xml => { sitemapCount = checkSitemap(xml, errors); }),
  ]);
  const pages = [...sample.map(path => [path, path]), ...aliases];
  for (let i = 0; i < pages.length; i += 3) {
    await Promise.all(pages.slice(i, i + 3).map(([path, canonical]) =>
      get(path, (html, response) => checkPage(path, canonical, html, response, origin === canonicalOrigin, errors))));
  }
  return { sitemapCount, pageCount: pages.length, errors: [...new Set(errors)].sort() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    console.error("Usage: node scripts/check-seo-deployment.mjs <trusted-origin>");
    process.exitCode = 2;
  } else {
    try {
      const { sitemapCount, pageCount, errors } = await checkSeoDeployment(process.argv[2]);
      console.log(`SEO ${errors.length ? "FAIL" : "PASS"}: ${sitemapCount} sitemap URLs; ${pageCount} page probes`);
      for (const error of errors) console.error(`- ${error}`);
      if (errors.length) process.exitCode = 1;
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    }
  }
}
