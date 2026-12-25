# Changelog

## [0.2.0] - 2026-12-25

The TV app is rewritten in English with many new features, and Pouch now targets every webOS version.

- First launch: a 9-step guided tour (side panel, files, menu, selecting, copy and paste, tasks, Wi-Fi transfer). Help lists every key; Settings can show the tour again.
- New side panel: places, bookmarks, a library (recent files, pictures, videos, music, documents, archives, apps) and tools (search, largest files, duplicate files, recycle bin, Wi-Fi transfer, tasks, settings, help).
- Grid view with picture thumbnails from the photo's EXIF preview (key 0 switches).
- Recycle bin on USB drives and TV storage, with restore and permanent delete.
- When a pasted or extracted name already exists, Pouch asks: keep both, replace or skip.
- Wi-Fi transfer: share a folder with a phone or computer (QR code or address + 4-digit PIN), download and upload in the phone's browser.
- Text editor and new text file; Turkish Windows-1254 text is read correctly.
- Pictures: zoom, pan, rotate, slideshow. Videos: same-name .srt/.vtt subtitles. Music: plays the next song.
- Folder item counts, sort by type, quick filter, invert selection, bookmarks.
- Checksums (MD5, SHA-1, SHA-256), largest files, duplicate files.
- Install .ipk apps from a drive through the TV's installer.
- Settings: recycle bin, folder counts, thumbnails, extract into a new folder, hidden files, reset.
- Compatibility: the service now runs on Node.js 0.10 (webOS 1 and 2) and later; 7-Zip is packed as a static 32-bit ARM build plus a 64-bit ARM fallback; tests run on Node.js 0.10, 0.12, 8.12, 12 and 20.
- The app is English only (the Turkish UI is removed).
- Service: the task list now comes through one "watch" subscription that also carries the Wi-Fi transfer state.

## [0.1.1] - 2026-12-25

- Fix: the folder list stayed on "Loading" on the TV. The service method "info" clashed with a method that webos-service registers itself, so the app got the wrong answer and never asked for the folder. The method is now "status".
- The app now shows an error instead of waiting for ever when the service does not answer (20 seconds for folders, 2 minutes for archives), and shows unexpected errors on screen.
- The service writes crashes to its log (/tmp/pouch.log).
- Tests: the stand-in webos-service now has the same built-in "info" and "quit" methods as the real one, and the checks refuse those names.

## [0.1.0] - 2026-12-23

First version.

- Browse USB drives, the TV's own storage, the developer storage and, with root, the whole file system, with the remote's arrows, OK and color keys (or the Magic Remote pointer).
- Open archives like folders: ZIP, 7z, TAR, TGZ, TBZ2, TXZ, TZST, GZ, BZ2, XZ, APK, JAR, IPK, DEB, RAR, ISO and more, through the bundled 7-Zip 26.06 (static 32-bit ARM build).
- Extract a whole archive, here or into a new folder, or copy single files and folders out of an archive into any folder.
- Create ZIP or 7z archives, optionally with a password (ZIP: AES-256; 7z: AES-256 with hidden file names).
- Password-protected ZIP and 7z archives: Pouch asks for the password and checks it before extracting, so a wrong one leaves no empty files behind.
- Copy, move, rename, delete and new folder, with free names ("name (2).txt") instead of overwriting.
- Background tasks with progress, cancel and a task list (Green key); one task runs at a time to spare the TV's CPU.
- Viewers for pictures, text files, video and music, also straight from inside archives.
- Name search below any folder.
- Safety: entries with "../" or absolute paths are hidden and never extracted; system folders, mount points and installed apps cannot be deleted, moved or renamed.
- English and Turkish, picked from the TV's language.
