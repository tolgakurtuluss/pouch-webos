<p align="center"><img src="docs/logo.png" width="128" alt="Pouch logo"></p>

<h1 align="center">Pouch</h1>

<p align="center"><b>A file manager and archive viewer for LG webOS TVs, made for the remote control.</b></p>

Pouch lets you browse USB drives and the TV's own storage, open ZIP, 7z and TAR archives like folders, extract or create archives (also with a password), and copy, move, rename or delete files, all from the couch with the arrow keys and OK.

It follows the idea of [Fluffy](https://github.com/mlm-games/fluffy), the TV-friendly file manager for Android TV, but it is a new app written from scratch for webOS: a web app for the screen and a small Node.js service that does the file work, with the official 7-Zip program for archives.

> **Status: 0.1.1, early version.** Tested on a computer (service tests on Node.js 0.12, 8.12 and 22, the ARM 7-Zip build under qemu, and a UI walk-through in jsdom). 0.1.0 stayed on "Loading" on a real TV; 0.1.1 fixes that. Reports are very welcome.

## Features

- **Places:** USB drives (with their names and free space), the TV's storage (`/media/internal`), the developer storage (`/media/developer`) and the whole file system.
- **Archives like folders:** ZIP, 7z, TAR, TGZ, TBZ2, TXZ, TZST, GZ, BZ2, XZ, APK, JAR, IPK, DEB, RAR, ISO, CAB and more.
- **Extract** a whole archive (here, or into a new folder named after it), or pick single files and folders inside an archive and paste them into any folder.
- **Create** ZIP or 7z archives, with an optional password (ZIP: AES-256; 7z: AES-256 with hidden file names). Three levels: fast, normal, best.
- **Password-protected archives:** Pouch asks for the password and checks it before extracting, so a wrong password leaves no empty files behind.
- **File operations:** copy, cut and paste, rename, delete, new folder. Existing files are never overwritten: the new one becomes `name (2).ext`.
- **Background tasks** with progress and cancel, and a task list (Green key). One task runs at a time to spare the TV's CPU.
- **Viewers** for pictures, text files, video and music, also straight from inside an archive.
- **Search** by name below any folder.
- **Works offline.** No ads, no trackers, no network access except a file server on `127.0.0.1` that only the app can use.
- English and Turkish, chosen from the TV's language.

## Install

Pouch is a normal webOS app package (`com.tk.pouch_<version>_all.ipk`). Download it from the [releases](../../releases) and install it with one of:

- **Homebrew Channel** (rooted TVs), or **webOS Dev Manager**: install the .ipk file.
- **LG's CLI:** `ares-install com.tk.pouch_0.1.0_all.ipk`

### Full access on a rooted TV

Without root, the Pouch service runs as an ordinary app and some folders stay closed. On a TV rooted with the Homebrew Channel, run this once over SSH and restart the TV (or the app):

```sh
/media/developer/apps/usr/palm/services/org.webosbrew.hbchannel.service/elevate-service com.tk.pouch.service
```

Run it again after every Pouch update, because an update replaces the service. A red **Root** badge in the top right shows that the service runs as root.

## Using it

| Key | What it does |
| --- | --- |
| Arrows | Move. Left goes to the places list, Up from the first row goes to the buttons at the top. |
| OK | Open a folder or archive, show a picture, text, video or song. |
| Back | Clear the selection, go up one folder, then to the places list. |
| Red | Up one folder. |
| Green | Task list (progress, cancel, open the result). |
| Yellow | Select or unselect the focused item. |
| Blue (or Right) | Menu: copy, cut, paste, extract, compress, rename, delete, new folder, properties, search, sort. |
| CH+ / CH- | Page up and down. |

Copy and paste work like on a computer: choose **Copy** or **Cut**, open the target folder, then choose **Paste here** in the menu. Inside an archive, **Copy** takes the picked entries out of the archive on paste.

The Magic Remote pointer works too: point and click rows, places and the buttons at the top.

## Where things are on the TV

| Place | Path |
| --- | --- |
| USB drives | `/tmp/usb/sda/sda1`, `/tmp/usb/sdb/sdb1`, … |
| TV storage | `/media/internal` |
| Developer storage | `/media/developer` |
| Service log | `/tmp/pouch.log` (also in **About Pouch → Show service log**) |

## Limits

- **Memory and CPU:** 7-Zip runs with 2 threads, and 7z archives are made at level 3 by default, so a TV with little free memory can still compress. Very large archives (hundreds of thousands of entries) are listed up to 300,000 entries.
- **Compressed tars** (`.tar.gz`, `.tar.xz`, …) are read through a pipe, so opening one reads the whole file once. Pouch keeps the last 3 opened archives in memory.
- **Previews from inside an archive** are extracted to `/media/developer/temp/pouch-preview` (up to 512 MB per file), or to `/tmp` (RAM, up to 48 MB) when there is no developer storage.
- **System folders** (`/`, `/etc`, `/usr`, mount points, installed apps and similar) cannot be deleted, moved or renamed, even as root.
- No network shares (SMB, FTP, WebDAV) yet.

## Building

Needs Node.js 18+, `gcc-arm-linux-gnueabihf` and `g++-arm-linux-gnueabihf` (Debian/Ubuntu) for the ARM 7-Zip build.

```sh
npm install
sh tools/build-7zz.sh        # service/bin/7zz: 7-Zip for the TV (static 32-bit ARM)
sh tools/build-7zz.sh host   # service/bin/7zz-host: 7-Zip for this computer, for the tests
sh tools/build.sh            # checks, tests and dist/com.tk.pouch_<version>_all.ipk
```

- `node tools/check.js`: every file the TV runs must be plain ES5 (webOS 3 has Chromium 38 and Node.js 0.12), and the versions and IDs must match.
- `node tools/test.js`: 31 service tests against real archives (also runs on Node.js 0.12 and 8.12).
- `node tools/uitest.js`: drives the TV app with remote keys in jsdom against the real service.
- `node tools/dev.js /some/folder`: desktop preview at `http://127.0.0.1:8899/`, with the folder shown as a USB drive.

GitHub Actions builds 7-Zip, runs the tests on Node.js 0.12, 8.12 and 20, and builds the .ipk. A new version in `app/appinfo.json` on `main` publishes a release, with notes from `CHANGELOG.md`.

## How it works

```
app/       TV app (HTML + ES5): list, menus, dialogs, viewers, keys
service/   Node.js service com.tk.pouch.service (ES5, no dependencies)
  index.js       Luna methods: status, places, list, stat, mkdir, rename, task, tasks, cancel, search, preview, log
  sevenzip.js    runs bin/7zz: list, test, extract, create; parses its output
  archives.js    archive folder trees, kept in memory for the last 3 archives
  tasks.js       copy, move, delete, extract and compress as background tasks
  fileserver.js  127.0.0.1 file server with a per-start token, for the viewers (byte ranges for video)
  fsops.js       folder listing, copy, delete, search, protected paths
tools/     build, checks, tests, desktop preview
```

## License

MIT for Pouch's own files (see `LICENSE`). The bundled 7-Zip is under the GNU LGPL with the unRAR restriction and BSD licenses for some files; see `THIRD_PARTY.md`.
