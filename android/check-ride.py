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
    shell("uiautomator", "dump", "/sdcard/ride.xml")
    root = ET.fromstring(shell("cat", "/sdcard/ride.xml"))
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


shell("pm", "grant", package, "android.permission.POST_NOTIFICATIONS")
shell("appops", "set", package, "SCHEDULE_EXACT_ALARM", "allow")
shell("svc", "wifi", "disable")
shell("svc", "data", "disable")
launch({"seconds": 130, "station": "Imam Khomeini", "line": 2, "direction": "Sadeghiyeh"})
wait_for(confirmed)
shell("input", "keyevent", "KEYCODE_SLEEP")
shell("am", "kill", package)
wait_for(transfer, 35)
assert "mWakefulness=Asleep" in shell("dumpsys", "power")
print("Offline transfer notification received with screen asleep")
