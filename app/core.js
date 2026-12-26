// Pouch helpers without the DOM: sorting, sizes, dates, file kinds and paths. Loaded by the app and by the tests.
// Plain ES5 for Chromium 38 (webOS 3) and Node.js 0.12.
(function (root) {
  'use strict';
  var KINDS = {
    app: /\.ipk$/i,
    archive: /\.(zip|7z|tar|tar\.gz|tgz|tar\.bz2|tbz2|tbz|tar\.xz|txz|tar\.zst|tzst|tar\.lzma|tlz|gz|bz2|xz|zst|lzma|apk|jar|war|xpi|deb|rar|iso|cab|rpm|cpio|wim|arj|lzh|z)$/i,
    image: /\.(jpe?g|png|gif|webp|bmp|ico|svg)$/i,
    video: /\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|mpe?g|wmv|flv|3gp)$/i,
    audio: /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|wma)$/i,
    text: /(\.(txt|md|markdown|log|json|xml|csv|tsv|ini|conf|cfg|yml|yaml|toml|sh|py|js|mjs|ts|css|html?|srt|ass|vtt|sub|nfo|c|h|cpp|hpp|java|kt|go|rs|lua|sql|properties|desktop|service|m3u8?|pls|list|env|rc)|(^|\/)(readme|license|copying|changelog|makefile|dockerfile)[^\/]*)$/i
  };

  function kindOf(name, isDir) {
    if (isDir) return 'folder';
    var n = String(name || '');
    if (KINDS.app.test(n)) return 'app';
    if (KINDS.archive.test(n)) return 'archive';
    if (KINDS.image.test(n)) return 'image';
    if (KINDS.video.test(n)) return 'video';
    if (KINDS.audio.test(n)) return 'audio';
    if (KINDS.text.test(n)) return 'text';
    return 'file';
  }

  function size(b) {
    b = +b || 0;
    if (b < 1024) return b + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (b >= 100 ? Math.round(b) : b >= 10 ? b.toFixed(1) : b.toFixed(2)) + ' ' + u[i];
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function date(ms) {
    if (!ms) return '';
    var d = new Date(+ms);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // Natural compare: "file2" before "file10"; case-insensitive.
  function natural(a, b) {
    var x = String(a).toLowerCase(), y = String(b).toLowerCase();
    var re = /(\d+|\D+)/g, ax = x.match(re) || [], by = y.match(re) || [];
    for (var i = 0; i < Math.min(ax.length, by.length); i++) {
      var p = ax[i], q = by[i];
      if (p === q) continue;
      var pn = /^\d/.test(p), qn = /^\d/.test(q);
      if (pn && qn) { var d = (+p) - (+q); if (d) return d; if (p.length !== q.length) return p.length - q.length; continue; }
      return p < q ? -1 : 1;
    }
    return ax.length - by.length || (a < b ? -1 : a > b ? 1 : 0);
  }

  // Sorts and filters a listing. opts: sort name|size|date, desc, foldersFirst, hidden.
  function arrange(entries, opts) {
    opts = opts || {};
    var list = (entries || []).filter(function (e) { return opts.hidden || String(e.name).charAt(0) !== '.'; });
    var key = opts.sort || 'name', dir = opts.desc ? -1 : 1;
    list.sort(function (a, b) {
      if (opts.foldersFirst !== false && !!a.dir !== !!b.dir) return a.dir ? -1 : 1;
      var c = 0;
      if (key === 'size') c = (a.size || 0) - (b.size || 0);
      else if (key === 'date') c = (a.mtime || 0) - (b.mtime || 0);
      else if (key === 'type') c = natural(ext(a.name), ext(b.name));
      if (!c) return natural(a.name, b.name) * (key === 'name' ? dir : 1);
      return c * dir;
    });
    return list;
  }

  function ext(name) { var m = /\.([^.\/]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }

  // Can 7-Zip open it like a folder? (.ipk files are apps, but they are archives too.)
  function isArchive(name) { return KINDS.archive.test(String(name || '')) || KINDS.app.test(String(name || '')); }

  function join(a, b) {
    if (!a) return b;
    if (!b) return a;
    return a.replace(/\/+$/, '') + '/' + b.replace(/^\/+/, '');
  }
  function parent(p) {
    var s = String(p || '').replace(/\/+$/, '');
    var i = s.lastIndexOf('/');
    if (i <= 0) return s.charAt(0) === '/' ? '/' : '';
    return s.slice(0, i);
  }
  function base(p) {
    var s = String(p || '').replace(/\/+$/, '');
    return s.slice(s.lastIndexOf('/') + 1) || s;
  }
  // Name without the archive extension, for "extract to folder".
  function stem(name) {
    var n = String(name || '');
    var m = /^(.+?)\.(tar\.(gz|bz2|xz|zst|lzma|z)|[a-z0-9]{1,5})$/i.exec(n);
    return m ? m[1] : n;
  }

  // Breadcrumb parts for a location: [{label, path, inner}] from the place root down.
  function crumbs(loc, placeRoot, placeLabel) {
    var out = [], root = placeRoot || '/';
    var real = loc.arc ? loc.arc.file : loc.path;
    var rest = real === root ? '' : real.indexOf(root === '/' ? '/' : root + '/') === 0 ? real.slice(root === '/' ? 1 : root.length + 1) : real.slice(1);
    if (real.indexOf(root) !== 0) root = '/';
    out.push({ label: placeLabel || root, path: root });
    var cur = root;
    if (rest) rest.split('/').forEach(function (seg) { cur = join(cur, seg); out.push({ label: seg, path: cur }); });
    if (loc.arc && loc.arc.inner) {
      var acc = '';
      loc.arc.inner.split('/').forEach(function (seg) { acc = acc ? acc + '/' + seg : seg; out.push({ label: seg, path: loc.arc.file, inner: acc }); });
    }
    return out;
  }

  function locKey(loc) { return loc.net ? 'net:' + loc.net.id + ':' + (loc.net.path || '') : loc.arc ? loc.arc.file + '::' + (loc.arc.inner || '') : loc.path; }

  // Network paths: "/" separated for SMB ("Share/folder") and SFTP ("/home/me").
  function netJoin(dir, name) { return dir ? String(dir).replace(/\/+$/, '') + '/' + name : name; }
  function netParent(p) {
    var s = String(p || '').replace(/\/+$/, ''), i = s.lastIndexOf('/');
    return i < 0 ? '' : i === 0 ? '/' : s.slice(0, i);
  }
  function netCrumbs(server, p) {
    var out = [{ label: server.name || server.host, path: server.type === 'sftp' ? '/' : '' }];
    var s = String(p || ''), acc = server.type === 'sftp' ? '' : '';
    s.split('/').forEach(function (seg) {
      if (!seg) return;
      acc = server.type === 'sftp' ? acc + '/' + seg : (acc ? acc + '/' + seg : seg);
      out.push({ label: seg, path: acc });
    });
    return out;
  }

  // Keeps entries whose name contains every word of q (case-insensitive).
  function filterBy(list, q) {
    var words = String(q || '').toLowerCase().split(/\s+/).filter(function (w) { return w; });
    if (!words.length) return list;
    return list.filter(function (e) {
      var n = String(e.name).toLowerCase();
      for (var i = 0; i < words.length; i++) if (n.indexOf(words[i]) < 0) return false;
      return true;
    });
  }

  function ago(ms, now) {
    var d = Math.max(0, ((now || Date.now()) - ms) / 1000);
    if (d < 90) return 'just now';
    if (d < 3600) return Math.round(d / 60) + ' min ago';
    if (d < 86400) return Math.round(d / 3600) + ' h ago';
    if (d < 86400 * 30) return Math.round(d / 86400) + ' days ago';
    return date(ms).slice(0, 10);
  }

  var api = { kindOf: kindOf, size: size, date: date, natural: natural, arrange: arrange, join: join, parent: parent, base: base, stem: stem, ext: ext,
    isArchive: isArchive, filterBy: filterBy, ago: ago, crumbs: crumbs, locKey: locKey, netJoin: netJoin, netParent: netParent, netCrumbs: netCrumbs,
    KINDS: KINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(this);
