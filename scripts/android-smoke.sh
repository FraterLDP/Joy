#!/usr/bin/env bash
# Installs the test app on the running emulator, makes a project, and checks that it survives a restart.
set -euo pipefail
mkdir -p phone-screens
apk=$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' | head -1)
adb install -r "$apk"

shot() { adb exec-out screencap -p > "phone-screens/$1.png"; }
# Prints the middle of the first thing on the screen with this text.
spot() {
  # Without this, a failed look would show the screen before it.
  adb shell rm -f /sdcard/ui.xml
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for tag in re.findall(r"<node[^>]*>", sys.stdin.read()):
    words = re.search(r" text=\"([^\"]*)\"", tag).group(1) + "|" + re.search(r"content-desc=\"([^\"]*)\"", tag).group(1)
    if sys.argv[1] in words.split("|"):
        a, b, c, d = map(int, re.search(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", tag).groups())
        print((a + c) // 2, (b + d) // 2)
        break
' "$1"
}
# On a slow emulator Android's own home screen can hang, and its message then covers Joy.
# A message about Joy is left there, so the check fails.
past_other_apps() {
  local stuck at
  stuck=$(adb shell cat /sdcard/ui.xml | grep -oE "text=\"[^\"]* (isn't|isn&apos;t|isn&#39;t) responding\"" | head -1 || true)
  if [ -z "$stuck" ] || [[ "$stuck" == 'text="Joy'* ]]; then return; fi
  echo "Another app is stuck: $stuck"
  at=$(spot "Wait" || true)
  if [ -n "$at" ]; then adb shell input tap $at; fi
}
missing() {
  shot "missing"
  echo "Never saw: $1. On the screen:"
  adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc|package)="[^"]+"' | sort | uniq -c || true
  # Whether Joy is running, why it last stopped, and what Android put in front of it.
  echo "Joy's process: $(adb shell pidof app.joy.writer || echo none)"
  adb shell dumpsys activity exit-info app.joy.writer | head -40 || true
  echo "Projects on the phone, and Joy's list of them:"
  adb shell run-as app.joy.writer find . -name joy.project.json -o -name "recent-projects.json*" || true
  adb shell run-as app.joy.writer cat recent-projects.json || true
  echo "Crashes:"
  adb logcat -d -b crash | tail -60 || true
  echo "Windows and processes:"
  adb logcat -d -b events | grep -E " (am|wm)_" | grep -vE "am_(pss|cpu|broadcast)" | tail -80 || true
  echo "Joy's own log:"
  adb logcat -d | grep -iE "joy|rust|chromium|lowmemorykiller" | tail -60 || true
  exit 1
}
tap() {
  local at before=""
  for _ in $(seq 20); do
    at=$(spot "$1" || true)
    # The page moves a little while its typefaces load, so wait until it stands still.
    if [ -n "$at" ] && [ "$at" = "$before" ]; then
      echo "Tapped $1 at $at"
      adb shell input tap $at
      return
    fi
    before=$at
    if [ -n "$at" ]; then continue; fi
    past_other_apps
    sleep 2
  done
  missing "$1"
}
see() {
  for _ in $(seq 20); do
    if [ -n "$(spot "$1" || true)" ]; then return; fi
    past_other_apps
    sleep 2
  done
  missing "$1"
}

# Android is still busy for a while after it says it has started.
timeout 120 adb shell am wait-for-broadcast-idle > /dev/null || true
adb shell am start -W -n app.joy.writer/.MainActivity
tap "New project"
tap "Book"
shot book
tap "World"
shot world
tap "Write"
shot write
adb shell am force-stop app.joy.writer
adb shell am start -W -n app.joy.writer/.MainActivity
# The project is on the phone's disk, so it is listed after a restart. The box for a new project's
# name says "Untitled novel" too, so wait for the list above it.
see "Your projects"
tap "Untitled novel"
echo "Joy's links to Google Play services' typefaces:"
adb shell dumpsys activity providers com.google.android.gms/.fonts.provider.FontsProvider | grep joy || echo none
adb logcat -d | grep "Joy asked again" || true
tap "Book"
shot reopened
