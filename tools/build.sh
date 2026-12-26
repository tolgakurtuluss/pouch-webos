#!/bin/sh
# Builds dist/com.tk.pouch_<version>_all.ipk with LG's ares-package (app + service) and its checksum.
# Needs service/bin/7zz (sh tools/build-7zz.sh) and, for the tests, service/bin/7zz-host (sh tools/build-7zz.sh host).
set -e
cd "$(dirname "$0")/.."
[ -f service/bin/7zz ] || { echo "service/bin/7zz is missing: run sh tools/build-7zz.sh" >&2; exit 1; }
[ -f service/bin/7zz-arm64 ] || { echo "service/bin/7zz-arm64 is missing: run sh tools/build-7zz.sh arm64" >&2; exit 1; }
[ -f service/bin/pouchnet ] && [ -f service/bin/pouchnet-arm64 ] || { echo "the network helper is missing: run sh tools/build-net.sh" >&2; exit 1; }
node tools/check.js
node tools/test.js
node tools/uitest.js
node tools/nettest.js
rm -rf dist && mkdir -p dist/src
cp -R app dist/src/app
cp -R service dist/src/service
rm -f dist/src/service/bin/7zz-host dist/src/service/bin/pouchnet-host
chmod 755 dist/src/service/bin/7zz dist/src/service/bin/7zz-arm64 dist/src/service/bin/pouchnet dist/src/service/bin/pouchnet-arm64
npx ares-package dist/src/app dist/src/service -o dist
VER=$(node -p "require('./app/appinfo.json').version")
IPK="com.tk.pouch_${VER}_all.ipk"
[ -f "dist/$IPK" ] || { echo "dist/$IPK was not built" >&2; exit 1; }
rm -rf dist/src
(cd dist && sha256sum "$IPK" > SHA256SUMS.txt)
ls -la dist
