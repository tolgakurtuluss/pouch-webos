#!/bin/sh
# Downloads a desktop Chromium of the same version as a webOS TV's web engine, for tools/browsertest.js.
# Builds come from Chromium's public snapshot archive (Linux x64).
#   sh tools/get-chromium.sh 68   -> build/chromium-68/chrome-linux/chrome (webOS 5, LG TVs from 2020)
#   sh tools/get-chromium.sh 79   -> webOS 6 (2021)     sh tools/get-chromium.sh 132 -> webOS 26
set -e
cd "$(dirname "$0")/.."
case "$1" in
  68) POS=561736 ;;
  79) POS=706915 ;;
  132) POS=1381561 ;;
  *) echo "usage: sh tools/get-chromium.sh 68|79|132" >&2; exit 2 ;;
esac
DIR=build/chromium-$1
if [ ! -x "$DIR/chrome-linux/chrome" ]; then
  mkdir -p "$DIR"
  curl -fsSL -o "$DIR/chrome.zip" "https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64/$POS/chrome-linux.zip"
  (cd "$DIR" && unzip -q chrome.zip && rm chrome.zip)
fi
echo "$(pwd)/$DIR/chrome-linux/chrome"
