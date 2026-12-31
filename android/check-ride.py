"""Exercise the actual preview APK via the exported link and system UI."""
import json
import re
import subprocess
import time
import urllib.parse
import xml.etree.ElementTree as ET

package = "ir.metto.app.ridepreview"


def shell(*args):
    return subprocess.check_output(["adb", "shell", *args], text=True)


def wait_for(check, timeout=20):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        if check():
            return
        time.sleep(0.5)
    raise AssertionError("Timed out waiting for " + check.__name__)


def start_button():
    # UIAutomator can transiently return a null root during Activity
    # transitions even after the emulator reports boot_completed. Never
    # parse a stale dump; retry only within wait_for's existing bound.
    shell("rm", "-f", "/sdcard/ride.xml")
    try:
        shell("uiautomator", "dump", "/sdcard/ride.xml")
        root = ET.fromstring(shell("cat", "/sdcard/ride.xml"))
    except (subprocess.CalledProcessError, ET.ParseError):
        return False
    for node in root.iter("node"):
        if node.get("package") == package and node.get("resource-id") == "android:id/button1":
            x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
            shell("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
            return True
    return False


def launch(stop):
    plan = {"test": True, "stops": [stop], "lang": "en"}
    uri = "metto://ride-alert?plan=" + urllib.parse.quote(json.dumps(plan))
    shell("am", "start", "-W", "-a", "android.intent.action.VIEW",
          "-c", "android.intent.category.BROWSABLE", "-d", uri, "-p", package)
    wait_for(start_button)


def notices():
    return shell("dumpsys", "notification", "--noredact").split("Notification History")[0]


def confirmed():
    return "Testing alert" in notices()


def transfer():
    text = notices()
    return "Test · Change trains" in text and "Line 2 toward Sadeghiyeh" in text


def destination():
    text = notices()
    return "Test · Destination" in text and "get off at Tajrish" in text


def settings_foreground():
    return any("com.android.settings/" in line and "ResumedActivity" in line
               for line in shell("dumpsys", "activity", "activities").splitlines())


def switched_destination():
    text = notices()
    return "Test · Destination" in text and "get off at Aliabad" in text


def check_background():
    launch({"seconds": 130, "station": "Aliabad"})
    wait_for(confirmed)
    shell("am", "start", "-W", "-a", "android.settings.SETTINGS")
    wait_for(settings_foreground)
    assert not switched_destination(), "Alert fired before the switch"
    wait_for(switched_destination, 35)
    assert settings_foreground(), "Metto took focus from the other app"
    print("Offline destination notification received while Settings stayed in front")


def check_locked(stop, expected, cue):
    launch(stop)
    wait_for(confirmed)
    shell("input", "keyevent", "KEYCODE_SLEEP")
    shell("am", "kill", package)
    wait_for(expected, 35)
    assert "mWakefulness=Asleep" in shell("dumpsys", "power")
    # Validate the notification's channel and its packaged, offline sound.
    text = notices()
    channel = "ride-" + cue + "-v1"
    assert "channel=" + channel in text, "Wrong notification channel"
    uri = "android.resource://" + package + "/raw/ride_" + cue
    channel_lines = [line for line in text.splitlines() if channel in line and uri in line]
    assert channel_lines, "Missing sound on " + channel
    assert any("mVibrationEnabled=true" in line for line in channel_lines), "Vibration not enabled on " + channel
    print("Offline " + cue + " notification received with screen asleep, matching sound URI and vibration enabled")


shell("pm", "grant", package, "android.permission.POST_NOTIFICATIONS")
shell("appops", "set", package, "SCHEDULE_EXACT_ALARM", "allow")
shell("svc", "wifi", "disable")
shell("svc", "data", "disable")
check_background()
check_locked({"seconds": 130, "station": "Imam Khomeini", "line": 2, "direction": "Sadeghiyeh"},
             transfer, "transfer")
shell("input", "keyevent", "KEYCODE_WAKEUP")
shell("wm", "dismiss-keyguard")
check_locked({"seconds": 130, "station": "Tajrish"}, destination, "destination")
