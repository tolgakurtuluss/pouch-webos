# Changelog

## [0.4.0] - 2026-12-30

Every screen walked through in the web engines of webOS 5, 6 and 26 TVs (Chromium 68, 79 and 132) with real media, and what that found is fixed. Two more ideas from [webos-file-manager](https://github.com/pulpoff/webos-file-manager).

- New: the video player is full screen, and any key shows the title and a progress bar with the time, the time left and the subtitles; it stays while paused, and seek steps show there instead of in a message.
- New: video thumbnails in grid view, from the TV's own video thumbnailer (the one LG's Media Player uses), where the TV lets apps use it; otherwise the video icon as before. A folder of videos shows frames of its videos.
- Fixed: the text viewer showed Turkish (Windows-1254), Cyrillic (Windows-1251) and UTF-16 files as broken characters; only the editor read them right. Text from a server is read the same way now, and no more than 512 KB of it.
- Fixed: folder previews in grid view stayed black for pictures without a stored preview (PNG, screenshots, pictures from chat apps), and such pictures showed an icon. Pictures up to 3 MB are now shown themselves; a preview whose pictures all fail shows the folder icon.
- Fixed: a task that ended very quickly (restoring from the recycle bin, a small copy) could end before Pouch heard of it, so the list didn't refresh and "done" never showed.
- Fixed: text fields in dialogs (new folder, rename, password, server details) were drawn broken, with the label cut and a stray blue block.
- Fixed: the tour's network step highlighted Help and the last step highlighted nothing; the tour box covered the Menu button it pointed at.
- Fixed: copies to and from servers showed as "netget" and "netput" in messages and the task list; scans of a drive were named after its mount folder instead of the drive.
- "1 result" instead of "1 results"; labels of focused settings are readable.
- Tests: tools/browsertest.js runs the TV app in Chromium 68 (also 79 and 132) against the real service, with pictures, videos, music, subtitles, archives, Wi-Fi transfer and an SFTP server, 33 steps; CI runs it on every push. tools/get-chromium.sh fetches those engines.

## [0.3.1] - 2026-12-28

- Fixed: Wi-Fi transfer kept asking for the PIN after it was typed correctly, and scanning the QR code also ended on the PIN form. The page's login cookie was marked SameSite=Strict, and phone browsers leave such a cookie off when the page was opened from the camera or a typed address. It's SameSite=Lax now, and the page moves on after the PIN instead of reloading.

## [0.3.0] - 2026-12-26

Network folders, a better video player and a few comforts, after a look at what [webos-file-manager](https://github.com/pulpoff/webos-file-manager) does well.

- Network folders: open the shared folders of a computer or NAS (SMB, with guest or user login, SMB 2 and 3 with signing) and SSH servers (SFTP, with a password or Pouch's own key). Browse, play videos and music, view pictures and text, edit text files, copy and move both ways between the server and the TV, rename, make folders and delete.
- Find servers: Pouch looks for computers with shared folders on the home network and shows their names.
- Saved servers stay on the TV in Pouch's own folder (passwords in plain text, readable only by Pouch); SFTP remembers each server's key and warns when it changes.
- Videos remember where they stopped and continue from there; "Continue watching" in the side panel lists them.
- Up next: when a video ends, the next one in the folder starts after a 10-second countdown (OK now, Back to stay).
- Holding Left or Right seeks further the longer it is held: 10 s, then 30 s, then 2 minutes per step.
- Red switches the audio track where the TV allows it; CH up/down go to the previous or next video.
- Subtitles: .ass and .ssa files next to a video now work too, and subtitle and text files in UTF-16 or Cyrillic (Windows-1251) show correctly.
- Stuck videos: when a video stops moving for 12 seconds, Pouch loads it again where it was (twice at most), and it goes on by itself when the TV pauses it without you.
- Grid view shows a 2 x 2 collage of the pictures inside each folder.
- Light theme, a details panel next to the list (Settings) and quiet interface sounds (on by default, can be turned off).
- The tour has a new step about network folders.
- The network helper (pouchnet, Go) is packed as static 32-bit and 64-bit ARM programs with its license texts; tests run it against a real Samba server and an SFTP server.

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
