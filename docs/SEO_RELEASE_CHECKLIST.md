# SEO release checklist

Run after any release that touches routes, redirects, metadata, sitemap,
or the landing page. Background: `/` is the landing, `/route` the planner;
old URLs redirect permanently (`/welcome` → `/`, `/?from&to` → `/route`).
`seo-routes.test.ts` locks this structure in CI — this checklist covers
live deployment verification and the follow-up checks in Search Console.

## 1. Crawlability (5 min, once per relevant release)

Run the read-only parity check first against the exact release candidate, then
against the public domain after release:

```sh
node scripts/check-seo-deployment.mjs http://localhost:3000
node scripts/check-seo-deployment.mjs https://metto.ir
```

Use a local production build or a reachable candidate origin. On a failure,
verify the commit actually serving the domain before editing metadata or asking
Google to recrawl. A healthy sitemap lists canonical routes and indexable
guides, not duplicate Tehran tabs. Do not change deployment protection to run
the checker.


- `curl -s https://metto.ir/sitemap.xml` lists `/`, `/route`,
  `/stations`, `/map`, `/nearby` and no `/welcome`.
- `curl -sI https://metto.ir/welcome` → 308 to `/`;
  `curl -sI "https://metto.ir/?from=tajrish&to=tehran-sadeghiyeh"` → 308
  to `/route` with the query intact; plain `/` and `/?lang=en` → 200.
- View-source `/`: single `<link rel="canonical" href="https://metto.ir">`;
  `/route`: canonical `https://metto.ir/route`.
- Search Console → Sitemaps → resubmit `https://metto.ir/sitemap.xml`
  (only needed when URLs change, not for copy tweaks).

## 2. Rankings watch (2–4 weeks after a URL-scheme release)

- Same domain: no change-of-address needed.
- Expect `/` to trade planner-term rankings for landing-term ones
  (نقشه مترو، مسیریاب مترو) while `/route` earns its own — fluctuation
  is normal, a sustained drop is not.
- If Tehran map keywords underperform after 4 weeks, consider making
  «نقشه مترو تهران» explicit in the landing H1 area (currently brand-y
  by design; the eyebrow badge + station ticker may already suffice).

## 3. Performance (Lighthouse, mobile + desktop, on `/` and `/route`)

- Against the Vercel preview URL of the release (production data):
  `npx -y lighthouse <url> --preset=desktop --only-categories=performance,seo,accessibility,best-practices`
  (add `--preset=` default mobile run too).
- Budgets: LCP < 2.5s, CLS < 0.1, no serious/critical a11y
  violations (the repo also gates this in `tests/landing.spec.ts` and
  `tests/a11y.spec.ts`).
- Watch the landing hero (live clock, animations, `socialprev.png`)
  — it is the LCP element on `/`.

## 4. Success metric

- `%` of `/` visitors tapping «شروع مسیریابی» (Vercel Analytics funnel).
  Judge the landing on this number, not anecdotes: regulars skip it
  (returning-visitor fast-path + installed start URLs), so the audience
  is first-timers, search traffic, and bare-domain shares.

## 5. Search visibility and app compatibility

- On the production preview, inspect /route, /map and each public city's route and map with JavaScript disabled. Confirm useful fallback navigation, one H1 and canonical metadata.
- Check the public city landing links from the home page; every eligible station guide in the sitemap should be reachable from its city's station list.
- Check the root and Tehran alias tab titles/canonicals and preserve all existing route, time, place and language query parameters.
- Compare mobile and desktop hydration against main (including loading state); run offline and marketplace readiness tests before merging.
- Do not request indexing for previews or unsupported timetable pages. Inspect affected public URLs after production deploy, and compare clicks, impressions, CTR and position over equivalent settled periods.

## 6. Metro line guides

- Check each sitemap line guide is linked from its public city landing.
- Verify each guide has a unique canonical, visible station list, and working station/map/route links without JavaScript.
- Keep route branches separate and never claim a direct train or live service from infrastructure topology alone. Mashhad links to map stations, not unsupported station timetable pages.
- Invalid or inactive line IDs must return 404.

- Check the line hub at 320px, 390px and desktop widths in FA/EN: a line-colored header, one station timeline, no duplicate navigation toolbar or timetable panel, readable interchange badges, and working station links. Timetables remain on station detail pages.

- Verify station header line badges are crawlable links to published line guides, retain English navigation, and leave station filters unchanged.

- Network explorer: verify each city station directory links all published lines, station search hides the line cards and still finds individual stations, station list links exist without JS, and offline line-card taps use the existing line filter instead of attempting an uncached document.
