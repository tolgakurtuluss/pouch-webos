// Local file server for the Pouch viewers: the app shows pictures, text, video and music through
// http://127.0.0.1:<port>/f?p=<path>&t=<token>. It listens on 127.0.0.1 only and needs the token,
// which changes every time the service starts. Byte ranges are supported so video can seek.
// Plain ES5 for Node.js 0.12 (webOS 3) and later.
'use strict';
var http = require('http');
var fs = require('fs');
var path = require('path');
var url = require('url');
var crypto = require('crypto');
var media = require('./media');

var TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo', ts: 'video/mp2t', m2ts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wma: 'audio/x-ms-wma',
  pdf: 'application/pdf'
};

function typeOf(p) {
  var ext = path.extname(p).slice(1).toLowerCase();
  return TYPES[ext] || 'text/plain; charset=utf-8';
}

function FileServer(opts) {
  opts = opts || {};
  this.log = opts.log || function () {};
  this.token = crypto.randomBytes(12).toString('hex');
  this.port = 0;
  this.server = null;
  this.allow = opts.allow || function () { return true; };
  this.videoThumb = opts.videoThumb || null;
}

FileServer.prototype.start = function (cb) {
  var self = this;
  if (this.server) return cb(null, this.port);
  if (this.waiting) return this.waiting.push(cb);
  this.waiting = [cb];
  var srv = http.createServer(function (req, res) { self._handle(req, res); });
  srv.on('error', function (e) { self.log('file server: ' + e.message); });
  srv.listen(0, '127.0.0.1', function () {
    self.server = srv;
    self.port = srv.address().port;
    self.log('file server on 127.0.0.1:' + self.port);
    var w = self.waiting; self.waiting = null;
    w.forEach(function (f) { f(null, self.port); });
  });
};

FileServer.prototype.stop = function () {
  if (this.server) { try { this.server.close(); } catch (e) {} this.server = null; this.port = 0; }
};

FileServer.prototype.urlFor = function (p, kind) {
  return 'http://127.0.0.1:' + this.port + '/' + (kind || 'f') + '?t=' + this.token + '&p=' + encodeURIComponent(p);
};
// Base address for the app to build thumbnail and file links itself (it appends &p=...).
FileServer.prototype.base = function (kind) {
  return 'http://127.0.0.1:' + this.port + '/' + (kind || 'f') + '?t=' + this.token;
};

FileServer.prototype._handle = function (req, res) {
  var u = url.parse(req.url, true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'Range'); res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD'); res.statusCode = 204; return res.end(); }
  if (['/f', '/t', '/v'].indexOf(u.pathname) < 0 || u.query.t !== this.token) { res.statusCode = 403; return res.end('forbidden'); }
  var p = String(u.query.p || '');
  if (p.charAt(0) !== '/' || !this.allow(p)) { res.statusCode = 403; return res.end('forbidden'); }
  // /t: the small thumbnail stored inside a JPEG. Pictures without one (PNG, screenshots, pictures from chat apps)
  // are sent whole up to THUMB_FULL bytes, which the TV decodes quickly; bigger ones get 404 (the app shows an icon).
  if (u.pathname === '/t') {
    // Videos: a frame from webOS's own video thumbnailer, where the TV lets Pouch use it.
    if (/\.(mp4|m4v|mkv|webm|avi|mov|ts|m2ts|mts|mpg|mpeg|wmv|flv|3gp)$/i.test(p)) {
      if (!this.videoThumb) { res.statusCode = 404; return res.end(); }
      return this.videoThumb(p, function (err, jpg) {
        if (err || !jpg) { res.statusCode = 404; return res.end(); }
        sendFile(req, res, { query: {} }, jpg, 'image/jpeg');
      });
    }
    return media.exifThumb(p, function (e, thumb) {
      if (thumb) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Content-Length', thumb.length);
        return res.end(thumb);
      }
      fs.stat(p, function (se, st) {
        if (se || !st.isFile() || st.size > THUMB_FULL || !/^image\//.test(typeOf(p))) { res.statusCode = 404; return res.end(); }
        sendFile(req, res, u, p);
      });
    });
  }
  // /v: subtitles as WebVTT for the video player's <track>.
  if (u.pathname === '/v') {
    return fs.stat(p, function (e, st) {
      if (e || !st.isFile() || st.size > 4 * 1024 * 1024) { res.statusCode = 404; return res.end(); }
      fs.readFile(p, function (re, buf) {
        if (re) { res.statusCode = 404; return res.end(); }
        var out = new Buffer(media.toVtt(p, buf), 'utf8');
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.setHeader('Content-Length', out.length);
        res.end(out);
      });
    });
  }
  sendFile(req, res, u, p);
};
var THUMB_FULL = 3 * 1024 * 1024;

// A file with byte ranges (players seek with them).
function sendFile(req, res, u, p, type) {
  fs.stat(p, function (err, st) {
    if (err || !st.isFile()) { res.statusCode = 404; return res.end('not found'); }
    var size = st.size, start = 0, end = size - 1;
    var range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', type || typeOf(p));
    if (range && size > 0) {
      if (range[1] === '' && range[2] !== '') { start = Math.max(0, size - +range[2]); }
      else { start = +range[1] || 0; if (range[2] !== '') end = Math.min(size - 1, +range[2]); }
      if (start > end || start >= size) { res.statusCode = 416; res.setHeader('Content-Range', 'bytes */' + size); return res.end(); }
      res.statusCode = 206;
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    }
    // n=<bytes>: only the start of the file (the text viewer), without a Range header and its CORS preflight.
    var limit = +u.query.n;
    if (!range && limit > 0 && limit < size) end = limit - 1;
    // enc=1 (the text viewer): the text as UTF-8, whatever it was saved in (UTF-16, Turkish or Cyrillic Windows code pages).
    if (u.query.enc === '1' && !range) return sendText(res, p, end + 1 < size ? end + 1 : size, end + 1 < size);
    res.setHeader('Content-Length', size ? end - start + 1 : 0);
    if (req.method === 'HEAD' || !size) return res.end();
    var rs = fs.createReadStream(p, { start: start, end: end });
    rs.on('error', function () { try { res.end(); } catch (e) {} });
    req.on('close', function () { try { rs.destroy(); } catch (e) {} });
    rs.pipe(res);
  });
}

function sendText(res, p, n, cut) {
  fs.open(p, 'r', function (oe, fd) {
    if (oe) { res.statusCode = 404; return res.end('not found'); }
    var buf = new Buffer(n);
    fs.read(fd, buf, 0, n, 0, function (re, got) {
      fs.close(fd, function () {});
      if (re) { res.statusCode = 500; return res.end(); }
      buf = buf.slice(0, got);
      // A cut in the middle of a UTF-8 character would make clean UTF-8 look like an old code page.
      if (cut) { var k = buf.length - 1, back = 0; while (k >= 0 && back < 3 && (buf[k] & 0xC0) === 0x80) { k--; back++; } if (k >= 0 && buf[k] >= 0xC0) buf = buf.slice(0, k); }
      var out = new Buffer(media.decodeText(buf), 'utf8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Length', out.length);
      res.end(out);
    });
  });
}

module.exports = { FileServer: FileServer, typeOf: typeOf };
