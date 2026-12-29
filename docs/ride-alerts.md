# Ride alerts

## Delivery

The website chimes locally while the planner is active. Permission alone cannot wake a suspended tab. Install the updated Android app for automatic lock-screen alarms for an offline ride with the screen off. Allow notifications and Alarms & reminders. Android can delay closely spaced alarms in deep sleep. All times are estimates relative to boarding.

Ride alerts start only after the rider confirms. Metto chooses native alarms on the known compatible Android app, otherwise online background delivery when supported, otherwise local alerts. The confirmation describes the selected method before activation. Data handling is documented in the existing /privacy page. Online background alerts require a browser with Push API support, a running service worker and an internet connection to receive the push. On iOS, launch the installed Home Screen web app. Background notifications request ordinary sound and vibration where supported; browser/OS notification settings, silent mode and Do Not Disturb remain authoritative. Native Android transfer and destination channels include distinct packaged tones and a vibration pattern by default; existing channel settings remain under the rider’s control. A locked-screen visual notification alone does not prove that a tone or vibration was produced. A failed subscription, denied permission or unavailable server leaves the page timer intact.

## Operation

1. Use the existing Redis connection for short-lived records. The supported environment pairs are UPSTASH_REDIS_REST_URL with UPSTASH_REDIS_REST_TOKEN or KV_REST_API_URL with KV_REST_API_TOKEN. Restrict access to this deployment.
2. For production, generate a dedicated VAPID pair with the installed web-push package in a private terminal. Set METTO_VAPID_PUBLIC_KEY and METTO_VAPID_PRIVATE_KEY as server environment variables. Keep the private key secret and stable across releases. Never reuse another application's keys. Keep production keys out of previews.
3. The protected feat/ride-web-push and feat/ride-card-polish previews use separate seven-day key pairs scoped to their project and branch. Other previews cannot use production signing keys. Production without a configured key pair, or deployments without Redis, falls back to local alerts.
4. Deploy the queue trigger in vercel.json alongside the application. Check the ride-alerts topic, delayed delivery, retry count and quotas. A daily cron is unsuitable for individual ride reminders. No production push is required to verify the client locally.

## Data and expiry

The planner sends only a freshly generated UUID, a push subscription and numbered relative timing windows. Requests suppress the referrer. The queue carries just the UUID and index. Redis expires the trip record by the last arrival, within six hours. Rate counters use short-lived digests. The push payload contains no itinerary or URL. Provider TTL is capped at the remaining alert window. An IndexedDB transaction allows only one of the service worker and the original page timer to consume each pending notice. Cancel deletes local notices even without connectivity. Online cancellation also clears the server record. Unreceived instructions are cleared on the next registration or by clearing site data.

## Verification

Use /route?rideTest=1 on the preview. Test a transfer, then a destination. Start the alert, grant access only if asked, and switch apps when the automatically selected mode supports background delivery. Expect one system notification per test. Repeat with the tab closed. Check that ending a test first prevents the alert. Repeat with notifications blocked and with the network disconnected, keeping the planner visible. For Android offline lock-screen checks use the isolated preview APK and /route?rideTest=1&rideApk=1. These links never start a ride without confirmation.
