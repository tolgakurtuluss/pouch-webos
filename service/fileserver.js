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
  // /t: the small thumbnail stored inside a JPEG, or 404 (the app then shows an icon).
  if (u.pathname === '/t') {
    return media.exifThumb(p, function (e, thumb) {
      if (!thumb) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Length', thumb.length);
      res.end(thumb);
    });
  }
  // /v: subtitles as WebVTT for the video player's <track>.
  if (u.pathname === '/v') {
    return fs.stat(p, function (e, st) {
      if (e || !st.isFile() || st.size > 4 * 1024 * 1024) { res.statusCode = 404; return res.end(); }
      fs.readFile(p, function (re, buf) {
        if (re) { res.statusCode = 404; return res.end(); }
        var out = new Buffer(media.srtToVtt(media.decodeText(buf)), 'utf8');
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.setHeader('Content-Length', out.length);
        res.end(out);
      });
    });
  }
  fs.stat(p, function (err, st) {
    if (err || !st.isFile()) { res.statusCode = 404; return res.end('not found'); }
    var size = st.size, start = 0, end = size - 1;
    var range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', typeOf(p));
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
    res.setHeader('Content-Length', size ? end - start + 1 : 0);
    if (req.method === 'HEAD' || !size) return res.end();
    var rs = fs.createReadStream(p, { start: start, end: end });
    rs.on('error', function () { try { res.end(); } catch (e) {} });
    req.on('close', function () { try { rs.destroy(); } catch (e) {} });
    rs.pipe(res);
  });
};

module.exports = { FileServer: FileServer, typeOf: typeOf };
