package ir.metto.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

/** External deep links are untrusted. Always show the proposed itinerary
 * and require a user gesture before requesting access or replacing alarms. */
public final class RideActivity extends Activity {
    private boolean fa, demo, waiting;
    private JSONArray stops;

    private String text(String persian, String english) { return fa ? persian : english; }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        try {
            Uri uri = getIntent().getData();
            if (uri == null || !"metto".equals(uri.getScheme()) || !"ride-alert".equals(uri.getHost())
                    || uri.toString().length() > 16000) throw new IllegalArgumentException();
            JSONObject plan = new JSONObject(uri.getQueryParameter("plan"));
            fa = "fa".equals(plan.getString("lang"));
            demo = plan.optBoolean("test");
            stops = plan.getJSONArray("stops");
            if (stops.length() < 1 || stops.length() > 12 || (demo && stops.length() != 1))
                throw new IllegalArgumentException();
            int previous = 0;
            StringBuilder details = new StringBuilder();
            for (int i = 0; i < stops.length(); i++) {
                JSONObject stop = stops.getJSONObject(i);
                int seconds = stop.getInt("seconds");
                if (seconds <= previous || seconds > 21600) throw new IllegalArgumentException();
                previous = seconds;
                String station = label(stop.getString("station"));
                details.append(station);
                if (stop.has("line")) {
                    int line = stop.getInt("line");
                    if (line < 1 || line > 99) throw new IllegalArgumentException();
                    details.append(text(" · خط ", " · Line ")).append(line)
                           .append(text(" به سمت ", " toward ")).append(label(stop.getString("direction")));
                } else if (i != stops.length() - 1) throw new IllegalArgumentException();
                details.append("\n");
            }
            details.append(demo ? text("هشدار آزمایشی پس از ۱۰ ثانیه", "Test alert in 10 seconds")
                    : text("حدود ۲ دقیقه قبل از هر توقف بالا، براساس زمان تخمینی.",
                           "About 2 minutes before each stop above, based on estimated times."));
            if (!demo) details.append(text("\nاین سفر جایگزین سفر قبلی می‌شود.", "\nReplaces the previous ride."));
            new AlertDialog.Builder(this)
                .setTitle(text("هشدار سفر متو", "Metto ride alerts"))
                .setMessage(details.toString())
                .setPositiveButton(text("شروع", "Start"), (dialog, which) -> requestAccess())
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish()).show();
        } catch (Exception invalid) { finish(); }
    }

    private static String label(String name) {
        if (name.trim().isEmpty() || name.length() > 96 || !name.matches("[\\p{L}\\p{M}\\p{N} ().،’'\\-\\u200c]+"))
            throw new IllegalArgumentException();
        return name;
    }

    private void requestAccess() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 12);
        } else checkAlarms();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == 12 && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) checkAlarms();
        else unavailable();
    }

    private void checkAlarms() {
        if (Build.VERSION.SDK_INT >= 24 && !getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            unavailable();
            return;
        }
        if (Build.VERSION.SDK_INT >= 31 && !getSystemService(AlarmManager.class).canScheduleExactAlarms()) {
            try {
                waiting = true;
                startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:" + getPackageName())));
            } catch (RuntimeException e) { unavailable(); }
        } else schedule();
    }

    @Override protected void onResume() {
        super.onResume();
        if (waiting) {
            waiting = false;
            if (Build.VERSION.SDK_INT >= 31 && getSystemService(AlarmManager.class).canScheduleExactAlarms())
                schedule();
            else unavailable();
        }
    }

    private void schedule() {
        try {
            RideReceiver.start(this, stops, fa, demo);
            Toast.makeText(this, demo ? text("آزمایش تا ۱۰ ثانیه دیگر", "Test in 10 seconds")
                    : text("هشدارهای سفر فعال شد", "Ride alerts on"), Toast.LENGTH_SHORT).show();
            finish();
        } catch (Exception error) { unavailable(); }
    }

    private void unavailable() {
        Toast.makeText(this, text("هشدار فعال نشد. دسترسی اعلان‌ها و هشدارها را بررسی کنید.",
            "Alerts off. Check notification and alarm permissions."), Toast.LENGTH_LONG).show();
        finish();
    }
}
