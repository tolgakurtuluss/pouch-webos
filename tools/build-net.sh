#!/bin/sh
# Builds pouchnet, Pouch's SMB and SFTP helper (Go, source in net/), as static programs:
#   sh tools/build-net.sh   -> service/bin/pouchnet (32-bit ARM), service/bin/pouchnet-arm64 (64-bit ARM),
#                              service/bin/pouchnet-host and tools/bin/sftp-testserver (this computer, tests only)
# Needs Go 1.26 or later.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd)
mkdir -p service/bin tools/bin
cd net
CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM=7 go build -trimpath -buildvcs=false -ldflags "-s -w" -o "$ROOT/service/bin/pouchnet" .
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -trimpath -buildvcs=false -ldflags "-s -w" -o "$ROOT/service/bin/pouchnet-arm64" .
CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w" -o "$ROOT/service/bin/pouchnet-host" .
CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w" -o "$ROOT/tools/bin/sftp-testserver" ./testserver
chmod 755 "$ROOT/service/bin/pouchnet" "$ROOT/service/bin/pouchnet-arm64"
# License texts of the Go code inside pouchnet (Go itself and every module linked in), packed next to it.
LIC="$ROOT/service/bin/pouchnet-licenses.txt"
{
  echo "pouchnet (Pouch's SMB and SFTP helper) is built from net/ in https://github.com/tolgakurtuluss/pouch-webos (MIT)."
  echo "It contains the Go runtime and these modules, under their own licenses:"
  echo
  echo "== Go $(go env GOVERSION) (https://go.dev) =="
  cat "$(go env GOROOT)/LICENSE"
  go version -m "$ROOT/service/bin/pouchnet" | awk '$1 == "dep" { print $2, $3 }' | while read -r mod ver; do
    dir=$(go list -m -f '{{.Dir}}' "$mod")
    echo
    echo "== $mod $ver =="
    cat "$dir/LICENSE"
  done
} > "$LIC"
ls -la "$ROOT/service/bin/pouchnet" "$ROOT/service/bin/pouchnet-arm64"
