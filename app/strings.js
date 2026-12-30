// Pouch UI text (English). Every string the app shows is here, so wording stays consistent.
// Plain ES5 for webOS 1 (WebKit) and webOS 3+ (Chromium 38 and later).
(function (root) {
  'use strict';
  var S = {
    // places and sidebar
    places: 'Places', bookmarks: 'Bookmarks', library: 'Library', tools: 'Tools', network: 'Network', continueW: 'Continue watching',
    usb: 'USB drive', internal: 'TV storage', developer: 'Developer storage', root: 'Whole system',
    recent: 'Recent', images: 'Pictures', videos: 'Videos', music: 'Music', documents: 'Documents', archives: 'Archives', apps: 'Apps (.ipk)',
    search: 'Search', largest: 'Largest files', duplicates: 'Duplicate files', trash: 'Recycle bin', share: 'Wi-Fi transfer',
    tasks: 'Tasks', settings: 'Settings', help: 'Help', about: 'About Pouch',
    free: '{f} free of {t}', noBookmarks: 'Bookmark a folder from its menu',
    netAdd: 'Add a server', netFind: 'Find servers', smbShares: 'Shared folders',
    // top bar
    up: 'Up', select: 'Select', menu: 'Menu', view: 'View',
    // list
    name: 'Name', size: 'Size', modified: 'Modified', type: 'Type', items: '{n} items', item: '1 item', folder: 'Folder',
    empty: 'This folder is empty', emptyFilter: 'Nothing here matches “{q}”', loading: 'Loading…', opening: 'Opening the archive…',
    noAccess: 'Pouch cannot open this folder ({e})', notFound: 'This folder no longer exists',
    selected: '{n} selected', filtered: 'Filter: “{q}” (Back clears it)',
    inFolder: 'in {p}', deletedFrom: 'from {p}, {d}', dupGroup: 'Copy {i} of {n} · group {g}',
    noAnswer: 'The Pouch service did not answer. Close Pouch and open it again. If it happens again, Help › Service log shows why.',
    noService: 'The Pouch service could not start ({e}). Reinstall Pouch or restart the TV.',
    eNET_AUTH: 'The server refused the login. Check the user name and password.', eNET_UNREACHABLE: 'The server did not answer. Check its name or address and that it is on.',
    eNET_HOSTKEY: 'The server’s key changed since last time. If you expected that, choose “Trust the server’s new key” in its menu.',
    eNET_ERROR: 'The server reported a problem.', eNET_UNKNOWN: 'This server is no longer saved.', eNO_NET: 'The network helper could not start on this TV.',
    eBAD_HOST: 'Enter the server name or address.',
    appError: 'Something went wrong: {e}',
    clipCopy: '{n} to copy: open a folder, then Menu › Paste here', clipCut: '{n} to move: open a folder, then Menu › Paste here',
    clipExtract: '{n} from an archive: open a folder, then Menu › Paste here',
    help1: 'OK opens · Yellow selects · Blue opens the menu · Back goes up',
    noSeven: '7-Zip could not start, so archives are unavailable',
    limited: 'Limited access: some folders stay closed without root',
    rootOn: 'ROOT',
    // menu
    open: 'Open', openArchive: 'Open archive', play: 'Play', viewFile: 'View', edit: 'Edit as text',
    toggleSel: 'Select / unselect', selAll: 'Select all', selNone: 'Clear selection', selInvert: 'Invert selection',
    copy: 'Copy', cut: 'Cut', paste: 'Paste here', clearClip: 'Cancel copy or move',
    rename: 'Rename', del: 'Delete', delForever: 'Delete permanently', toTrash: 'Move to recycle bin',
    newFolder: 'New folder', newFile: 'New text file', compress: 'Compress…', extract: 'Extract…',
    extractHere: 'Extract here', extractTo: 'Extract to “{n}”', extractAll: 'Extract all to “{n}”',
    props: 'Properties', checksum: 'Checksums (MD5, SHA)', install: 'Install this app',
    bookmarkAdd: 'Bookmark this folder', bookmarkRemove: 'Remove bookmark', filter: 'Filter this folder…', clearFilter: 'Clear filter',
    searchHere: 'Search here…', sortView: 'Sort and view…', shareHere: 'Share this folder over Wi-Fi', showInFolder: 'Show in folder',
    restore: 'Restore', emptyTrash: 'Empty recycle bin', refresh: 'Refresh',
    // dialogs
    ok: 'OK', cancel: 'Cancel', close: 'Close', yes: 'Yes', save: 'Save', discard: 'Don’t save', start: 'Start', back: 'Back', next: 'Next',
    newFolderName: 'Folder name', newFileName: 'File name', renameTo: 'New name',
    delTitle: 'Delete {n}?', delText: 'This cannot be undone.', trashTitle: 'Move {n} to the recycle bin?', trashText: 'You can restore it from the recycle bin.',
    noTrashTitle: 'No recycle bin here', noTrashText: '{n} is on a drive without a recycle bin. Delete it permanently?',
    purgeTitle: 'Delete {n} permanently?', emptyTitle: 'Empty the recycle bin?', emptyText: 'Everything in it ({n}) will be deleted for good.',
    conflictTitle: '{n} already exist here', conflictTitle1: '“{n}” already exists here', conflictText: 'What should Pouch do with items that have the same name?',
    keepBoth: 'Keep both (rename the new ones)', replace: 'Replace the existing ones', skip: 'Skip them',
    password: 'Password', pwTitle: 'This archive has a password', pwText: 'Enter the password for {n}.', pwWrong: 'That password is wrong. Try again.',
    cmpTitle: 'Compress {n}', cmpName: 'Archive name', cmpFormat: 'Format', cmpLevel: 'Compression', cmpPw: 'Password (optional)',
    fast: 'Fast', normal: 'Normal', best: 'Best (slow)', cmpPwNote: 'ZIP uses AES-256. 7z also hides the file names.',
    extractTitle: 'Extract {n}', extractWhere: 'Where', intoFolder: 'Into a new folder “{n}”', here: 'Right here, next to the archive',
    searchTitle: 'Search in {n}', searchFor: 'Name contains', searching: 'Searching…', results: '{n} results', result1: '1 result', noResults: 'Nothing found',
    truncated: 'Only the first results are shown', scanning: 'Looking through {n}…',
    filterTitle: 'Filter this folder', filterFor: 'Show names that contain',
    installTitle: 'Install {n}?', installText: 'Only install apps you trust. This works in Developer Mode or on a rooted TV.',
    unsaved: 'Save changes to {n}?', saved: 'Saved', tooLargeEdit: 'This file is too big to edit here (over 512 KB)', binary: 'This is not a text file', osdSubs: 'Subtitles: {n}', osdSubsOn: 'Subtitles on', osdSubsOff: 'Subtitles off', osdLeft: '{t} left', tooLargeView: 'Pouch shows text files from a server up to 512 KB. Copy it to the TV to read it.',
    readOnlyEnc: 'Pouch opened this file as Turkish/Latin text; saving writes it as UTF-8.',
    // sort and view
    sortBy: 'Sort by', byName: 'Name', bySize: 'Size', byDate: 'Date', byType: 'Type', desc: 'Reverse order', foldersFirst: 'Folders first',
    hidden: 'Show hidden files', viewMode: 'View', list: 'List', grid: 'Grid', on: 'On', off: 'Off',
    // settings
    setTitle: 'Settings', setTrash: 'Use the recycle bin when deleting', setCounts: 'Show how many items a folder holds', setThumbs: 'Picture and video thumbnails in grid view',
    setExtract: 'Extract into a folder named after the archive', setTour: 'Take the tour again', setLog: 'Service log', setAbout: 'About Pouch',
    setReset: 'Reset settings', resetDone: 'Settings reset',
    setTheme: 'Theme', dark: 'Dark', light: 'Light', setDetails: 'Details panel next to the list', setSounds: 'Interface sounds',
    setCollage: 'Folder previews in grid view', setResume: 'Remember where videos stopped',
    // tasks
    tQueued: 'Waiting', tRunning: 'Running', tDone: 'Done', tFailed: 'Failed', tCancelled: 'Cancelled',
    tCopy: 'Copy', tMove: 'Move', tDelete: 'Delete', tTrash: 'Recycle', tRestore: 'Restore', tPurge: 'Delete permanently',
    tExtract: 'Extract', tCompress: 'Compress', tChecksum: 'Checksums', tLargest: 'Largest files', tDuplicates: 'Duplicate files', tInstall: 'Install',
    tNetget: 'Copy from server', tNetput: 'Copy to server', tNetdelete: 'Delete on server',
    tCancel: 'Cancel this task?', tClear: 'Clear finished tasks', tNone: 'No tasks yet', tAdded: 'Started: {t}', tOk: '{t}: done', tErr: '{t} failed: {e}',
    to: 'to {p}', skipped: '{n} skipped', phaseScan: 'looking through files', phaseQuick: 'comparing file starts', phaseFull: 'comparing whole files',
    // properties
    propsTitle: 'Properties', pPath: 'Location', pType: 'Type', pSize: 'Size', pFiles: 'Contents', pModified: 'Modified', pMode: 'Permissions', pLink: 'Link to',
    pPacked: 'Packed size', pEnc: 'Encrypted', pMethod: 'Method', calc: 'calculating…', filesDirs: '{f} files, {d} folders',
    file: 'File', archiveT: 'Archive', image: 'Picture', video: 'Video', audio: 'Music', text: 'Text', app: 'webOS app',
    sumsTitle: 'Checksums of {n}',
    // network
    netTitleAdd: 'Add a server', netTitleEdit: 'Edit {n}', netType: 'Type', netHost: 'Server name or address', netPort: 'Port (empty: standard)',
    netUser: 'User name (empty: guest)', netUserSftp: 'User name', netPass: 'Password', netPassKeep: 'Password (empty: keep the saved one)',
    netDomain: 'Domain or workgroup (optional)', netName: 'Name shown in Pouch (optional)', netSaveBtn: 'Connect and save', netChecking: 'Connecting to {n}…',
    netSaved: '{n} saved', netRemove: 'Remove this server', netRemoveTitle: 'Remove {n} from Pouch?', netRemoveText: 'Only the saved login goes. Nothing on the server changes.',
    netEdit: 'Edit this server', netKey: 'Pouch’s SSH key', netKeyText: 'To log in without a password, add this line to ~/.ssh/authorized_keys on the server:',
    netTrust: 'Trust the server’s new key', netScanning: 'Looking for computers with shared folders on your network…', netFound: 'Found on your network',
    netNoneFound: 'No computers with shared folders answered. Add one by its name or address.', netPassNote: 'Passwords are kept on the TV in Pouch’s own folder, readable only by Pouch.',
    netNoArchive: 'Copy the archive to the TV first to open it', netNoMix: 'Copying between two servers is not supported yet. Copy to the TV first.',
    netNoSearch: 'Search and library work on the TV’s drives only', netDelTitle: 'Delete {n} on the server?', netDelText: 'Servers have no Pouch recycle bin, so this cannot be undone.',
    netShares: '{n} shared folders', server: 'Server', netShare: 'Shared folder',
    // viewers
    viewerText: 'Showing the first {n}', imgHelp: '◀ ▶ previous/next · OK zoom · Yellow rotate · Green slideshow',
    vidHelp: '◀ ▶ seek (hold to go faster) · OK pause · Yellow subtitles · Red audio', audHelp: '◀ ▶ 10 s · CH ▲▼ previous/next track · OK pause',
    subsOff: 'Subtitles off', subsOn: 'Subtitles: {n}', slideshowOn: 'Slideshow on', slideshowOff: 'Slideshow off',
    audioTrack: 'Audio: {n}', audioOne: 'This video has one audio track', audioNone: 'This TV does not let apps switch audio tracks',
    resumeFrom: 'Continuing from {t}', upNext: 'Up next in {s} s: {n}', upNextHint: 'OK plays it now · Back stays here',
    stuckRetry: 'The video stopped moving. Loading it again…', stuckFail: 'The video could not continue. Check the drive or the network.',
    seekBy: '{s}', continueNone: 'Videos you stop halfway show up here',
    editHelp: 'Green saves · Back closes', editTitle: 'Editing {n}',
    // wi-fi transfer
    shareTitle: 'Wi-Fi transfer', shareIntro: 'Share a folder with a phone or computer on the same Wi-Fi: download from the TV and upload to it.',
    shareFolder: 'Folder: {p}', shareStart: 'Share this folder', shareStop: 'Stop sharing', shareOpen: 'On the phone, scan the code or open',
    sharePin: 'PIN: {p}', shareUploads: '{n} uploaded, last: {f}', shareNoIp: 'The TV is not on a network',
    shareOff: 'Wi-Fi transfer is off', shareAuto: 'Sharing stops two minutes after you close Pouch.',
    // install
    installed: '{n} is installed. Find it in the TV’s app list.',
    // errors (by code from the service)
    eBAD_PASSWORD: 'wrong password', eNO_SPACE: 'not enough space', eNO_MEMORY: 'not enough memory', eNO_ACCESS: 'no permission', eEACCES: 'no permission', eEPERM: 'no permission',
    eEROFS: 'the drive is read-only', eENOSPC: 'not enough space', eINTO_ITSELF: 'a folder cannot go into itself', eNOT_ARCHIVE: 'not a supported archive',
    eTOO_LARGE: 'too big to show here', eENOENT: 'not found', ePROTECTED: 'system folders cannot be changed', eNO_7ZIP: '7-Zip is not available',
    eEEXIST: 'that name is already in use', eNO_TRASH: 'this drive has no recycle bin', eINSTALL_FAILED: 'the TV refused the app', eTIMEOUT: 'no answer in time',
    eBINARY: 'not a text file', eIS_DIR: 'this is a folder', eNO_LUNA: 'the TV system is not reachable',
    unsafe: '{n} entries with unsafe paths are hidden and will not be extracted', archiveInfo: '{n} entries', encInfo: 'password protected',
    // help
    helpTitle: 'Remote control keys',
    keys: [
      ['Arrows', 'Move. Left opens the side panel. Up from the first row reaches the buttons at the top.'],
      ['OK', 'Open a folder or archive, show a picture, play a video or song.'],
      ['Back', 'Close a window, clear the selection or filter, go up a folder.'],
      ['Red', 'Up one folder.'],
      ['Green', 'Tasks: progress, cancel, open the result.'],
      ['Yellow', 'Select or unselect (pick several items).'],
      ['Blue or Right', 'Menu: copy, paste, extract, compress, rename, delete and more.'],
      ['CH ▲ / CH ▼', 'Page up and down.'],
      ['0', 'Switch between list and grid view.'],
      ['In a video', '◀ ▶ seek (hold for 30 s, then 2 min steps), Yellow subtitles, Red audio track, CH ▲▼ previous/next.']
    ],
    // tour
    tour: [
      ['Welcome to Pouch', 'Pouch is a file manager for your TV. It opens USB drives and the TV’s own storage, works with ZIP, 7z and TAR archives, and moves files around, all with the remote. This short tour shows the basics.'],
      ['Places and tools', 'The side panel lists your drives, bookmarks, picture/video/music collections and tools like Search, Recycle bin and Wi-Fi transfer. Press Left to get here, Right to go back to the files.'],
      ['Your files', 'Move with the arrows and press OK to open a folder, an archive, a picture, a video or a song. Back goes up one folder. Press 0 to switch between list and grid.'],
      ['The menu', 'Press Blue (or Right) for everything you can do with the item under the cursor: copy, cut, paste, rename, delete, extract, compress, properties and more.'],
      ['Pick several items', 'Press Yellow to select items one by one, then open the menu to copy, move, delete or compress them all at once.'],
      ['Copy and paste', 'Choose Copy or Cut, open the folder where they should go, then choose Paste here in the menu. Inside an archive, Copy takes files out of it.'],
      ['Tasks', 'Copying, extracting and compressing run in the background. Press Green to see progress, cancel a task or open its result.'],
      ['Wi-Fi transfer', 'Want a file from your phone on the TV? Open Wi-Fi transfer in the side panel, scan the code with your phone and upload. It works the other way too.'],
      ['Network folders', 'Under Network in the side panel, add the shared folders of your computer or NAS (SMB) or an SSH server (SFTP), or let Pouch find them. Browse, play and copy as if they were on a drive.'],
      ['You are ready', 'Help in the side panel lists every key, and Settings can show this tour again. Enjoy Pouch!']
    ],
    tourStep: 'Step {i} of {n}', tourSkip: 'Skip the tour', tourDone: 'Start using Pouch'
  };
  function t(key, vars) {
    var s = S.hasOwnProperty(key) ? S[key] : key;
    if (vars && typeof s === 'string') for (var k in vars) if (vars.hasOwnProperty(k)) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  t.has = function (key) { return S.hasOwnProperty(key); };
  t.strings = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = t; else root.T = t;
})(this);
