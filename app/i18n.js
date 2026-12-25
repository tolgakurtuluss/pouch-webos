// Pouch UI strings. English and Turkish; the TV's language picks one.
// Plain ES5 for Chromium 38 (webOS 3).
(function (root) {
  'use strict';
  var S = {
    en: {
      places: 'Places', usb: 'USB drive', internal: 'TV storage', developer: 'Developer storage', root: 'Whole system',
      tasks: 'Tasks', search: 'Search', settings: 'Settings', about: 'About Pouch',
      up: 'Up', select: 'Select', menu: 'Menu',
      name: 'Name', size: 'Size', modified: 'Modified', items: '{n} items', item: '1 item', folder: 'Folder', empty: 'This folder is empty',
      loading: 'Loading…', opening: 'Opening archive…', noAccess: 'Pouch cannot open this folder', notFound: 'Not found',
      free: '{f} free of {t}', selected: '{n} selected', clipCopy: '{n} to copy: open a folder and choose Paste here', clipCut: '{n} to move: open a folder and choose Paste here',
      clipExtract: '{n} from an archive: open a folder and choose Paste here',
      open: 'Open', view: 'View', toggleSel: 'Select / unselect', selAll: 'Select all', selNone: 'Clear selection',
      copy: 'Copy', cut: 'Cut (move)', paste: 'Paste here', rename: 'Rename', del: 'Delete', newFolder: 'New folder',
      compress: 'Compress…', extractHere: 'Extract here', extractTo: 'Extract to "{n}"', extractAll: 'Extract all to "{n}"', props: 'Properties',
      sortView: 'Sort and view…', searchHere: 'Search in this folder…', clearClip: 'Cancel copy/move',
      sortBy: 'Sort by', byName: 'Name', bySize: 'Size', byDate: 'Date', desc: 'Newest / largest first', foldersFirst: 'Folders first', hidden: 'Show hidden files',
      on: 'On', off: 'Off', ok: 'OK', cancel: 'Cancel', close: 'Close', yes: 'Yes',
      newFolderName: 'Folder name', renameTo: 'New name', delTitle: 'Delete {n}?', delText: 'This cannot be undone.',
      password: 'Password', pwTitle: 'This archive is protected', pwText: 'Enter the password for {n}', pwWrong: 'Wrong password, try again',
      cmpTitle: 'Compress {n}', cmpName: 'Archive name', cmpFormat: 'Format', cmpLevel: 'Compression', cmpPw: 'Password (optional)',
      fast: 'Fast', normal: 'Normal', best: 'Best (slow)', cmpPwNote: 'ZIP uses AES-256; 7z also hides the file names',
      start: 'Start', searchTitle: 'Search in {n}', searchFor: 'Name contains', searching: 'Searching…', results: '{n} results', noResults: 'Nothing found',
      truncated: 'Showing the first results only', inFolder: 'in {p}',
      tQueued: 'Waiting', tRunning: 'Running', tDone: 'Done', tFailed: 'Failed', tCancelled: 'Cancelled',
      tCopy: 'Copy', tMove: 'Move', tDelete: 'Delete', tExtract: 'Extract', tCompress: 'Compress',
      tCancel: 'Cancel this task?', tClear: 'Clear finished', tNone: 'No tasks yet', tAdded: 'Started: {t}', tOk: '{t} finished', tErr: '{t} failed: {e}',
      to: 'to {p}',
      propsTitle: 'Properties', pPath: 'Location', pType: 'Type', pSize: 'Size', pFiles: 'Contents', pModified: 'Modified', pMode: 'Permissions', pLink: 'Link to',
      pPacked: 'Packed size', pEnc: 'Encrypted', pMethod: 'Method', pArchive: 'In archive', calc: 'calculating…', filesDirs: '{f} files, {d} folders',
      file: 'File', archiveT: 'Archive', linkT: 'Link',
      noSeven: '7-Zip could not start, so archives are unavailable', limited: 'Limited access: Pouch runs without root',
      rootOn: 'Root', exitQ: 'Close Pouch?', protectedErr: 'System folders cannot be changed', inUse: 'That name is already in use',
      eBAD_PASSWORD: 'wrong password', eNO_SPACE: 'not enough space', eNO_MEMORY: 'not enough memory', eNO_ACCESS: 'no permission', eEACCES: 'no permission', eEPERM: 'no permission',
      eEROFS: 'read-only drive', eENOSPC: 'not enough space', eINTO_ITSELF: 'a folder cannot go into itself', eNOT_ARCHIVE: 'not a supported archive', eTOO_LARGE: 'too large to preview here',
      eENOENT: 'not found', ePROTECTED: 'system folder', eNO_7ZIP: '7-Zip is not available', eEEXIST: 'name already in use',
      viewerText: 'Showing the first {n}', unsafe: '{n} entries with unsafe paths are hidden and will not be extracted',
      archiveInfo: '{n} entries', encInfo: 'password protected', help: 'OK opens · Yellow selects · Blue opens the menu · Back goes up',
      keyRed: 'Up', keyGreen: 'Tasks', keyYellow: 'Select', keyBlue: 'Menu',
      aboutText: 'File manager and archive viewer for LG webOS TVs. Archives use 7-Zip {v}. Service on Node.js {node}. {root}',
      rootYes: 'Running as root: the whole system is reachable.', rootNo: 'Running without root: some folders may be closed. On a rooted TV, run elevate-service once (see the README).',
      viewLog: 'Show service log',
      noAnswer: 'The Pouch service did not answer. Close Pouch and open it again; if it happens again, the service log (About Pouch) shows why.',
      noService: 'The Pouch service could not start ({e}). Reinstall Pouch, or restart the TV.',
      appError: 'Something went wrong: {e}'
    },
    tr: {
      places: 'Konumlar', usb: 'USB bellek', internal: 'TV depolama', developer: 'Geliştirici alanı', root: 'Tüm sistem',
      tasks: 'Görevler', search: 'Ara', settings: 'Ayarlar', about: 'Pouch hakkında',
      up: 'Yukarı', select: 'Seç', menu: 'Menü',
      name: 'Ad', size: 'Boyut', modified: 'Değişiklik', items: '{n} öğe', item: '1 öğe', folder: 'Klasör', empty: 'Bu klasör boş',
      loading: 'Yükleniyor…', opening: 'Arşiv açılıyor…', noAccess: 'Pouch bu klasörü açamıyor', notFound: 'Bulunamadı',
      free: '{t} alanın {f} kadarı boş', selected: '{n} seçili', clipCopy: '{n} öğe kopyalanacak: bir klasör açıp Buraya yapıştır deyin', clipCut: '{n} öğe taşınacak: bir klasör açıp Buraya yapıştır deyin',
      clipExtract: 'Arşivden {n} öğe: bir klasör açıp Buraya yapıştır deyin',
      open: 'Aç', view: 'Görüntüle', toggleSel: 'Seç / seçimi kaldır', selAll: 'Tümünü seç', selNone: 'Seçimi temizle',
      copy: 'Kopyala', cut: 'Kes (taşı)', paste: 'Buraya yapıştır', rename: 'Yeniden adlandır', del: 'Sil', newFolder: 'Yeni klasör',
      compress: 'Sıkıştır…', extractHere: 'Buraya çıkar', extractTo: '"{n}" klasörüne çıkar', extractAll: 'Tümünü "{n}" klasörüne çıkar', props: 'Özellikler',
      sortView: 'Sıralama ve görünüm…', searchHere: 'Bu klasörde ara…', clearClip: 'Kopyalama/taşımayı iptal et',
      sortBy: 'Sıralama', byName: 'Ad', bySize: 'Boyut', byDate: 'Tarih', desc: 'En yeni / en büyük önce', foldersFirst: 'Önce klasörler', hidden: 'Gizli dosyaları göster',
      on: 'Açık', off: 'Kapalı', ok: 'Tamam', cancel: 'Vazgeç', close: 'Kapat', yes: 'Evet',
      newFolderName: 'Klasör adı', renameTo: 'Yeni ad', delTitle: '{n} silinsin mi?', delText: 'Bu işlem geri alınamaz.',
      password: 'Şifre', pwTitle: 'Bu arşiv şifreli', pwText: '{n} için şifreyi girin', pwWrong: 'Şifre yanlış, tekrar deneyin',
      cmpTitle: '{n} sıkıştır', cmpName: 'Arşiv adı', cmpFormat: 'Biçim', cmpLevel: 'Sıkıştırma', cmpPw: 'Şifre (isteğe bağlı)',
      fast: 'Hızlı', normal: 'Normal', best: 'En iyi (yavaş)', cmpPwNote: 'ZIP için AES-256; 7z dosya adlarını da gizler',
      start: 'Başlat', searchTitle: '{n} içinde ara', searchFor: 'Adında geçen', searching: 'Aranıyor…', results: '{n} sonuç', noResults: 'Bir şey bulunamadı',
      truncated: 'Yalnızca ilk sonuçlar gösteriliyor', inFolder: '{p} içinde',
      tQueued: 'Bekliyor', tRunning: 'Sürüyor', tDone: 'Bitti', tFailed: 'Olmadı', tCancelled: 'İptal edildi',
      tCopy: 'Kopyalama', tMove: 'Taşıma', tDelete: 'Silme', tExtract: 'Çıkarma', tCompress: 'Sıkıştırma',
      tCancel: 'Bu görev iptal edilsin mi?', tClear: 'Bitenleri temizle', tNone: 'Henüz görev yok', tAdded: 'Başladı: {t}', tOk: '{t} bitti', tErr: '{t} olmadı: {e}',
      to: '→ {p}',
      propsTitle: 'Özellikler', pPath: 'Konum', pType: 'Tür', pSize: 'Boyut', pFiles: 'İçerik', pModified: 'Değişiklik', pMode: 'İzinler', pLink: 'Bağlantı hedefi',
      pPacked: 'Sıkışmış boyut', pEnc: 'Şifreli', pMethod: 'Yöntem', pArchive: 'Arşiv', calc: 'hesaplanıyor…', filesDirs: '{f} dosya, {d} klasör',
      file: 'Dosya', archiveT: 'Arşiv', linkT: 'Bağlantı',
      noSeven: '7-Zip başlatılamadı, arşivler kullanılamıyor', limited: 'Sınırlı erişim: Pouch root olmadan çalışıyor',
      rootOn: 'Root', exitQ: 'Pouch kapatılsın mı?', protectedErr: 'Sistem klasörleri değiştirilemez', inUse: 'Bu ad zaten kullanılıyor',
      eBAD_PASSWORD: 'şifre yanlış', eNO_SPACE: 'yer yetmiyor', eNO_MEMORY: 'bellek yetmiyor', eNO_ACCESS: 'izin yok', eEACCES: 'izin yok', eEPERM: 'izin yok',
      eEROFS: 'sürücü salt okunur', eENOSPC: 'yer yetmiyor', eINTO_ITSELF: 'klasör kendi içine konamaz', eNOT_ARCHIVE: 'desteklenen bir arşiv değil', eTOO_LARGE: 'burada önizlemek için çok büyük',
      eENOENT: 'bulunamadı', ePROTECTED: 'sistem klasörü', eNO_7ZIP: '7-Zip kullanılamıyor', eEEXIST: 'bu ad kullanılıyor',
      viewerText: 'İlk {n} gösteriliyor', unsafe: 'Güvensiz yollu {n} öğe gizlendi ve çıkarılmayacak',
      archiveInfo: '{n} öğe', encInfo: 'şifreli', help: 'OK açar · Sarı seçer · Mavi menüyü açar · Geri yukarı çıkar',
      keyRed: 'Yukarı', keyGreen: 'Görevler', keyYellow: 'Seç', keyBlue: 'Menü',
      aboutText: 'LG webOS TV’ler için dosya yöneticisi ve arşiv görüntüleyici. Arşivler 7-Zip {v} ile açılır. Servis Node.js {node} üzerinde. {root}',
      rootYes: 'Root olarak çalışıyor: tüm sisteme erişebilir.', rootNo: 'Root olmadan çalışıyor: bazı klasörler kapalı olabilir. Root’lu TV’de elevate-service komutunu bir kez çalıştırın (README’ye bakın).',
      viewLog: 'Servis günlüğünü göster',
      noAnswer: 'Pouch servisi yanıt vermedi. Pouch’u kapatıp yeniden açın; tekrar olursa nedeni servis günlüğünde (Pouch hakkında) görünür.',
      noService: 'Pouch servisi başlatılamadı ({e}). Pouch’u yeniden kurun ya da TV’yi yeniden başlatın.',
      appError: 'Bir sorun oluştu: {e}'
    }
  };
  var lang = 'en';
  try { lang = /^tr/i.test(navigator.language || '') ? 'tr' : 'en'; } catch (e) {}
  function t(key, vars) {
    var s = (S[lang] && S[lang][key]) || S.en[key] || key;
    if (vars) for (var k in vars) if (vars.hasOwnProperty(k)) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }
  t.lang = function () { return lang; };
  t.setLang = function (l) { if (S[l]) lang = l; };
  t.has = function (key) { return !!S.en[key]; };
  t.strings = S;
  if (typeof module !== 'undefined' && module.exports) module.exports = t; else root.T = t;
})(this);
