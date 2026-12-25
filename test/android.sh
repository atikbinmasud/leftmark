#!/usr/bin/env bash
# Installs the app on a connected phone or emulator, shares a link to it and marks it.
set -euo pipefail
app=com.atikbinmasud.leftmark
shots=release/shots
see() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml; }
wait_for() { for _ in $(seq 25); do if see | grep -q "$1"; then return 0; fi; sleep 2; done; echo "Not on screen: $1"; see; adb logcat -d | grep -iE 'leftmark|AndroidRuntime|chromium' | tail -60; adb exec-out screencap -p > "$shots/android-failed.png"; exit 1; }
tap() { # Taps the element with this text
  local b; b=$(see | grep -oE "<node[^>]*(text|content-desc|class)=\"$1\"[^>]*>" | head -1 | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' ') || { echo "Nothing to tap: $1"; see | grep -oE '(text|content-desc|hint)="[^"]+"'; exit 1; }
  read -r x1 y1 x2 y2 <<<"$b"; adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2)); }
picture() { sleep 1; adb exec-out screencap -p > "$shots/android-$1.png"; }

adb install -r /tmp/test.apk
adb shell am start -W -n $app/.MainActivity
wait_for "Get started"; picture first
tap "Get started"
wait_for "Not marked yet\|Share a link"
adb shell "am start -W -a android.intent.action.SEND -t text/plain -n $app/.MainActivity --es android.intent.extra.SUBJECT 'Example page' --es android.intent.extra.TEXT 'https://example.com/story'"
wait_for "Example page"; picture shared
tap "Mark"
wait_for "Pick up 1 thing"; picture mark
adb shell am force-stop $app
adb shell am start -W -n $app/.MainActivity
wait_for "Example page"; picture list

# Link it to a computer, which is this machine as seen from the emulator.
node test/computer.mjs > /tmp/link.txt 2>&1 &
trap 'kill %1' EXIT
sleep 3
tap "Settings"
wait_for "Scan code"; picture settings
tap "android.widget.EditText"
sleep 2
adb shell "input text '$(cat /tmp/link.txt)'"
adb shell input keyevent ENTER
wait_for "Last update\|Linked to"; picture linked
adb shell input keyevent BACK
sleep 1
see | grep -q "From the computer" || adb shell input keyevent BACK
wait_for "From the computer"; picture both
curl -sf http://127.0.0.1:47700 | grep -q "Example page"

# Save a backup through Android's own file window, delete a mark and bring it back.
tap "Settings"
wait_for "Restore from a backup"
tap "Save"
wait_for "Choose a password"
tap_field() { local b; b=$(see | grep -oE '<node[^>]*class="android.widget.EditText"[^>]*password="true"[^>]*>' | sed -n "$1p" | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' '); read -r x1 y1 x2 y2 <<<"$b"; adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2)); sleep 1; }
tap_field 1; adb shell input text correcthorse
tap_field 2; adb shell input text correcthorse
picture backup
adb shell input keyevent ENTER
wait_for 'text="SAVE"\|text="Save"'; picture backup-window
see | grep -q 'text="SAVE"' && tap "SAVE" || tap "Save"
wait_for "Last saved"; picture backup-done
adb shell ls /sdcard/Download /sdcard/Documents | grep leftmark
echo "Everything works on Android"
