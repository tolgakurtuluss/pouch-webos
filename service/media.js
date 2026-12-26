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
// Windows-1251 (Cyrillic) bytes 0x80-0xBF; 0xC0-0xFF are А..я (U+0410..U+044F).
var CP1251_LOW = [0x0402, 0x0403, 0x201A, 0x0453, 0x201E, 0x2026, 0x2020, 0x2021, 0x20AC, 0x2030, 0x0409, 0x2039, 0x040A, 0x040C, 0x040B, 0x040F,
  0x0452, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0xFFFD, 0x2122, 0x0459, 0x203A, 0x045A, 0x045C, 0x045B, 0x045F,
  0x00A0, 0x040E, 0x045E, 0x0408, 0x00A4, 0x0490, 0x00A6, 0x00A7, 0x0401, 0x00A9, 0x0404, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x0407,
  0x00B0, 0x00B1, 0x0406, 0x0456, 0x0491, 0x00B5, 0x00B6, 0x00B7, 0x0451, 0x2116, 0x0454, 0x00BB, 0x0458, 0x0405, 0x0455, 0x0457];

function utf16(buf, be) {
  var out = [];
  for (var i = 2; i + 1 < buf.length; i += 2) out.push(String.fromCharCode(be ? (buf[i] << 8) | buf[i + 1] : buf[i] | (buf[i + 1] << 8)));
  return out.join('');
}

// Which 8-bit code page text is in: Cyrillic (Windows-1251) when most letters are high bytes, else Turkish/Western.
function guessCodePage(buf) {
  var high = 0, ascii = 0, n = Math.min(buf.length, 65536);
  for (var i = 0; i < n; i++) {
    var c = buf[i];
    if (c >= 0xC0) high++;
    else if ((c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A)) ascii++;
  }
  return high >= 6 && high > ascii * 2 ? 1251 : 1254;
}

// Text from bytes: UTF-16 (with its byte-order mark), UTF-8 when it decodes cleanly, otherwise Windows-1251
// (Cyrillic) or Windows-1254 (Turkish, a superset of most Latin-1 text), whichever fits.
function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) return utf16(buf, false);
  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) return utf16(buf, true);
  var s = buf.toString('utf8');
  if (s.indexOf('\uFFFD') < 0) return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  var cp = guessCodePage(buf), out = [];
  for (var i = 0; i < buf.length; i++) {
    var c = buf[i], u = c;
    if (cp === 1251 && c >= 0xC0) u = 0x0410 + (c - 0xC0);
    else if (cp === 1251 && c >= 0x80) u = CP1251_LOW[c - 0x80];
    else if (c >= 0x80 && CP1254[c]) u = CP1254[c];
    out.push(String.fromCharCode(u));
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

// ASS/SSA times are H:MM:SS.cc.
function assTime(t) {
  var m = /^\s*(\d+):(\d\d):(\d\d)[.,](\d+)\s*$/.exec(t);
  if (!m) return null;
  var ms = Math.round(+('0.' + m[4]) * 1000);
  return ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + ms;
}
function vttTime(ms) {
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  return pad(Math.floor(ms / 3600000), 2) + ':' + pad(Math.floor(ms / 60000) % 60, 2) + ':' + pad(Math.floor(ms / 1000) % 60, 2) + '.' + pad(ms % 1000, 3);
}

// ASS/SSA (Advanced SubStation Alpha) to WebVTT: dialogue lines with their times, styling tags removed.
function assToVtt(text) {
  var lines = String(text).replace(/\r\n?/g, '\n').split('\n'), inEvents = false, format = null, cues = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (/^\s*\[/.test(line)) { inEvents = /^\s*\[events\]/i.test(line); continue; }
    if (!inEvents) continue;
    var m = /^\s*(Format|Dialogue)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    if (/^format$/i.test(m[1])) { format = m[2].split(',').map(function (f) { return f.trim().toLowerCase(); }); continue; }
    var fields = format || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    var parts = m[2].split(','), textAt = fields.indexOf('text');
    if (textAt < 0 || parts.length < fields.length) continue;
    var rec = {};
    for (var k = 0; k < textAt; k++) rec[fields[k]] = parts[k];
    var body = parts.slice(textAt).join(',');
    var start = assTime(rec.start), end = assTime(rec.end);
    if (start === null || end === null || end <= start) continue;
    body = body.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ').replace(/[<>]/g, function (c) { return c === '<' ? '&lt;' : '&gt;'; }).trim();
    if (!body) continue;
    cues.push({ start: start, end: end, text: body });
  }
  cues.sort(function (a, b) { return a.start - b.start; });
  return 'WEBVTT\n\n' + cues.map(function (c) { return vttTime(c.start) + ' --> ' + vttTime(c.end) + '\n' + c.text + '\n'; }).join('\n');
}

// Any supported subtitle file (by its name) to WebVTT.
function toVtt(name, buf) {
  var text = decodeText(buf);
  return /\.(ass|ssa)$/i.test(name) ? assToVtt(text) : srtToVtt(text);
}

module.exports = { exifThumb: exifThumb, findThumb: findThumb, decodeText: decodeText, srtToVtt: srtToVtt, assToVtt: assToVtt, toVtt: toVtt };
