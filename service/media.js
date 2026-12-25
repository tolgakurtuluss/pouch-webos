// Media helpers for the Pouch service, kept small for TV memory:
// - the thumbnail that cameras and phones store inside a JPEG (EXIF), so the grid view never decodes full photos,
// - subtitles: SRT to WebVTT for the video player, with a fallback for Turkish (Windows-1254) and Latin-1 files.
// Plain ES5 for Node.js 0.10 (webOS 1) and later.
'use strict';
var fs = require('fs');

// Reads the first 128 KB of a JPEG and returns the embedded thumbnail (a small JPEG) or null.
function exifThumb(file, cb) {
  fs.open(file, 'r', function (err, fd) {
    if (err) return cb(null, null);
    var buf = new Buffer(131072);
    fs.read(fd, buf, 0, buf.length, 0, function (re, n) {
      fs.close(fd, function () {});
      if (re || n < 4) return cb(null, null);
      cb(null, findThumb(buf.slice(0, n)));
    });
  });
}

function findThumb(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  var i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xFF) return null;
    var marker = b[i + 1], len = b.readUInt16BE(i + 2);
    if (marker === 0xE1 && b.toString('ascii', i + 4, i + 8) === 'Exif') return tiffThumb(b, i + 10, len - 8);
    if (marker === 0xDA) return null;
    i += 2 + len;
  }
  return null;
}

function tiffThumb(b, start, size) {
  if (start + 8 > b.length) return null;
  var le = b.toString('ascii', start, start + 2) === 'II';
  function u16(o) { return le ? b.readUInt16LE(start + o) : b.readUInt16BE(start + o); }
  function u32(o) { return le ? b.readUInt32LE(start + o) : b.readUInt32BE(start + o); }
  try {
    var ifd0 = u32(4);
    var n0 = u16(ifd0);
    var ifd1 = u32(ifd0 + 2 + n0 * 12);
    if (!ifd1 || start + ifd1 + 2 > b.length) return null;
    var n1 = u16(ifd1), off = 0, len = 0;
    for (var k = 0; k < n1; k++) {
      var e = ifd1 + 2 + k * 12, tag = u16(e);
      if (tag === 0x0201) off = u32(e + 8);
      if (tag === 0x0202) len = u32(e + 8);
    }
    if (!off || !len || len > 65536 || start + off + len > b.length || off + len > size) return null;
    var t = b.slice(start + off, start + off + len);
    return t[0] === 0xFF && t[1] === 0xD8 ? t : null;
  } catch (e) { return null; }
}

// Windows-1254 (Turkish) bytes 0x80-0xFF that differ from Latin-1.
var CP1254 = { 0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030,
  0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153, 0x9F: 0x0178, 0xD0: 0x011E, 0xDD: 0x0130, 0xDE: 0x015E, 0xF0: 0x011F, 0xFD: 0x0131, 0xFE: 0x015F };

// Text from bytes: UTF-8 when it decodes cleanly, otherwise Windows-1254 (a superset of most Latin-1 subtitles).
function decodeText(buf) {
  var s = buf.toString('utf8');
  if (s.indexOf('\uFFFD') < 0) return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  var out = [];
  for (var i = 0; i < buf.length; i++) {
    var c = buf[i];
    out.push(String.fromCharCode(c >= 0x80 && CP1254[c] ? CP1254[c] : c));
  }
  return out.join('');
}

// SRT (or WebVTT) text to WebVTT.
function srtToVtt(text) {
  var t = String(text).replace(/\r\n?/g, '\n');
  if (/^WEBVTT/.test(t)) return t;
  t = t.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
  return 'WEBVTT\n\n' + t.replace(/^\s+/, '');
}

module.exports = { exifThumb: exifThumb, findThumb: findThumb, decodeText: decodeText, srtToVtt: srtToVtt };
