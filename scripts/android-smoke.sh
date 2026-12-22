#!/usr/bin/env bash
# Installs the test app on the running emulator, makes a project, and checks that it survives a restart.
set -euo pipefail
mkdir -p phone-screens
apk=$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' | head -1)
adb install -r "$apk"

shot() { adb exec-out screencap -p > "phone-screens/$1.png"; }
# Prints the middle of the first thing on the screen with this text.
spot() {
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
tap() {
  for _ in $(seq 20); do
    at=$(spot "$1" || true)
    if [ -n "$at" ]; then
      adb shell input tap $at
      return
    fi
    past_other_apps
    sleep 2
  done
  shot "missing"
  echo "Never saw: $1. On the screen:"
  adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc|package)="[^"]+"' | sort | uniq -c || true
  adb logcat -d | grep -iE "joy|rust|chromium|AndroidRuntime" | tail -60
  exit 1
}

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
# The project is on the phone's disk, so it is listed after a restart.
tap "Untitled novel"
tap "Book"
shot reopened
