# Metto usage analytics (opt-in)

Production web origin: **https://metto.ir**. No analytics change is active
until this branch is separately reviewed and released. The public measurement
ID is a build-time setting; do not commit the production ID or copy an ID
between environments. Only the approved public synthetic stream ID is pinned
in the dedicated network test.

## Stream setup and safety gate

1. Create a dedicated GA4 production property/stream for Metto; the synthetic
   test stream must remain separate. Turn **Enhanced measurement OFF** in both
   streams (not merely page-view history changes). Disable Google Signals,
   user-provided data, ads personalization, unnecessary linked destinations,
   granular location/device data; use short data retention. The code disables
   advertising signals/consent as well. Google Analytics still generates
   standard technical/session events, a random browser identifier and can
   derive approximate geographic data from IP; Metto never supplies GPS.
2. Configure URL redaction as defense in depth (from/to and any other
   sensitive query keys). It does not replace inspecting the actual network.
3. Only in an isolated Preview/test build, set
   `NEXT_PUBLIC_GA4_TEST_MEASUREMENT_ID` to the separate test stream ID and
   `NEXT_PUBLIC_GA4_PRIVACY_READY=true`. Scope the variables to this branch.
   Do not set the production measurement ID in Preview or test. Run only
   synthetic traffic. Production uses `NEXT_PUBLIC_GA4_MEASUREMENT_ID` on
   `metto.ir` only; until that stream is reviewed, leave it blank and the
   privacy flag false. A change needs a rebuild.
4. Review actual network traffic (not just the dataLayer) before release:
   no Google tag/measurement requests or GA cookies before consent, exactly
   one script and one page view per pathname navigation, query-only changes
   produce no page view, no raw URL/query/path detail, document title, referrer,
   precise location, station pair, search string or user identity. Verify
   all three allowed events and withdrawal (disable flag, GA cookies removed,
   no new requests). Inspect Realtime/DebugView in test property only.
   If any raw metadata leaks or automatic history views appear, keep the
   privacy flag false and fix it; don't rely on Google redaction.

## What is tracked

- Fixed page buckets, e.g. `https://metto.ir/route`, `/stations` and `/map`.
  City, station, line, place, time, query and fragment details are never sent
  by Metto. Titles are fixed English labels. Referrers use only a prior safe
  page category, with the canonical home origin as a neutral first value
  (intentional loss of external acquisition attribution).
- `route_planned` is a new complete timed journey using the existing
  deduplicated planning-success hooks. Clock ticks and language changes do
  not count. Untimed city routes, review-only cities and incomplete plans
  do not count. The event does not replay a pre-consent planned route.
- `boarded` is a real rider's confirmation (web and native hand-off), not
  the initial click. Confirmation removes elapsed stops, and an empty remaining
  itinerary, cancellation, or hidden demo produces no event.
- `alert_shown` is a real foreground in-app alert shown by the web timer.
  It is not proof of native alarm, OS notification or background delivery.
  No service-worker analytics and no extra tracking of push payloads.
- These three events have no custom parameters. GA common technical fields
  remain standard. Existing Vercel Analytics and Speed Insights are also
  consent-gated and their page URLs bucketed; non-production hosts do not
  load Web Analytics; the consent-gated Speed Insights SDK drops all Preview
  measurement events. Referrer policy is origin-only; known unsafe
  document referrers are filtered from those SDKs.
- Consent is stored locally. A fresh browser is off by default; denial and
  withdrawal work offline and don't affect routing. Returning online can
  measure the current page when consent is still granted, but historical
  offline actions are not queued. Already delivered events cannot be
  withdrawn retroactively. GA script loading is asynchronous and blocked
  without an approved ID; actions while it is unavailable are not replayed.
- If storage is blocked the implementation fails closed. Withdrawal sets
  Google's documented `ga-disable-<ID>` flag and removes GA cookies without
  clearing routing, cache or notification state.

## Verification

```sh
node --test scripts/test-analytics-consent.mjs scripts/test-boarding-integration.mjs
# Existing lockfile/toolchain (when already available):
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright test tests/analytics-consent.spec.ts
# Required, separately run on the explicitly configured synthetic-only build:
BASE_URL="https://metto-<deployment-hash>-ali-outsider.vercel.app" pnpm exec playwright test --config playwright.ga4.config.ts
pnpm test:e2e:offline
```

The dependency-free tests exercise the actual runtime with a simulated tag
and storage. The browser spec checks actual collection from the real Google
tag only on a configured isolated test build and blocks unsafe requests.
Ordinary previews run the consent/offline spec without requiring any Google
configuration. The separate `playwright.ga4.config.ts` is a mandatory
release gate, not part of those generic builds: it fails if the target is
unsafe, the tag is missing, or the ID is not the approved synthetic stream.
It never learns the expected ID from traffic and aborts incorrect requests
before transmission. A successful generic suite is not proof of actual
network verification. Do not deploy to production until both gates, PWA
regression tests, and review are complete.

References: [GA manual pageviews](https://developers.google.com/analytics/devguides/collection/ga4/views),
[GA privacy control](https://developers.google.com/tag-platform/security/guides/privacy),
[Vercel data redaction](https://vercel.com/docs/analytics/redacting-sensitive-data).
