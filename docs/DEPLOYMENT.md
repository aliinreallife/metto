# Metto deployment and migration

Use a hosting plan appropriate for actual traffic; do not rotate accounts to bypass fair-use limits. Keep DNS and external providers independent of hosting.

## Configuration
- Repository: aliinreallife/metto, production branch main, root directory ./, Next.js preset.
- Node 22.x (package.json engines), pnpm as pinned in package.json; default install/build commands (the full build script generates data and the service worker).
- Keep a private encrypted backup of environment files, not in Git or CI artifacts. Use .env.production.local locally. The committed .env.example contains placeholders only.
- Set these environment variables in the hosting dashboard before building:

| Variable | Environment | Source |
| --- | --- | --- |
| OPENROUTESERVICE_API_KEY | Production, Preview | OpenRouteService |
| KV_REST_API_URL | Production, Preview | Existing Upstash Redis REST endpoint |
| KV_REST_API_TOKEN | Production, Preview | Matching Upstash full-access REST token |
| TIMESTAMP_IR_API_KEY | Production, Preview; Development if needed | timestamp.ir |
| CRON_SECRET | Production only | Generate 32 random bytes (node:crypto) |
| NEXT_PUBLIC_CARTO_BASEMAP_KEY | Production, Preview | CARTO (browser-visible) |
| NEXT_PUBLIC_DATA_CONTRIBUTIONS_URL | Production, Preview | Public contribution form URL |

Use either KV_REST_API_URL / KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN, not both; UPSTASH_* takes precedence. Preserve the Redis database and quota state; never reset shared state during a migration. METTO_MASHHAD_ENABLED is optional (leave unset to use default). Vercel sensitive variables cannot be read back; retain provider credentials in the encrypted backup. Never paste credentials into tickets, chat, command arguments or logs.

## Cutover checklist
1. Confirm hosting capacity and account eligibility. Export and review the complete DNS zone, including subdomains, CAA and TXT verification records; retain rollback values. Do not move registrar or nameservers unnecessarily.
2. Import the repository, apply environment variables and Node settings, and build a staging deployment. Do not attach the production domain before testing. Keep the existing production deployment intact.
3. Verify the release commit, routing in all four cities, walking directions (including cache misses), holiday data, Redis access and cron authentication. The cron endpoint /api/cron/sync-holidays must reject unauthenticated requests. An authorized sync writes data and consumes upstream quota; do not run it repeatedly. Ensure exactly one production scheduler after cutover.
4. Keep metto.ir as canonical production host and www.metto.ir as a 308 redirect to the apex. Use DNS-only records at the independent DNS provider and the destination's current recommended A/CNAME targets; do not reuse stale IPs. Follow ownership verification instructions. Keep data.metto.ir on its own existing contribution service, not the main app. Preserve unrelated records.
5. Verify HTTPS, redirect status and path/query preservation, robots.txt, sitemap, manifest.webmanifest, sw.js and /.well-known/assetlinks.json. Android package ir.metto.app and its signing fingerprints must not change. Test installed PWA offline and Android TWA on a physical device, including Iranian networks.
6. Enable Web Analytics and Speed Insights where supported; verify actual data collection after deployment. Review runtime errors, traffic and resource usage. Keep an eligible rollback deployment and DNS configuration until all checks pass. Record the final domain and deployment configuration and retire obsolete schedulers only after approval.

## DNS notes (December 2026)
Cloudflare is authoritative for metto.ir. Use DNS only for apex and www to avoid introducing proxy latency. The authoritative DNS provider is independent of the web host; DNS availability in Iran still requires real-network verification. Keep verification records and other services unchanged unless separately validated.
