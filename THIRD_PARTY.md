# Third-party software

## 7-Zip (bundled in the .ipk)

- What: `7zz`, the console version of 7-Zip 26.06 by Igor Pavlov, built unchanged from the official source as static 32-bit ARM (`7zz`) and 64-bit ARM (`7zz-arm64`) programs (`tools/build-7zz.sh`).
- Where: `usr/palm/services/com.tk.pouch.service/bin/7zz` and `bin/7zz-arm64` in the package. Its license text is packed next to it as `7zip-License.txt`.
- Source: https://github.com/ip7z/7zip, tag `26.06`.
- License: GNU LGPL 2.1 or later for most files; the RAR code is under the GNU LGPL with the unRAR license restriction (the code may not be used to re-create the RAR compression algorithm); some files are under BSD 2-clause or 3-clause licenses or are public domain. See `7zip-License.txt`.
- Pouch runs 7zz as a separate program and does not link to it.

## QR Code Generator for JavaScript (bundled in the .ipk)

- What: `app/lib/qrcode.js`, used to draw the Wi-Fi transfer QR code.
- Source: https://github.com/kazuhikoarase/qrcode-generator
- Copyright (c) 2009 Kazuhiko Arase. License: MIT. The license notice is kept at the top of the file.
- "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

## pouchnet's Go modules (bundled in the .ipk inside `bin/pouchnet` and `bin/pouchnet-arm64`)

pouchnet is Pouch's own SMB and SFTP helper (source in `net/`, MIT). It is built with Go and links:

- [hirochachacha/go-smb2](https://github.com/hirochachacha/go-smb2) v1.1.0: BSD 2-Clause.
- [pkg/sftp](https://github.com/pkg/sftp) v1.13.13: BSD 2-Clause.
- [golang.org/x/crypto](https://pkg.go.dev/golang.org/x/crypto) (SSH): BSD 3-Clause.
- [geoffgarside/ber](https://github.com/geoffgarside/ber) and [kr/fs](https://github.com/kr/fs): BSD 3-Clause.
- The Go runtime and standard library: BSD 3-Clause.

Their full license texts are packed next to the helper as `bin/pouchnet-licenses.txt` (made by `tools/build-net.sh`).

## Inspiration

Pouch's feature set follows [Fluffy](https://github.com/mlm-games/fluffy) by MLM Games, a file manager and archive viewer for Android TV (GPL-3.0-or-later). Pouch is written from scratch for webOS (web app + Node.js service) and contains no code from Fluffy.

Version 0.3.0 added features after a look at [webos-file-manager](https://github.com/pulpoff/webos-file-manager) by pulpoff (MIT): network folders, Continue watching, Up next, faster seeking, folder collages, stuck-video recovery, a light theme, a details panel and interface sounds. They are Pouch's own code; nothing was copied.

## Development tools (not in the .ipk)

- `@webos-tools/cli` (Apache-2.0): builds the .ipk.
- `acorn` (MIT): ES5 check.
- `jsdom` (MIT): UI test.
- Samba (GPL-3.0) and `tools/bin/sftp-testserver` (built from `net/testserver`): servers for the network tests.
- Go (BSD 3-Clause): builds pouchnet.
