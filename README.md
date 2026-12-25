<p align="center"><img src="docs/logo.png" width="128" alt="Pouch logo"></p>

<h1 align="center">Pouch</h1>

<p align="center"><b>A file manager and archive viewer for LG webOS TVs, made for the remote control.</b></p>

Pouch lets you browse USB drives and the TV's own storage, open ZIP, 7z and TAR archives like folders, move files between your phone and the TV over Wi-Fi, and copy, move, rename, delete or restore files, all from the couch with the arrow keys and OK.

It follows the idea of [Fluffy](https://github.com/mlm-games/fluffy), the TV-friendly file manager for Android TV, but it is a new app written from scratch for webOS: a web app for the screen and a small Node.js service that does the file work, with the official 7-Zip program for archives.

> **Status: 0.2.0.** 0.1.1 runs on a real TV (webOS 5). 0.2.0 is a rewrite of the app with many new features; it is tested on a computer (service tests on Node.js 0.10, 0.12, 8.12, 12, 20 and 22, both ARM 7-Zip builds under qemu, and an 18-step UI walk-through in jsdom) but not yet on a TV. Reports are very welcome.

## Features

**Browsing**
- **Places:** USB drives (with their names and free space), the TV's storage (`/media/internal`), the developer storage (`/media/developer`) and the whole file system.
- **List or grid view** (key `0`), with picture thumbnails taken from the photo's own EXIF preview, so the TV never decodes a 12-megapixel photo just for a tile.
- **Folder item counts**, sizes and dates; sort by name (natural order), size, date or type; folders first; hidden files on or off.
- **Bookmarks** for any folder, and **Recent** files.
- **Library:** all pictures, videos, music, documents, archives or apps on a drive in one list.
- **Quick filter** for the open folder, and **search** by name below any folder.
- **Select several items** (Yellow), select all, invert the selection.

**Files**
- Copy, cut and paste, rename, new folder, **new text file**.
- **Same name in the target?** Pouch asks: keep both (`name (2).ext`), replace, or skip.
- **Recycle bin** on USB drives and the TV storage: deleted items can be restored to where they were, or deleted permanently. Each drive keeps its own bin (`.pouch-trash`), so nothing is copied between drives.
- **Properties** (size of whole folders, file and folder counts, permissions, link targets) and **checksums** (MD5, SHA-1, SHA-256).
- **Text editor** for notes, config files and subtitles (UTF-8; Turkish Windows-1254 files are shown read-only correctly).
- **Install .ipk** apps straight from a USB drive through the TV's own installer.

**Archives**
- **Open archives like folders:** ZIP, 7z, TAR, TGZ, TBZ2, TXZ, TZST, GZ, BZ2, XZ, APK, JAR, IPK, DEB, RAR, ISO, CAB and more.
- **Extract** a whole archive (here, or into a new folder named after it), or pick single files and folders inside an archive and paste them into any folder.
- **Create** ZIP or 7z archives, with an optional password (ZIP: AES-256; 7z: AES-256 with hidden file names). Three levels: fast, normal, best.
- **Password-protected archives:** Pouch asks for the password and checks it before extracting, so a wrong password leaves no empty files behind.

**Media**
- **Pictures:** zoom (OK), move around while zoomed, rotate (Yellow), slideshow (Green), next and previous with the arrows.
- **Video** with subtitles: a `.srt` or `.vtt` file with the same name is loaded on its own (Turkish Windows-1254 `.srt` files too); Yellow switches subtitles.
- **Music** plays the next song in the folder when one ends.
- **Text** viewer for large files (shows the first 256 KB).
- All of them also work straight from inside an archive.

**Wi-Fi transfer**
- Share any folder with a phone or computer on the same network: scan the QR code on the TV (or open the address and type the 4-digit PIN), then download files from the TV or upload files to it from the phone's browser. No app needed on the phone.
- Off until you turn it on, stays inside the shared folder, and stops two minutes after Pouch closes.

**Background tasks and scans**
- Copy, move, delete, extract, compress, checksum and install run in the background with progress, cancel and a task list (Green). One task runs at a time to spare the TV's CPU.
- **Largest files** on a drive, and **duplicate files** (same size, then same start, then same whole content), to free up space.

**Getting started**
- A short **guided tour** on first launch shows the side panel, the menu, selecting, copy and paste, tasks and Wi-Fi transfer. **Help** lists every key, and **Settings** can show the tour again.

Pouch works offline. No ads, no trackers. Its only network services are a file server on `127.0.0.1` that only the app can use and, when you turn it on, Wi-Fi transfer.

## Compatibility

Pouch is one package for every webOS TV version. The TV app is plain ES5 and old-WebKit-friendly CSS, and the service is plain ES5 for the oldest Node.js that webOS ships.

| webOS | Year | Web engine | Service Node.js | Tested |
| --- | --- | --- | --- | --- |
| 1.x | 2014 | WebKit | 0.10 | tests on Node.js 0.10 |
| 2.x | 2015 | WebKit | 0.10 | tests on Node.js 0.10 |
| 3.x | 2016–17 | Chromium 38 | 0.12 | tests on Node.js 0.12 |
| 4.x | 2018 | Chromium 53 | 0.12 | tests on Node.js 0.12 |
| 5.x | 2020 | Chromium 68 | 8.12 | 0.1.1 runs on a webOS 5 TV |
| 6.x | 2021 | Chromium 79 | 8.12 | tests on Node.js 8.12 |
| 22–23 | 2022–23 | Chromium 87–94 | 12 | tests on Node.js 12 |
| 24–25 | 2024–25 | Chromium 108–120 | 16 | tests on Node.js 12 and 20 |
| 26 | 2026 | newer Chromium | 20 | tests on Node.js 20 |

- 7-Zip is packed twice: a static 32-bit ARM build (every LG TV so far) and a static 64-bit ARM build that Pouch uses only where 32-bit programs cannot run.
- **webOS 26 and later:** LG's new API permission field (`requiredACG` in `appinfo.json`) is optional on webOS 26 and not read before it, so Pouch does not set it yet. It becomes required on webOS 27; a later version will add it.

## Install

Pouch is a normal webOS app package (`com.tk.pouch_<version>_all.ipk`). Download it from the [releases](../../releases) and install it with one of:

- **Homebrew Channel** (rooted TVs), or **webOS Dev Manager**: install the .ipk file.
- **LG's CLI:** `ares-install com.tk.pouch_0.2.0_all.ipk`

### Full access on a rooted TV

Without root, the Pouch service runs as an ordinary app and some folders stay closed. On a TV rooted with the Homebrew Channel, run this once over SSH and restart the TV (or the app):

```sh
/media/developer/apps/usr/palm/services/org.webosbrew.hbchannel.service/elevate-service com.tk.pouch.service
```

Run it again after every Pouch update, because an update replaces the service. A red **Root** badge in the top right shows that the service runs as root.

## Using it

| Key | What it does |
| --- | --- |
| Arrows | Move. Left opens the side panel. Up from the first row reaches the buttons at the top. |
| OK | Open a folder or archive, show a picture, play a video or song. |
| Back | Close a window, clear the selection or filter, go up a folder. |
| Red | Up one folder. |
| Green | Tasks: progress, cancel, open the result. |
| Yellow | Select or unselect (pick several items). |
| Blue or Right | Menu: copy, paste, extract, compress, rename, delete and more. |
| CH ▲ / CH ▼ | Page up and down. |
| 0 | Switch between list and grid view. |

Copy and paste work like on a computer: choose **Copy** or **Cut**, open the target folder, then choose **Paste here** in the menu. Inside an archive, **Copy** takes the picked entries out of the archive on paste.

The Magic Remote pointer works too: point and click rows, tiles, the side panel and the buttons at the top, and scroll with the wheel.

## Where things are on the TV

| Place | Path |
| --- | --- |
| USB drives | `/tmp/usb/sda/sda1`, `/tmp/usb/sdb/sdb1`, … |
| TV storage | `/media/internal` |
| Developer storage | `/media/developer` |
| Recycle bin | `.pouch-trash` at the top of each drive |
| Service log | `/tmp/pouch.log` (also in **Settings → Show the service log**) |

## Limits

- **Sized for a TV:** 7-Zip runs with 2 threads, 7z archives are made at level 3 by default, and scans stop after a set number of files or seconds (search 60,000 entries or 20 s, largest files 150,000 or 40 s, duplicates hash at most 4 GB) and say so.
- **Compressed tars** (`.tar.gz`, `.tar.xz`, …) are read through a pipe, so opening one reads the whole file once. Pouch keeps the last 3 opened archives in memory.
- **Previews from inside an archive** are extracted to `/media/developer/temp/pouch-preview` (up to 512 MB per file), or to `/tmp` (RAM, up to 48 MB) when there is no developer storage.
- **System folders** (`/`, `/etc`, `/usr`, mount points, installed apps and similar) cannot be deleted, moved or renamed, even as root. The whole file system has no recycle bin, so deleting there is permanent (Pouch says so).
- **Wi-Fi transfer** is plain HTTP on your home network, protected by the PIN; turn it off when you are done.
- Not included yet: network shares (SMB, FTP, WebDAV), a PDF viewer, a hex viewer.

## Building

Needs Node.js 18+ and, for the ARM 7-Zip builds, `gcc-arm-linux-gnueabihf`, `g++-arm-linux-gnueabihf`, `gcc-aarch64-linux-gnu` and `g++-aarch64-linux-gnu` (Debian/Ubuntu).

```sh
npm install
sh tools/build-7zz.sh        # service/bin/7zz: 7-Zip for the TV (static 32-bit ARM)
sh tools/build-7zz.sh arm64  # service/bin/7zz-arm64: static 64-bit ARM fallback
sh tools/build-7zz.sh host   # service/bin/7zz-host: 7-Zip for this computer, for the tests
sh tools/build.sh            # checks, tests and dist/com.tk.pouch_<version>_all.ipk
```

- `node tools/check.js`: every file the TV runs (app, service, QR code library and the Wi-Fi transfer page) must be plain ES5, without APIs that old WebKit lacks, and the versions and IDs must match.
- `node tools/test.js`: 36 service tests against real archives, drives, the recycle bin, the file servers and Wi-Fi transfer. Runs on Node.js 0.10 and later.
- `node tools/uitest.js`: 18 steps that drive the TV app with remote keys in jsdom against the real service, from the first-launch tour to Wi-Fi transfer.
- `node tools/dev.js /some/folder`: desktop preview at `http://127.0.0.1:8890/`, with the folder shown as a USB drive.

GitHub Actions builds 7-Zip, runs the tests on Node.js 0.10, 0.12, 8.12, 12 and 20, and builds the .ipk. A new version in `app/appinfo.json` on `main` publishes a release, with notes from `CHANGELOG.md`.

## How it works

```
app/          TV app (HTML + ES5): list and grid, side panel, menus, dialogs, viewers, editor, tour, keys
  strings.js    every text the app shows (English)
  core.js       sorting, kinds, sizes, paths
  lib/qrcode.js QR codes for Wi-Fi transfer
service/      Node.js service com.tk.pouch.service (ES5, no dependencies)
  index.js      Luna methods: status, watch, places, list, counts, stat, mkdir, rename, conflicts, readText,
                writeText, task, cancel, clearTasks, search, trashList, shareStart, shareStop, preview, log
  sevenzip.js   runs bin/7zz: list, test, extract, create; parses its output
  archives.js   archive folder trees, kept in memory for the last 3 archives
  tasks.js      copy, move, delete, recycle bin, extract, compress, checksum, scans and install as background tasks
  trash.js      the per-drive recycle bin
  fileserver.js 127.0.0.1 file server with a per-start token: files with byte ranges, EXIF thumbnails, subtitles
  share.js      Wi-Fi transfer: PIN or QR key, browse, download, upload
  media.js      EXIF thumbnails, text decoding (UTF-8, Windows-1254), SRT to WebVTT
  fsops.js      folder listing, walking, copy, delete, search, largest and duplicate files, protected paths
tools/        build, checks, tests, desktop preview
```

## License

MIT for Pouch's own files (see `LICENSE`). The bundled 7-Zip is under the GNU LGPL with the unRAR restriction and BSD licenses for some files, and the QR code library is under the MIT license; see `THIRD_PARTY.md`.
