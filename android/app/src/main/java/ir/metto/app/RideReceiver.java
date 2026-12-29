package ir.metto.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.UUID;

/** Only the system may deliver our explicit immutable PendingIntents.
 * Elapsed time works offline and survives the browser and app being killed. */
public final class RideReceiver extends BroadcastReceiver {
    private static final String TRANSFER = "ride-transfer-v1";
    private static final String DESTINATION = "ride-destination-v1";
    private static final String STATUS = "ride-status-v1";
    private static final int END = 12;
    private static final long[] ALERT_VIBRATION = {0, 250, 100, 250};
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

    private static SharedPreferences state(Context c, boolean test) {
        return c.getSharedPreferences(test ? "sample" : "ride", Context.MODE_PRIVATE);
    }

    private static int id(boolean test) { return test ? 410 : 400; }

    private static Intent event(Context c, boolean test, String token, int index) {
        return new Intent(c, RideReceiver.class)
                .setData(Uri.parse("metto-internal://alarm/" + token + "/" + index))
                .putExtra("token", token).putExtra("test", test).putExtra("index", index);
    }

    private static void cancel(Context c, boolean test) {
        SharedPreferences pref = state(c, test);
        String token = pref.getString("token", null);
        if (token == null) return;
        pref.edit().clear().apply();
        AlarmManager alarms = (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
        for (int i = 0; i <= END; i++) {
            PendingIntent pending = PendingIntent.getBroadcast(c, i, event(c, test, token, i),
                    PendingIntent.FLAG_NO_CREATE | (FLAGS & ~PendingIntent.FLAG_UPDATE_CURRENT));
            if (pending != null) {
                alarms.cancel(pending);
                pending.cancel();
            }
        }
        NotificationManager nm = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(id(test));
        nm.cancel(id(test) + 1);
    }

    // A channel survives app updates. Resolve the sound by name so a change
    // in the compiled resource IDs cannot point it at a different asset.
    private static Uri sound(Context c, String channel) {
        int raw = TRANSFER.equals(channel) ? R.raw.ride_transfer : R.raw.ride_destination;
        return Uri.parse("android.resource://" + c.getPackageName() + "/raw/" +
                c.getResources().getResourceEntryName(raw));
    }

    private static void createAlertChannel(Context c, NotificationManager nm, String id, String label) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(id, label, NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(sound(c, id), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        // Android retains user changes to already-created channels.
        channel.setVibrationPattern(ALERT_VIBRATION);
        channel.enableVibration(true);
        nm.createNotificationChannel(channel);
    }

    private static Notification.Builder builder(Context c, String channel) {
        boolean alert = !STATUS.equals(channel);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, channel)
                : new Notification.Builder(c).setPriority(alert ? Notification.PRIORITY_HIGH : Notification.PRIORITY_LOW);
        if (alert && Build.VERSION.SDK_INT < 26) b.setSound(sound(c, channel)).setVibrate(ALERT_VIBRATION);
        return b.setSmallIcon(R.drawable.ic_ride_notification).setColor(0xffcc0e2d).setShowWhen(false);
    }

    static void start(Context c, JSONArray stops, boolean fa, boolean test) throws JSONException {
        NotificationManager nm = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            createAlertChannel(c, nm, TRANSFER, fa ? "تعویض قطار" : "Train changes");
            createAlertChannel(c, nm, DESTINATION, fa ? "رسیدن به مقصد" : "Destination arrival");
            nm.createNotificationChannel(new NotificationChannel(STATUS,
                    fa ? "وضعیت سفر" : "Active ride", NotificationManager.IMPORTANCE_LOW));
            if (nm.getNotificationChannel(STATUS).getImportance() == NotificationManager.IMPORTANCE_NONE)
                throw new IllegalStateException();
            // A muted or blocked transfer channel must not disable direct rides.
            boolean canNotify = false;
            for (int i = 0; i < stops.length(); i++) {
                String id = stops.getJSONObject(i).has("line") ? TRANSFER : DESTINATION;
                if (nm.getNotificationChannel(id).getImportance() != NotificationManager.IMPORTANCE_NONE)
                    canNotify = true;
            }
            if (!canNotify) throw new IllegalStateException();
        }
        cancel(c, test);
        String token = UUID.randomUUID().toString();
        state(c, test).edit().putString("token", token).apply();
        try {
            AlarmManager alarms = (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
            long start = SystemClock.elapsedRealtime();
            int previous = -1;
            for (int i = 0; i < stops.length(); i++) {
                JSONObject stop = stops.getJSONObject(i);
                int at = test ? 130 : stop.getInt("seconds");
                long when = start + Math.max(previous + 1, at - 120) * 1000L;
                previous = at;
                Intent intent = event(c, test, token, i)
                    .putExtra("expires", start + at * 1000L).putExtra("last", i == stops.length() - 1)
                    .putExtra("fa", fa).putExtra("station", stop.getString("station"))
                    .putExtra("line", stop.optInt("line", 0)).putExtra("direction", stop.optString("direction"))
                    .putExtra("change", stop.optBoolean("sameLine"));
                PendingIntent pending = PendingIntent.getBroadcast(c, i, intent, FLAGS);
                if (Build.VERSION.SDK_INT >= 23)
                    alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pending);
                else alarms.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, when, pending);
            }
            String title = test ? (fa ? "آزمایش هشدار" : "Testing alert") : (fa ? "هشدار سفر فعال است" : "Ride alerts on");
            PendingIntent end = PendingIntent.getBroadcast(c, END, event(c, test, token, END), FLAGS);
            Notification.Builder status = builder(c, STATUS).setOngoing(true).setContentTitle(title)
                    .setContentText(stops.getJSONObject(stops.length() - 1).getString("station"))
                    .addAction(android.R.drawable.ic_menu_close_clear_cancel,
                            test ? (fa ? "لغو" : "Cancel") : (fa ? "پایان سفر" : "End ride"), end);
            if (Build.VERSION.SDK_INT >= 26) status.setTimeoutAfter(previous * 1000L);
            nm.notify(id(test), status.build());
        } catch (RuntimeException | JSONException failure) {
            cancel(c, test);
            throw failure;
        }
    }

    @Override public void onReceive(Context c, Intent event) {
        boolean test = event.getBooleanExtra("test", false);
        SharedPreferences pref = state(c, test);
        String token = pref.getString("token", null);
        if (token == null || !token.equals(event.getStringExtra("token"))) return;
        int index = event.getIntExtra("index", -1);
        if (index == END) { cancel(c, test); return; }
        if (index <= pref.getInt("index", -1)) return;
        pref.edit().putInt("index", index).apply();
        NotificationManager nm = (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (event.getBooleanExtra("last", false)) {
            nm.cancel(id(test));
            pref.edit().clear().apply();
        }
        long remaining = event.getLongExtra("expires", 0) - SystemClock.elapsedRealtime();
        if (remaining <= 0) { nm.cancel(id(test) + 1); return; }
        boolean fa = event.getBooleanExtra("fa", false);
        String station = event.getStringExtra("station");
        String direction = event.getStringExtra("direction");
        int line = event.getIntExtra("line", 0);
        boolean change = event.getBooleanExtra("change", false);
        String title = (test ? (fa ? "آزمایشی · " : "Test · ") : "") +
                (line > 0 ? (fa ? "تعویض قطار" : "Change trains") : (fa ? "مقصد" : "Destination")) + " · " + station;
        String body;
        if (line > 0) {
            body = fa ? (change ? "قطار را عوض کنید و " : "") +
                    "سوار خط " + String.format(new java.util.Locale("fa"), "%d", line) + " به سمت " + direction + " شوید."
                : (change ? "Change trains on" : "Take") + " Line " + line + " toward " + direction + ".";
        } else {
            body = fa ? "مقصد شما نزدیک است. آمادهٔ پیاده شدن باشید."
                    : "Get ready to get off at " + station + ".";
        }
        Notification.Builder b = builder(c, line > 0 ? TRANSFER : DESTINATION).setContentTitle(title).setContentText(body)
                .setCategory(Notification.CATEGORY_REMINDER).setStyle(new Notification.BigTextStyle().bigText(body));
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(remaining);
        try { nm.notify(id(test) + 1, b.build()); }
        catch (SecurityException revoked) { cancel(c, test); }
    }
}
