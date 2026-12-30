<p align="center"><img src="docs/logo.png" width="128" alt="Pouch logo"></p>

<h1 align="center">Pouch</h1>

<p align="center"><b>A file manager and archive viewer for LG webOS TVs, made for the remote control.</b></p>

Pouch lets you browse USB drives, the TV's own storage and the shared folders of your computers and NAS, open ZIP, 7z and TAR archives like folders, play videos where they stopped, move files between your phone and the TV over Wi-Fi, and copy, move, rename, delete or restore files, all from the couch with the arrow keys and OK.

It follows the idea of [Fluffy](https://github.com/mlm-games/fluffy), the TV-friendly file manager for Android TV, but it is a new app written from scratch for webOS: a web app for the screen and a small Node.js service that does the file work, with the official 7-Zip program for archives.

> **Status: 0.4.0.** 0.1.1 runs on a real TV (webOS 5). Since 0.4.0 every screen is also walked through in the same Chromium versions that webOS 5, 6 and 26 TVs use (68, 79 and 132), with real pictures, videos, music, subtitles, archives and an SFTP server; that walk-through found and fixed ten bugs. 0.2.0 to 0.4.0 are still untested on a TV. Reports are very welcome.

## Features

**Browsing**
- **Places:** USB drives (with their names and free space), the TV's storage (`/media/internal`), the developer storage (`/media/developer`) and the whole file system.
- **List or grid view** (key `0`), with picture thumbnails taken from the photo's own EXIF preview, so the TV never decodes a 12-megapixel photo just for a tile, and a 2 x 2 collage of the pictures inside each folder.
- **Details panel** next to the list (Settings), **light or dark theme**, and quiet **interface sounds** that can be turned off.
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

**Network folders**
- **SMB:** the shared folders of Windows PCs, Macs, NAS boxes and Samba servers, as a guest or with a user name and password (SMB 2 and 3, with signing).
- **SFTP:** any SSH server, with a password or with Pouch's own key (Menu › Pouch's SSH key shows the line for `authorized_keys`). Pouch remembers each server's key and warns when it changes.
- **Find servers:** Pouch looks for computers with shared folders on the home network and shows their names.
- Browse, play, view and edit text on the server; copy or move files both ways between the server and the TV; rename, make folders and delete.
- Saved servers stay on the TV in Pouch's own folder (`network.json`, readable only by Pouch). Passwords are stored there in plain text, so use an account meant for the TV.

**Media**
- **Video:** full screen, with the title and a progress bar (time, time left, subtitles) that show on any key and stay while paused. Continues where it stopped (**Continue watching** in the side panel lists them), **Up next** starts the next video in the folder after a 10-second countdown, holding Left or Right seeks in growing steps (10 s, 30 s, 2 min), Red switches the audio track where the TV allows it, and a video that stops moving for 12 seconds is loaded again where it was.
- **Subtitles:** a `.srt`, `.vtt`, `.ass` or `.ssa` file with the same name is loaded on its own, in UTF-8, UTF-16, Turkish (Windows-1254) or Cyrillic (Windows-1251); Yellow switches them. Subtitles next to a video on a server work too.
- **Pictures:** zoom (OK), move around while zoomed, rotate (Yellow), slideshow (Green), next and previous with the arrows.
- **Music** plays the next song in the folder when one ends.
- **Text** viewer for large files (shows the first 256 KB), in UTF-8, UTF-16, Turkish (Windows-1254) or Cyrillic (Windows-1251).
- **Thumbnails in grid view:** pictures use the preview stored in the photo (or the picture itself up to 3 MB), and videos a frame from the TV's own video thumbnailer, the one LG's Media Player uses, where the TV lets apps use it. A folder of videos shows frames of its videos.
- All of them also work straight from inside an archive.

**Wi-Fi transfer**
- Share any folder with a phone or computer on the same network: scan the QR code on the TV (or open the address and type the 4-digit PIN), then download files from the TV or upload files to it from the phone's browser. No app needed on the phone.
- Off until you turn it on, stays inside the shared folder, and stops two minutes after Pouch closes.

**Background tasks and scans**
- Copy, move, delete, extract, compress, checksum and install run in the background with progress, cancel and a task list (Green). One task runs at a time to spare the TV's CPU.
- **Largest files** on a drive, and **duplicate files** (same size, then same start, then same whole content), to free up space.

**Getting started**
- A short **guided tour** on first launch shows the side panel, the menu, selecting, copy and paste, tasks, Wi-Fi transfer and network folders. **Help** lists every key, and **Settings** can show the tour again.

No ads, no trackers. Pouch only goes on the network for what you ask: the servers you add, the search for servers when you start it, and Wi-Fi transfer when you turn it on. Its file servers for the players listen on `127.0.0.1` only, behind a token.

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

- 7-Zip and the network helper are each packed twice: a static 32-bit ARM build (every LG TV so far) and a static 64-bit ARM build that Pouch uses only where 32-bit programs cannot run.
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
| In a video | Left/Right seek (hold for 30 s, then 2 min steps), Yellow subtitles, Red audio track, CH ▲ / CH ▼ previous or next video. |

Copy and paste work like on a computer: choose **Copy** or **Cut**, open the target folder, then choose **Paste here** in the menu. Inside an archive, **Copy** takes the picked entries out of the archive on paste.

The Magic Remote pointer works too: point and click rows, tiles, the side panel and the buttons at the top, and scroll with the wheel.

## Where things are on the TV

| Place | Path |
| --- | --- |
| USB drives | `/tmp/usb/sda/sda1`, `/tmp/usb/sdb/sdb1`, … |
| TV storage | `/media/internal` |
| Developer storage | `/media/developer` |
| Recycle bin | `.pouch-trash` at the top of each drive |
| Saved servers and Pouch's SSH key | `/media/internal/.pouch` (or the first writable of `/media/developer/.pouch`, `/var/lib/pouch`, `/tmp/pouch-data`) |
| Service log | `/tmp/pouch.log` (also in **Settings → Show the service log**) |

## Limits

- **Sized for a TV:** 7-Zip runs with 2 threads, 7z archives are made at level 3 by default, and scans stop after a set number of files or seconds (search 60,000 entries or 20 s, largest files 150,000 or 40 s, duplicates hash at most 4 GB) and say so.
- **Compressed tars** (`.tar.gz`, `.tar.xz`, …) are read through a pipe, so opening one reads the whole file once. Pouch keeps the last 3 opened archives in memory.
- **Previews from inside an archive** are extracted to `/media/developer/temp/pouch-preview` (up to 512 MB per file), or to `/tmp` (RAM, up to 48 MB) when there is no developer storage.
- **System folders** (`/`, `/etc`, `/usr`, mount points, installed apps and similar) cannot be deleted, moved or renamed, even as root. The whole file system has no recycle bin, so deleting there is permanent (Pouch says so).
- **Wi-Fi transfer** is plain HTTP on your home network, protected by the PIN; turn it off when you are done.
- **Network folders:** archives and `.ipk` files on a server have to be copied to the TV before they open; copying straight from one server to another is not supported; search, the library and folder previews cover the TV's own drives. Servers have no recycle bin, so deleting there is permanent (Pouch says so).
- **Audio tracks:** switching works only where the TV's web engine lets apps choose (newer webOS versions); elsewhere Red says so.
- Not included yet: FTP and WebDAV, a PDF viewer, a hex viewer, subtitles stored inside a video file.

## Building

Needs Node.js 18+, Go 1.26+ for the network helper and, for the ARM 7-Zip builds, `gcc-arm-linux-gnueabihf`, `g++-arm-linux-gnueabihf`, `gcc-aarch64-linux-gnu` and `g++-aarch64-linux-gnu` (Debian/Ubuntu). The network tests use Samba's `smbd` when it is installed and the tests run as root.

```sh
npm install
sh tools/build-7zz.sh        # service/bin/7zz: 7-Zip for the TV (static 32-bit ARM)
sh tools/build-7zz.sh arm64  # service/bin/7zz-arm64: static 64-bit ARM fallback
sh tools/build-7zz.sh host   # service/bin/7zz-host: 7-Zip for this computer, for the tests
sh tools/build-net.sh        # service/bin/pouchnet(-arm64): the network helper, plus test builds
sh tools/build.sh            # checks, tests and dist/com.tk.pouch_<version>_all.ipk
```

- `node tools/check.js`: every file the TV runs (app, service, QR code library and the Wi-Fi transfer page) must be plain ES5, without APIs that old WebKit lacks, and the versions and IDs must match.
- `node tools/test.js`: 39 service tests against real archives, drives, the recycle bin, the file servers, subtitles and Wi-Fi transfer. Runs on Node.js 0.10 and later.
- `node tools/nettest.js`: 12 network steps against a local SFTP server and, as root with Samba installed, a local SMB server: logins, host keys, copying both ways, playback with byte ranges, subtitles, editing and deleting.
- `node tools/uitest.js`: 22 steps that drive the TV app with remote keys in jsdom against the real service, from the first-launch tour to network folders.
- `node tools/browsertest.js <chrome>`: 33 steps that walk through every screen in a real desktop Chromium of a TV's version (`sh tools/get-chromium.sh 68` gets webOS 5's, also `79` and `132`) at 1920 x 1080, with the real service behind it, real pictures, videos, music, subtitles and archives (made with ffmpeg and ImageMagick), Wi-Fi transfer from a pretend phone and an SFTP server. It checks what is drawn too: tour highlights, nothing off screen, thumbnails and video frames loaded, subtitles shown. A second argument saves screenshots of each screen.
- `node tools/dev.js /some/folder`: desktop preview at `http://127.0.0.1:8890/`, with the folder shown as a USB drive.

GitHub Actions builds 7-Zip and the network helper, runs the tests on Node.js 0.10, 0.12, 8.12, 12 and 20, the network tests with Samba and the browser walk-through in Chromium 68 (its screenshots are kept with the run), and builds the .ipk. A new version in `app/appinfo.json` on `main` publishes a release, with notes from `CHANGELOG.md`.

## How it works

```
app/          TV app (HTML + ES5): list and grid, side panel, menus, dialogs, viewers, editor, tour, keys
  strings.js    every text the app shows (English)
  core.js       sorting, kinds, sizes, paths
  lib/qrcode.js QR codes for Wi-Fi transfer
service/      Node.js service com.tk.pouch.service (ES5, no dependencies)
  index.js      Luna methods: status, watch, places, list, counts, peek, stat, mkdir, rename, conflicts, readText,
                writeText, task, cancel, clearTasks, search, trashList, shareStart, shareStop, preview, log,
                netServers, netSave, netRemove, netScan, netKey (list, stat, preview and the rest also take a server)
  netfs.js      network servers: saved list, talks to bin/pouchnet
  sevenzip.js   runs bin/7zz: list, test, extract, create; parses its output
  archives.js   archive folder trees, kept in memory for the last 3 archives
  tasks.js      copy, move, delete, recycle bin, extract, compress, checksum, scans and install as background tasks
  trash.js      the per-drive recycle bin
  fileserver.js 127.0.0.1 file server with a per-start token: files with byte ranges, EXIF thumbnails, subtitles
  share.js      Wi-Fi transfer: PIN or QR key, browse, download, upload
  media.js      EXIF thumbnails, text decoding (UTF-8, Windows-1254), SRT to WebVTT
  fsops.js      folder listing, walking, copy, delete, search, largest and duplicate files, protected paths
net/          pouchnet (Go): SMB (go-smb2) and SFTP (x/crypto/ssh, pkg/sftp) for the service, one JSON line per request,
              plus a byte-range file server on 127.0.0.1 for the players; testserver/ is the SFTP server for the tests
tools/        build, checks, tests, desktop preview
```

## License

MIT for Pouch's own files (see `LICENSE`). The bundled 7-Zip is under the GNU LGPL with the unRAR restriction and BSD licenses for some files, the network helper's Go modules are under BSD licenses, and the QR code library is under the MIT license; see `THIRD_PARTY.md`.
