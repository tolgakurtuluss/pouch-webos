# Changelog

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
