#!/usr/bin/env bash
# Walks the signed-out screens of the app on the emulator at four screen sizes and two font scales, and saves a screenshot of each.
#   bash scripts/ui-walk.sh <folder>        for example: bash scripts/ui-walk.sh Docs/ui-refinement/after
# The emulator is Android only. The two "iPhone" sizes use the same width and height in points as an iPhone SE and an iPhone 15 Pro Max,
# so they show how the layout behaves at those sizes; they are not iOS renderings.
set -u
OUT="${1:-Docs/ui-refinement/after}"
mkdir -p "$OUT"
export MSYS_NO_PATHCONV=1

# Always put the emulator back, even when the walk is interrupted.
restore() {
  adb shell wm size reset
  adb shell wm density reset
  adb shell settings put system font_scale 1.0
}
trap restore EXIT

# name  width height density
SIZES=(
  "android-small 720 1280 320"
  "android-large 1280 2856 480"
  "iphone-small 750 1334 320"
  "iphone-large 1290 2796 450"
)
# screen name and route
SCREENS=(
  "onboarding /onboarding"
  "sign-up /sign-up"
  "sign-in /sign-in"
  "forgot-password /forgot-password"
  "terms /terms"
  "privacy /privacy"
)

open() {
  adb shell am start -a android.intent.action.VIEW -d "doon://$1" com.preshious11.doon >/dev/null 2>&1
  sleep 4
}

for scale in 1.0 1.3; do
  adb shell settings put system font_scale "$scale"
  for size in "${SIZES[@]}"; do
    set -- $size
    adb shell wm size "$2x$3"
    adb shell wm density "$4"
    sleep 3
    for screen in "${SCREENS[@]}"; do
      set -- $screen
      open "$2"
      adb exec-out screencap -p > "$OUT/$(echo $size | cut -d' ' -f1)-scale$scale-$1.png"
    done
  done
done
adb shell wm size reset
adb shell wm density reset
adb shell settings put system font_scale 1.0
echo "saved to $OUT"
