#!/bin/sh
# Builds 7-Zip's console program 7zz from the official source (github.com/ip7z/7zip, tag below).
#   sh tools/build-7zz.sh        -> service/bin/7zz       (32-bit ARM, static, for the TV)
#   sh tools/build-7zz.sh arm64  -> service/bin/7zz-arm64 (64-bit ARM, static; used where 32-bit ARM programs can't run)
#   sh tools/build-7zz.sh host   -> service/bin/7zz-host  (this computer, for the tests; not packed)
# The ARM builds need gcc-arm-linux-gnueabihf, g++-arm-linux-gnueabihf, gcc-aarch64-linux-gnu and
# g++-aarch64-linux-gnu (Debian/Ubuntu packages).
set -e
SEVENZIP_TAG=26.06
cd "$(dirname "$0")/.."
ROOT=$(pwd)
SRC=${SEVENZIP_SRC:-$ROOT/build/7zip-$SEVENZIP_TAG}
if [ ! -f "$SRC/CPP/7zip/Bundles/Alone2/makefile.gcc" ]; then
  mkdir -p "$ROOT/build"
  git clone --depth 1 --branch "$SEVENZIP_TAG" https://github.com/ip7z/7zip.git "$SRC"
fi
JOBS=$(nproc 2>/dev/null || echo 2)
cd "$SRC/CPP/7zip/Bundles/Alone2"
mkdir -p "$ROOT/service/bin"
if [ "$1" = "host" ]; then
  make -s -j"$JOBS" -f makefile.gcc O=b/host >/dev/null
  cp b/host/7zz "$ROOT/service/bin/7zz-host"
  "$ROOT/service/bin/7zz-host" i | head -2
elif [ "$1" = "arm64" ]; then
  make -s -j"$JOBS" -f makefile.gcc O=b/arm64 CC=aarch64-linux-gnu-gcc CXX=aarch64-linux-gnu-g++ LDFLAGS_STATIC_3="-static -s" >/dev/null 2>&1
  cp b/arm64/7zz "$ROOT/service/bin/7zz-arm64"
  chmod 755 "$ROOT/service/bin/7zz-arm64"
  file "$ROOT/service/bin/7zz-arm64" 2>/dev/null || true
else
  make -s -j"$JOBS" -f makefile.gcc O=b/arm CC=arm-linux-gnueabihf-gcc CXX=arm-linux-gnueabihf-g++ LDFLAGS_STATIC_3="-static -s" >/dev/null 2>&1
  cp b/arm/7zz "$ROOT/service/bin/7zz"
  chmod 755 "$ROOT/service/bin/7zz"
  cp "$SRC/DOC/License.txt" "$ROOT/service/bin/7zip-License.txt"
  printf '7zz in this folder is 7-Zip %s (console version) by Igor Pavlov, built unchanged from\nhttps://github.com/ip7z/7zip (tag %s) as static 32-bit ARM (7zz) and 64-bit ARM (7zz-arm64) programs.\nIts license is in 7zip-License.txt (GNU LGPL 2.1 or later, with the unRAR restriction for RAR code\nand BSD licenses for some files). The source code is at the address above.\n' "$SEVENZIP_TAG" "$SEVENZIP_TAG" > "$ROOT/service/bin/7zip-README.txt"
  file "$ROOT/service/bin/7zz" 2>/dev/null || true
fi
