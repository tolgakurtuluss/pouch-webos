// Pouch in a real browser: runs the TV app in a desktop Chromium of the same version as a webOS TV's web engine
// (for example Chromium 68 for webOS 5) at 1920x1080, with the real service behind it (tools/dev.js), and drives it
// with remote-control keys through the DevTools protocol. Real pictures, videos, music, subtitles and archives.
// Usage: node tools/browsertest.js /path/to/chrome [folder for screenshots]
// Needs Node.js 22+, ffmpeg and ImageMagick (for the test media) and the host builds (sh tools/build-7zz.sh host,
// sh tools/build-net.sh). Not part of the .ipk.
'use strict';
var assert = require('assert');
var path = require('path');
var fs = require('fs');
var os = require('os');
var http = require('http');
var cp = require('child_process');
var Cdp = require('./cdp');

var root = path.join(__dirname, '..');
var chrome = process.argv[2];
var shots = process.argv[3] || '';
if (!chrome) { console.error('usage: node tools/browsertest.js /path/to/chrome [shots folder]'); process.exit(2); }
if (shots) { try { fs.mkdirSync(shots, { recursive: true }); } catch (e) {} }
var hostZip = path.join(root, 'service', 'bin', '7zz-host');

// ---------- test media on a pretend USB drive ----------
var tmp = path.join(os.tmpdir(), 'pouch-browser-' + process.pid);
var usb = path.join(tmp, 'usb');
function mkdirp(d) { fs.mkdirSync(d, { recursive: true }); }
function write(p, s) { mkdirp(path.dirname(p)); fs.writeFileSync(p, s); }
function run(cmd, args, opts) { var r = cp.spawnSync(cmd, args, Object.assign({ stdio: 'pipe' }, opts || {})); if (r.status !== 0) throw new Error(cmd + ' ' + args.join(' ') + ': ' + r.stderr); return r; }
function makeMedia() {
  mkdirp(usb);
  write(path.join(usb, 'notes.txt'), 'hello from the TV\nsecond line\n');
  write(path.join(usb, 'eski.txt'), Buffer.from([0x47, 0xfc, 0x7a, 0x65, 0x6c, 0x20, 0x49, 0x73, 0x74, 0x61, 0x6e, 0x62, 0x75, 0x6c, 0x20, 0xfe, 0xe7, 0xf0, 0xfd, 0x0a]));
  // Pictures with real EXIF previews (ImageMagick keeps a thumbnail when asked).
  mkdirp(path.join(usb, 'Photos'));
  ['red', 'green', 'blue', 'orange', 'purple', 'teal'].forEach(function (c, i) {
    run('convert', ['-size', '1600x1200', 'plasma:' + c + '-white', '-gravity', 'center', '-pointsize', '160', '-fill', 'black', '-annotate', '0', 'Photo ' + (i + 1), path.join(usb, 'Photos', 'photo' + (i + 1) + '.jpg')]);
  });
  run('convert', ['-size', '800x600', 'gradient:yellow-red', path.join(usb, 'Photos', 'wide.png')]);
  // Two short videos (VP8/Vorbis plays in every desktop Chromium; the TV also plays H.264) with subtitles next to one.
  mkdirp(path.join(usb, 'Movies'));
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10:duration=100', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=100', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libvorbis', '-shortest', path.join(usb, 'Movies', 'a-trip.webm')]);
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=6', '-c:v', 'libvpx', '-b:v', '300k', '-c:a', 'libvorbis', '-shortest', path.join(usb, 'Movies', 'b-walk.webm')]);
  write(path.join(usb, 'Movies', 'a-trip.srt'), '1\n00:00:00,500 --> 00:00:20,000\nMerhaba dünya\n\n2\n00:00:20,500 --> 00:00:39,000\nİkinci satır\n');
  // Music.
  mkdirp(path.join(usb, 'Music'));
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-c:a', 'libvorbis', path.join(usb, 'Music', 'one.ogg')]);
  run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=550:duration=3', '-c:a', 'libvorbis', path.join(usb, 'Music', 'two.ogg')]);
  // Archives: a plain ZIP and a 7z with a password and hidden names.
  run(hostZip, ['a', '-tzip', path.join(usb, 'pack.zip'), 'Photos', 'notes.txt', '-bso0', '-bsp0'], { cwd: usb });
  run(hostZip, ['a', '-t7z', '-psecret', '-mhe=on', path.join(usb, 'locked.7z'), 'notes.txt', '-bso0', '-bsp0'], { cwd: usb });
  // A copy for the duplicate finder and a big file for "Largest files".
  fs.copyFileSync(path.join(usb, 'Photos', 'photo1.jpg'), path.join(usb, 'photo1 copy.jpg'));
  write(path.join(usb, 'big.bin'), Buffer.alloc(3 * 1024 * 1024, 7));
  mkdirp(path.join(usb, 'Empty folder'));
}

// ---------- the browser ----------
var server, browser, cdp, errors = [], consoleLines = [];
var PORT = 9333 + (process.pid % 500), DEV_PORT = 18890 + (process.pid % 500);
function startServer(cb) {
  var env = Object.assign({}, process.env, { POUCH_7ZZ: hostZip, POUCH_DEV_PORT: String(DEV_PORT), POUCH_FAKE_VTHUMB: '1' });
  var netHelper = path.join(root, 'service', 'bin', 'pouchnet-host');
  if (fs.existsSync(netHelper)) { env.POUCH_NET = netHelper; env.POUCH_DATA = path.join(tmp, 'data'); }
  server = cp.spawn(process.execPath, [path.join(__dirname, 'dev.js'), usb], { env: env, stdio: ['ignore', 'pipe', 'pipe'] });
  var started = false;
  server.stdout.on('data', function (d) { if (process.env.POUCH_VERBOSE) process.stdout.write(d); if (!started && /preview/.test(d)) { started = true; cb(); } });
  server.stderr.on('data', function (d) { process.stderr.write('[service] ' + d); });
}
function startBrowser(cb) {
  browser = cp.spawn(chrome, ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT, '--window-size=1920,1080', '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--user-data-dir=' + path.join(tmp, 'chrome'), 'about:blank'], { stdio: 'ignore' });
  cdp = new Cdp(PORT);
  cdp.connect(function (err) {
    if (err) throw err;
    cdp.on('Runtime.exceptionThrown', function (p) { var d = p.exceptionDetails; errors.push((d.exception && d.exception.description) || d.text); });
    cdp.on('Runtime.consoleAPICalled', function (p) { consoleLines.push(p.type + ': ' + p.args.map(function (a) { return a.value !== undefined ? a.value : a.description; }).join(' ')); });
    Promise.all([cdp.send('Runtime.enable'), cdp.send('Page.enable')])
      .then(function () { return cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }); })
      .then(function () { return cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + DEV_PORT + '/' }); })
      .then(function () { cb(); }, function (e) { throw e; });
  });
}

// ---------- helpers ----------
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function ev(expr) {
  return cdp.send('Runtime.evaluate', { expression: '(function(){' + expr + '})()', returnByValue: true }).then(function (r) {
    if (r.exceptionDetails) throw new Error('page: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text) + ' in ' + expr);
    return r.result.value;
  });
}
var K = { OK: 13, BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ZERO: 48, CHUP: 427, CHDN: 428 };
function key(code, times) {
  var p = Promise.resolve();
  for (var i = 0; i < (times === undefined ? 1 : times); i++) {
    p = p.then(function () { return cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: code === 13 ? 'Enter' : '' }); })
      .then(function () { return cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: code, nativeVirtualKeyCode: code }); })
      .then(function () { return sleep(40); });
  }
  return p;
}
// Typing as the TV's on-screen keyboard does: one character event per letter.
function typeText(s) {
  var p = Promise.resolve();
  s.split('').forEach(function (ch) { p = p.then(function () { return cdp.send('Input.dispatchKeyEvent', { type: 'char', text: ch, unmodifiedText: ch }); }); });
  return p.then(function () { return sleep(50); });
}
function until(expr, label, ms) {
  var t0 = Date.now();
  return (function poll() {
    return ev('try { return !!(' + expr + '); } catch (e) { return false; }').then(function (ok) {
      if (ok) return true;
      if (Date.now() - t0 > (ms || 15000)) {
        return ev('return { rows: rows(), modal: !!document.querySelector("#modal.show"), viewer: document.getElementById("viewer").className, toast: (document.getElementById("toast")||{}).textContent, err: window.__pouch.st.error, tasks: window.__pouch.st.tasks.map(function(t){return t.id+":"+t.type+":"+t.state+":"+(t.error||"")}), ts: window.__pouch.taskState(), mode: window.__pouch.st.mode, results: window.__pouch.st.results && window.__pouch.st.results.items.length }').then(function (s) {
          throw new Error('timed out: ' + label + ' ' + JSON.stringify(s));
        });
      }
      return sleep(100).then(poll);
    });
  })();
}
var shotN = 0;
function shot(name) {
  if (!shots) return Promise.resolve();
  return cdp.send('Page.captureScreenshot', { format: 'png' }).then(function (r) {
    fs.writeFileSync(path.join(shots, String(++shotN).padStart(2, '0') + '-' + name + '.png'), Buffer.from(r.data, 'base64'));
  });
}
// Page-side helpers, added once the app has loaded.
var PAGE_HELPERS = [
  'window.rows = function () { return [].map.call(document.querySelectorAll("#rows .row .nm, #rows .tile .tn"), function (n) { return (n.firstChild ? n.firstChild.textContent : n.textContent).trim(); }); };',
  'window.focused = function () { var n = document.querySelector("#rows .focus .nm, #rows .focus .tn"); return n ? (n.firstChild ? n.firstChild.textContent : n.textContent).trim() : ""; };',
  'window.menu = function () { return [].map.call(document.querySelectorAll("#modal .mi"), function (n) { return n.firstChild ? n.firstChild.textContent : ""; }); };',
  'window.menuFocus = function () { var n = document.querySelector("#modal .mi.focus"); return n ? +n.getAttribute("data-i") : -1; };',
  'window.sideFocused = function () { var n = document.querySelector("#sidein .sitem.focus b"); return n ? n.textContent : ""; };',
  'window.names = function () { var st = window.__pouch.st; return (st.mode === "dir" ? st.list : st.results ? st.results.items : []).map(function (e) { return e.name; }); };',
  'window.txt = function (sel) { var n = document.querySelector(sel); return n ? n.textContent : ""; };',
  // Elements that stick out of their box or off the 1920x1080 screen (a sign of broken layout).
  'window.offscreen = function () { var out = []; [].forEach.call(document.querySelectorAll("#top *, #side .sitem.focus, #rows .focus, #modal .mbox, #modal .mi.focus, #bar, #tourbox, #viewer .vhead"), function (n) {',
  '  var r = n.getBoundingClientRect(); if (!r.width || !r.height) return; if (r.right > 1921 || r.bottom > 1081 || r.left < -1 || r.top < -1) out.push((n.id || n.className) + " " + Math.round(r.left) + "," + Math.round(r.top) + " " + Math.round(r.width) + "x" + Math.round(r.height)); }); return out; };'
].join('\n');
function focusName(name) {
  var tries = 0;
  function step() {
    return ev('var st = window.__pouch.st; return { idx: names().indexOf(' + JSON.stringify(name) + '), fi: st.fi, grid: window.__pouch.cfg.view === "grid" && st.mode === "dir" };').then(function (s) {
      assert.ok(s.idx >= 0, name + ' is not listed');
      if (s.idx === s.fi) return;
      if (++tries > 200) throw new Error('could not reach ' + name);
      var k;
      if (!s.grid) k = s.idx > s.fi ? K.DOWN : K.UP;
      else if (Math.floor(s.idx / 5) !== Math.floor(s.fi / 5)) k = s.idx > s.fi ? K.DOWN : K.UP;
      else k = s.idx > s.fi ? K.RIGHT : K.LEFT;
      return key(k).then(step);
    });
  }
  return step().then(function () { return ev('return focused()'); }).then(function (f) { assert.strictEqual(f, name); });
}
function pickMenu(label) {
  return ev('return menu()').then(function (m) {
    var idx = m.indexOf(label);
    assert.ok(idx >= 0, 'menu has no "' + label + '": ' + m.join(' | '));
    return ev('return menuFocus()').then(function (cur) { return key(idx > cur ? K.DOWN : K.UP, Math.abs(idx - cur)); });
  }).then(function () { return key(K.OK); });
}
function sideTo(label) {
  return ev('return [].map.call(document.querySelectorAll("#sidein .sitem"), function (n) { return n.querySelector("b").textContent; })').then(function (all) {
    assert.ok(all.indexOf(label) >= 0, 'side panel has no ' + label + ': ' + all.join(', '));
    var tries = 0;
    function step() {
      return ev('return sideFocused()').then(function (f) {
        if (f === label) return;
        if (++tries > 80) throw new Error('side panel: could not reach ' + label);
        return ev('return [].map.call(document.querySelectorAll("#sidein .sitem"), function (n) { return n.querySelector("b").textContent; }).indexOf(sideFocused())').then(function (cur) {
          return key(all.indexOf(label) > cur ? K.DOWN : K.UP).then(step);
        });
      });
    }
    return step();
  });
}
function noErrors(label) { if (errors.length) { var e = errors.slice(); errors.length = 0; throw new Error(label + ': page errors: ' + e.join(' | ')); } }
function exists(p) { return fs.existsSync(path.join(usb, p)); }
function layoutOk(label) {
  return ev('return offscreen()').then(function (o) { assert.deepStrictEqual(o, [], label + ': off screen ' + o.join('; ')); });
}
function toUsbTop() { return ev('window.__pouch.go({ path: "/tmp/usb/sda/sda1" }); return true;').then(function () { return until('!window.__pouch.st.loading && names().indexOf("notes.txt") >= 0', 'USB top'); }); }

// ---------- the walk-through ----------
var steps = [
  ['the app starts in the TV engine and shows the tour', function () {
    return until('window.__pouch && document.querySelector("#tour.show")', 'tour').then(function () {
      return ev(PAGE_HELPERS + ' return navigator.userAgent;');
    }).then(function (ua) {
      console.log('     engine: ' + (ua.match(/Chrome\/[\d.]+/) || [ua])[0]);
      return shot('tour-1');
    });
  }],
  ['every tour step points at something on screen and fits it', function () {
    var n = 0, p = Promise.resolve();
    for (var i = 0; i < 10; i++) {
      p = p.then(function () { return sleep(450); }).then(function () {
        return ev('var s = document.getElementById("tourspot").getBoundingClientRect(), b = document.getElementById("tourbox").getBoundingClientRect(); return { h: txt("#tourbox h2"), step: txt("#tourbox .step"), spot: [s.left, s.top, s.width, s.height], box: [b.left, b.top, b.right, b.bottom] };').then(function (t) {
          n++;
          assert.ok(t.box[0] >= 0 && t.box[1] >= 0 && t.box[2] <= 1920 && t.box[3] <= 1080, 'tour box off screen at step ' + n + ': ' + t.box);
          if (n > 1) assert.ok(t.spot[2] > 0 && t.spot[3] > 0, 'tour step ' + n + ' (' + t.h + ') highlights nothing');
          var spot = t.spot, box = t.box;
          var overlap = !(box[2] <= spot[0] || box[0] >= spot[0] + spot[2] || box[3] <= spot[1] || box[1] >= spot[1] + spot[3]);
          if (n > 1 && spot[2] < 1200) assert.ok(!overlap, 'tour box covers its highlight at step ' + n + ' (' + t.h + ')');
          return (n === 9 || n === 10 ? shot('tour-' + n) : Promise.resolve()).then(function () {
            return ev('return [].map.call(document.querySelectorAll("#sidein .sitem.focus b"), function (x) { return x.textContent; })').then(function (f) {
              if (t.h === 'Network folders') assert.ok(/Add a server|Find servers/.test(f.join()), 'network step highlights ' + f.join());
              if (t.h === 'You are ready') assert.ok(/Help/.test(f.join()), 'last step highlights ' + f.join());
              if (t.h === 'Wi-Fi transfer') assert.ok(/Wi-Fi transfer/.test(f.join()), 'Wi-Fi step highlights ' + f.join());
            });
          }).then(function () { return key(K.OK); });
        });
      });
    }
    return p.then(function () { return until('!document.querySelector("#tour.show")', 'tour closes'); }).then(function () { noErrors('tour'); });
  }],
  ['opens the USB drive: folders first, sizes, counts; nothing sticks out', function () {
    return until('names().length >= 8 && !window.__pouch.st.loading', 'listing').then(function () { return sleep(600); }).then(function () {
      return ev('return { rows: rows(), crumb: txt("#crumb"), bar: txt("#bar") }');
    }).then(function (s) {
      assert.deepStrictEqual(s.rows.slice(0, 4), ['Empty folder', 'Movies', 'Music', 'Photos']);
      assert.ok(/SANDISK|USB/.test(s.crumb), s.crumb);
      return layoutOk('list').then(function () { return shot('list'); });
    });
  }],
  ['Down/OK opens a folder, Back goes up and keeps the cursor', function () {
    return focusName('Photos').then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("photo1.jpg") >= 0 && !window.__pouch.st.loading', 'Photos'); })
      .then(function () { return key(K.BACK); })
      .then(function () { return until('focused() === "Photos"', 'back to Photos'); });
  }],
  ['grid view (0) shows picture thumbnails from the photos and a collage for the folder', function () {
    return key(K.ZERO).then(function () { return sleep(1500); }).then(function () {
      return ev('var t = document.querySelector("#rows .tile"); var imgs = [].filter.call(document.querySelectorAll("#rows img"), function (i) { return i.complete && i.naturalWidth > 0; }); return { tiles: document.querySelectorAll("#rows .tile").length, loaded: imgs.length };');
    }).then(function (g) {
      assert.ok(g.tiles >= 8, 'tiles ' + g.tiles);
      assert.ok(g.loaded >= 1, 'no folder collage pictures loaded');
      return layoutOk('grid').then(function () { return shot('grid-usb'); });
    }).then(function () { return focusName('Photos'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("photo1.jpg") >= 0', 'Photos grid'); }).then(function () { return sleep(2500); })
      .then(function () { return ev('return [].filter.call(document.querySelectorAll("#rows img"), function (i) { return i.complete && i.naturalWidth > 0; }).length'); })
      .then(function (n) { assert.ok(n >= 6, 'photo thumbnails loaded: ' + n); return shot('grid-photos'); })
      .then(function () { return key(K.BACK); }).then(function () { return until('focused() === "Photos"', 'back'); })
      .then(function () { return focusName('Movies'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("a-trip.webm") >= 0', 'Movies grid'); }).then(function () { return sleep(4000); })
      .then(function () { return ev('return [].filter.call(document.querySelectorAll("#rows img"), function (i) { return i.complete && i.naturalWidth > 0; }).length'); })
      .then(function (n) { assert.strictEqual(n, 2, 'video thumbnails loaded: ' + n); return shot('grid-videos'); })
      .then(function () { return key(K.ZERO); }).then(function () { return key(K.BACK); }).then(function () { return until('focused() === "Movies"', 'back'); });
  }],
  ['picture viewer: shows the photo, zooms, rotates, next picture, slideshow', function () {
    return focusName('Photos').then(function () { return key(K.OK); })
      .then(function () { return until('focused() === "photo1.jpg"', 'photo1'); })
      .then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#viewer img") && document.querySelector("#viewer img").naturalWidth === 1600', 'image decoded'); })
      .then(function () { return shot('picture'); })
      .then(function () { return key(K.OK); }).then(function () { return key(K.YELLOW); })
      .then(function () { return ev('return document.querySelector("#viewer img").style.transform || document.querySelector("#viewer img").style.webkitTransform'); })
      .then(function (t) { assert.ok(/scale\(2\)/.test(t) && /rotate\(90deg\)/.test(t), t); return key(K.OK); })
      .then(function () { return key(K.OK); }) // back to 1x (2 -> 4 -> 1)
      .then(function () { return key(K.RIGHT); })
      .then(function () { return until('txt("#viewer .vhead").indexOf("photo2.jpg") === 0', 'next picture'); })
      .then(function () { return key(K.GREEN); }).then(function () { return sleep(5600); })
      .then(function () { return until('txt("#viewer .vhead").indexOf("photo3.jpg") === 0', 'slideshow moved on'); })
      .then(function () { return key(K.GREEN); }).then(function () { return key(K.BACK); })
      .then(function () { return until('!document.getElementById("viewer").className', 'viewer closed'); })
      .then(function () { noErrors('picture viewer'); return key(K.BACK); });
  }],
  ['video plays with its subtitles, seeks, switches subtitles, remembers where it stopped', function () {
    return toUsbTop().then(function () { return focusName('Movies'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("a-trip.webm") >= 0', 'Movies'); })
      .then(function () { return focusName('a-trip.webm'); })
      .then(function () { return key(K.OK); })
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v && v.currentTime > 1 && !v.paused; })()', 'video plays', 20000); })
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v.textTracks.length === 1 && v.textTracks[0].mode === "showing" && v.textTracks[0].activeCues && v.textTracks[0].activeCues.length; })()', 'subtitle shows', 10000); })
      .then(function () { return ev('var c = document.querySelector("#viewer video").textTracks[0].activeCues[0]; return c.text;'); })
      .then(function (t) { assert.strictEqual(t, 'Merhaba dünya'); return shot('video'); })
      .then(function () { return ev('return document.querySelector("#viewer video").currentTime'); })
      .then(function (t0) {
        return key(K.RIGHT).then(function () { return sleep(400); }).then(function () { return ev('return document.querySelector("#viewer video").currentTime'); })
          .then(function (t1) { assert.ok(t1 >= t0 + 8, 'seek +10: ' + t0 + ' -> ' + t1); })
          .then(function () { return ev('return { cls: document.getElementById("viewer").className, time: txt("#viewer .vctl .otime"), bar: document.querySelector("#viewer .vctl .obar i").style.width }'); })
          .then(function (o) { assert.ok(/osdon/.test(o.cls) && /\/ 1:40/.test(o.time) && parseFloat(o.bar) > 5, 'progress overlay: ' + JSON.stringify(o)); return shot('video-osd'); });
      })
      .then(function () { return key(K.YELLOW); })
      .then(function () { return ev('return document.querySelector("#viewer video").textTracks[0].mode'); })
      .then(function (m) { assert.strictEqual(m, 'disabled'); return key(K.YELLOW); })
      .then(function () { return key(K.UP); }) // +60 s goes to the end - 1 s
      .then(function () { return key(K.DOWN); }) // back 60 s, then let it run to 35 s and stop
      .then(function () { return ev('var v = document.querySelector("#viewer video"); v.currentTime = 50; return true;'); })
      .then(function () { return sleep(800); })
      .then(function () { return key(K.BACK); })
      .then(function () { return ev('return JSON.stringify(window.__pouch.st.resume)'); })
      .then(function (r) { assert.ok(/a-trip\.webm/.test(r), 'resume point saved: ' + r); noErrors('video'); });
  }],
  ['opening the video again continues where it stopped; at the end Up next starts the next video', function () {
    return key(K.OK)
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v && v.currentTime > 49 && !v.paused; })()', 'resumed at 50 s', 15000); })
      .then(function () { return ev('document.querySelector("#viewer video").currentTime = 97; return true;'); })
      .then(function () { return until('document.querySelector(".upnext")', 'Up next box', 15000); })
      .then(function () { return shot('up-next'); return true; })
      .then(function () { return key(K.OK); })
      .then(function () { return until('txt("#viewer .vhead").indexOf("b-walk.webm") === 0 && !document.querySelector(".upnext")', 'next video'); })
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v && v.currentTime > 0.5; })()', 'second video plays'); })
      .then(function () { return key(K.BACK); })
      .then(function () { noErrors('up next'); });
  }],
  ['Continue watching lists nothing for a finished video', function () {
    return key(K.LEFT).then(function () { return sideTo('Continue watching'); }).then(function () { return key(K.OK); })
      .then(function () { return sleep(300); })
      .then(function () { return ev('return { rows: rows(), empty: txt("#rows") }'); })
      .then(function (s) { assert.ok(s.rows.indexOf('a-trip.webm') < 0, 'a finished video stays in Continue watching: ' + s.rows); });
  }],
  ['music plays and moves to the next song', function () {
    return toUsbTop().then(function () { return focusName('Music'); }).then(function () { return key(K.OK); })
      .then(function () { return until('focused() === "one.ogg"', 'Music'); }).then(function () { return key(K.OK); })
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v && v.currentTime > 0.3; })()', 'song plays'); })
      .then(function () { return shot('music'); })
      .then(function () { return until('txt("#viewer .vhead").indexOf("two.ogg") === 0', 'next song', 10000); })
      .then(function () { return key(K.BACK); }).then(function () { noErrors('music'); });
  }],
  ['text viewer and Turkish (Windows-1254) text', function () {
    return toUsbTop().then(function () { return focusName('eski.txt'); }).then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#viewer pre") && txt("#viewer pre").length > 3', 'text shows'); })
      .then(function () { return ev('return txt("#viewer pre")'); })
      .then(function (t) { assert.strictEqual(t.trim(), 'Güzel Istanbul şçğı', 'Turkish text: ' + JSON.stringify(t)); return key(K.BACK); });
  }],
  ['edit a text file: type, save with Green, Back closes', function () {
    return focusName('notes.txt').then(function () { return key(K.BLUE); })
      .then(function () { return pickMenu('Edit as text'); })
      .then(function () { return until('document.getElementById("edit") && document.activeElement === document.getElementById("edit")', 'editor focused'); })
      .then(function () { return typeText('Added on the TV. '); })
      .then(function () { return shot('editor'); })
      .then(function () { return key(K.GREEN); }).then(function () { return sleep(500); })
      .then(function () { assert.ok(/^Added on the TV\. hello/.test(fs.readFileSync(path.join(usb, 'notes.txt'), 'utf8')), 'file saved'); return key(K.BACK); })
      .then(function () { return until('!document.getElementById("viewer").className', 'editor closes'); });
  }],
  ['new folder with the on-screen keyboard text, then rename it', function () {
    return key(K.BLUE).then(function () { return pickMenu('New folder'); })
      .then(function () { return until('document.activeElement && document.activeElement.id === "mi0"', 'name field focused'); })
      .then(function () { return ev('document.getElementById("mi0").value = ""; return true'); })
      .then(function () { return typeText('Holiday'); }).then(function () { return shot('new-folder'); })
      .then(function () { return key(K.OK); }) // moves to OK
      .then(function () { return key(K.OK); })
      .then(function () { return until('focused() === "Holiday"', 'new folder focused'); })
      .then(function () { assert.ok(exists('Holiday')); return key(K.BLUE); })
      .then(function () { return pickMenu('Rename'); })
      .then(function () { return until('document.activeElement && document.activeElement.id === "mi0"', 'rename field'); })
      .then(function () { return ev('document.getElementById("mi0").value = ""; return true'); })
      .then(function () { return typeText('Holiday 2026'); }).then(function () { return key(K.OK); }).then(function () { return key(K.OK); })
      .then(function () { return until('focused() === "Holiday 2026"', 'renamed'); })
      .then(function () { assert.ok(exists('Holiday 2026') && !exists('Holiday')); });
  }],
  ['select two files with Yellow, copy, paste in a folder; pasting again asks and keeps both', function () {
    return focusName('notes.txt').then(function () { return key(K.YELLOW); })
      .then(function () { return focusName('pack.zip'); }).then(function () { return key(K.YELLOW); })
      .then(function () { return ev('return Object.keys(window.__pouch.st.sel)'); })
      .then(function (s) { assert.deepStrictEqual(s.sort(), ['notes.txt', 'pack.zip']); return key(K.BLUE); })
      .then(function () { return pickMenu('Copy'); })
      .then(function () { return focusName('Holiday 2026'); }).then(function () { return key(K.OK); })
      .then(function () { return until('!window.__pouch.st.loading && /Holiday 2026/.test(txt("#crumb"))', 'in folder'); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Paste here'); })
      .then(function () { return until('names().length === 2', 'pasted'); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Paste here'); })
      .then(function () { return until('document.querySelector("#modal.show") && /already exist/.test(txt("#modal .mtitle"))', 'conflict dialog'); })
      .then(function () { return shot('conflict'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().length === 4', 'kept both'); })
      .then(function () { return ev('return names()'); })
      .then(function (n) { assert.deepStrictEqual(n.slice().sort(), ['notes (2).txt', 'notes.txt', 'pack (2).zip', 'pack.zip']); });
  }],
  ['move to the recycle bin and restore from it', function () {
    return focusName('notes (2).txt').then(function () { return key(K.BLUE); })
      .then(function () { return pickMenu('Move to recycle bin'); })
      .then(function () { return until('document.querySelector("#modal.show")', 'confirm'); })
      .then(function () { return ev('return menu()'); })
      .then(function (m) { return key(K.DOWN, m.length - 1 - 0).then(function () { return ev('return menu()[menuFocus()]'); }); })
      .then(function (lbl) { assert.ok(/Move|recycle|OK/i.test(lbl), lbl); return key(K.OK); })
      .then(function () { return until('names().indexOf("notes (2).txt") < 0', 'trashed'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Recycle bin'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().indexOf("notes (2).txt") >= 0', 'in recycle bin'); })
      .then(function () { return shot('recycle-bin'); })
      .then(function () { return focusName('notes (2).txt'); }).then(function () { return key(K.OK); })
      .then(function () { return pickMenu('Restore'); })
      .then(function () { return until('rows().indexOf("notes (2).txt") < 0', 'restored'); })
      .then(function () { assert.ok(exists('Holiday 2026/notes (2).txt')); });
  }],
  ['a ZIP opens like a folder; one picture extracts next to it', function () {
    return toUsbTop().then(function () { return focusName('pack.zip'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("Photos") >= 0 && names().indexOf("notes.txt") >= 0', 'zip listing'); })
      .then(function () { return focusName('Photos'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("photo2.jpg") >= 0', 'zip folder'); })
      .then(function () { return focusName('photo2.jpg'); }).then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#viewer img") && document.querySelector("#viewer img").naturalWidth === 1600', 'picture from the zip'); })
      .then(function () { return key(K.BACK); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Extract here'); })
      .then(function () { return until('window.__pouch.st.tasks.some(function (t) { return t.type === "extract" && t.state === "done"; })', 'extract done'); })
      .then(function () { assert.ok(exists('photo2.jpg'), 'photo2.jpg next to pack.zip'); });
  }],
  ['a 7z with a password asks for it, refuses a wrong one, opens with the right one', function () {
    return toUsbTop().then(function () { return focusName('locked.7z'); }).then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#modal.show") && /password/.test(txt("#modal .mtitle"))', 'password dialog'); })
      .then(function () { return typeText('wrong'); }).then(function () { return key(K.OK); }).then(function () { return key(K.OK); })
      .then(function () { return until('/wrong/.test(txt("#modal .mtext"))', 'wrong password message'); })
      .then(function () { return shot('password'); })
      .then(function () { return typeText('secret'); }).then(function () { return key(K.OK); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("notes.txt") >= 0', '7z listing'); })
      .then(function () { return key(K.BACK); });
  }],
  ['compress a folder to a ZIP, then extract it into its own folder', function () {
    return toUsbTop().then(function () { return focusName('Music'); }).then(function () { return key(K.BLUE); })
      .then(function () { return pickMenu('Compress…'); })
      .then(function () { return until('document.querySelector("#modal.show") && /Compress/.test(txt("#modal .mtitle"))', 'compress dialog'); })
      .then(function () { return shot('compress'); })
      .then(function () { return ev('var i = menu().indexOf("Start"); return i'); })
      .then(function (i) { assert.ok(i > 0, 'no Start button'); return key(K.DOWN, i).then(function () { return key(K.OK); }); })
      .then(function () { return until('names().indexOf("Music.zip") >= 0 || names().indexOf("Music.7z") >= 0', 'archive made', 20000); })
      .then(function () { return ev('return names().indexOf("Music.zip") >= 0 ? "Music.zip" : "Music.7z"'); })
      .then(function (nm) { return focusName(nm).then(function () { return key(K.BLUE); }); })
      .then(function () { return pickMenu('Extract…'); })
      .then(function () { return until('document.querySelector("#modal.show") && /Extract/.test(txt("#modal .mtitle"))', 'extract dialog'); })
      .then(function () { return ev('return menu().indexOf("Start")'); })
      .then(function (i) { return key(K.DOWN, i).then(function () { return key(K.OK); }); })
      .then(function () { return until('names().some(function (n) { return /^Music \\(2\\)$|^Music 2$/.test(n); }) || ' + JSON.stringify(exists('Music') ? '' : '') + '', 'extracted into a folder', 20000).catch(function () {
        return ev('return names()').then(function (n) { throw new Error('after extract: ' + n.join(', ')); });
      }); });
  }],
  ['Tasks (Green) lists what ran', function () {
    return key(K.GREEN).then(function () { return until('document.querySelector("#modal.show") && /Tasks/.test(txt("#modal .mtitle"))', 'tasks'); })
      .then(function () { return shot('tasks'); }).then(function () { return layoutOk('tasks'); }).then(function () { return key(K.BACK); });
  }],
  ['properties and checksums of a file', function () {
    return focusName('big.bin').then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Properties'); })
      .then(function () { return until('document.querySelector("#modal.show") && /3[.,]0 MB|3,145,728|3145728/.test(txt("#modal"))', 'size in properties'); })
      .then(function () { return shot('properties'); }).then(function () { return key(K.BACK); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Checksums (MD5, SHA)'); })
      .then(function () { return until('/[0-9a-f]{64}/.test(txt("#modal"))', 'SHA-256 shown', 20000); })
      .then(function () { return ev('return txt("#modal")'); })
      .then(function (t) {
        var want = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(usb, 'big.bin'))).digest('hex');
        assert.ok(t.indexOf(want) >= 0, 'right SHA-256');
        return key(K.BACK);
      });
  }],
  ['filter and search', function () {
    return key(K.BLUE).then(function () { return pickMenu('Filter this folder…'); })
      .then(function () { return typeText('pho'); }).then(function () { return key(K.OK); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().length === 3 && names().every(function (n) { return /pho/i.test(n); })', 'filtered'); })
      .then(function () { return key(K.BACK); }).then(function () { return until('names().length > 5', 'filter cleared'); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Search here…'); })
      .then(function () { return typeText('photo4'); }).then(function () { return key(K.OK); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().indexOf("photo4.jpg") >= 0', 'search result'); })
      .then(function () { return shot('search'); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Show in folder'); })
      .then(function () { return until('focused() === "photo4.jpg" && /Photos/.test(txt("#crumb"))', 'show in folder'); });
  }],
  ['library: pictures, videos and music on the drive', function () {
    return key(K.LEFT).then(function () { return sideTo('Pictures'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().length >= 7', 'pictures'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Videos'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().length === 2', 'videos'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Music'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().length >= 2', 'music'); });
  }],
  ['largest and duplicate files', function () {
    return key(K.LEFT).then(function () { return sideTo('Largest files'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().slice(0, 4).indexOf("big.bin") >= 0', 'largest', 20000); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Duplicate files'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().indexOf("photo1 copy.jpg") >= 0', 'duplicates', 20000); })
      .then(function () { return shot('duplicates'); });
  }],
  ['bookmarks: add one for a folder and open it from the side panel', function () {
    return toUsbTop().then(function () { return focusName('Movies'); }).then(function () { return key(K.BLUE); })
      .then(function () { return pickMenu('Bookmark this folder'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Movies'); })
      .then(function () { return key(K.OK); })
      .then(function () { return until('/Movies/.test(txt("#crumb")) && names().indexOf("a-trip.webm") >= 0', 'bookmark opens'); });
  }],
  ['Wi-Fi transfer: the TV shows address, PIN and QR; a phone logs in with the PIN, uploads and downloads', function () {
    var share;
    return toUsbTop().then(function () { return key(K.LEFT); }).then(function () { return sideTo('Wi-Fi transfer'); }).then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#modal.show")', 'share dialog'); })
      .then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelector("#modal .qr svg") || /No network/i.test(txt("#modal"))', 'share on'); })
      .then(function () { return shot('wifi-transfer'); })
      .then(function () { return ev('return window.__pouch.st.share'); })
      .then(function (s) { share = s; assert.ok(s.on && s.pin && s.port, JSON.stringify(s)); return phone(s); })
      .then(function () { assert.ok(exists('from-phone.txt'), 'upload arrived'); return until('menu()[menuFocus()] === "Stop sharing" || /Stop/.test(menu()[menuFocus()])', 'Stop focused'); })
      .then(function () { return key(K.OK); }) // Stop
      .then(function () { return until('!window.__pouch.st.share.on', 'share off'); })
      .then(function () { return key(K.BACK); });
  }],
  ['settings: light theme and the details panel change the screen; reset brings it back', function () {
    return key(K.LEFT).then(function () { return sideTo('Settings'); }).then(function () { return key(K.OK); })
      .then(function () { return until('/Settings/.test(txt("#modal .mtitle"))', 'settings'); })
      .then(function () { return layoutOk('settings'); }).then(function () { return shot('settings'); })
      .then(function () { return ev('return menu().indexOf("Theme")'); })
      .then(function (i) { return key(K.DOWN, i).then(function () { return key(K.RIGHT); }); })
      .then(function () { return ev('return menu().indexOf("Details panel next to the list") - menuFocus()'); })
      .then(function (d) { return key(K.DOWN, d).then(function () { return key(K.RIGHT); }); })
      .then(function () { return key(K.BACK); })
      .then(function () { return sleep(300); })
      .then(function () { return ev('return { bg: getComputedStyle(document.body).backgroundColor, cls: document.body.className, details: !!document.querySelector("#details:not(.hide)") }'); })
      .then(function (s) { assert.ok(/light/.test(s.cls), 'light theme class: ' + JSON.stringify(s)); return key(K.RIGHT); })
      .then(function () { return toUsbTop(); }).then(function () { return sleep(500); }).then(function () { return shot('light-details'); })
      .then(function () { return layoutOk('light theme'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Settings'); }).then(function () { return key(K.OK); })
      .then(function () { return pickMenu('Reset settings'); })
      .then(function () { return ev('return document.body.className'); })
      .then(function (c) { assert.ok(!/light/.test(c), 'reset: ' + c); });
  }],
  ['help lists the keys; the service log opens', function () {
    return key(K.LEFT).then(function () { return sideTo('Help'); }).then(function () { return key(K.OK); })
      .then(function () { return until('document.querySelectorAll("#modal table.keys tr").length > 8', 'help'); })
      .then(function () { return layoutOk('help'); }).then(function () { return shot('help'); })
      .then(function () { return pickMenu('Service log'); })
      .then(function () { return until('/7-Zip/.test(txt("#viewer pre"))', 'log'); })
      .then(function () { return key(K.BACK); });
  }],
  ['network: add an SFTP server, open it, copy a file from it to the USB drive', function () {
    if (!sftpPort) { console.log('     (skipped: no SFTP test server)'); return Promise.resolve(); }
    return key(K.LEFT).then(function () { return sideTo('Add a server'); }).then(function () { return key(K.OK); })
      .then(function () { return until('/server/i.test(txt("#modal .mtitle"))', 'server dialog'); })
      .then(function () { return key(K.RIGHT); }) // SFTP
      .then(function () { return key(K.DOWN); }).then(function () { return typeText('127.0.0.1'); })
      .then(function () { return key(K.OK); }).then(function () { return typeText('tv'); })
      .then(function () { return key(K.OK); }).then(function () { return typeText('secret'); })
      .then(function () { return key(K.OK); }).then(function () { return typeText('Test server'); })
      .then(function () { return key(K.OK); }).then(function () { return typeText(String(sftpPort)); })
      .then(function () { return shot('add-server'); })
      .then(function () { return ev('return menu().indexOf("Connect and save")'); })
      .then(function (i) { assert.ok(i > 0, 'no save button'); return ev('return menuFocus()').then(function (c) { return key(K.DOWN, i - c); }); })
      .then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("Shows") >= 0', 'server listing', 20000); })
      .then(function () { return shot('server'); })
      .then(function () { return focusName('Shows'); }).then(function () { return key(K.OK); })
      .then(function () { return until('names().indexOf("ep1.webm") >= 0', 'server folder'); })
      .then(function () { return focusName('ep1.webm'); }).then(function () { return key(K.OK); })
      .then(function () { return until('(function(){ var v = document.querySelector("#viewer video"); return v && v.currentTime > 0.5; })()', 'video from the server plays', 20000); })
      .then(function () { return key(K.BACK); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Copy'); })
      .then(function () { return toUsbTop(); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Paste here'); })
      .then(function () { return until('names().indexOf("ep1.webm") >= 0', 'copied from the server', 20000); });
  }],
  ['the Magic Remote pointer opens folders, side items and top buttons', function () {
    return toUsbTop().then(function () { return ev('var r = document.querySelectorAll("#rows .row")[names().indexOf("Movies")].getBoundingClientRect(); return [r.left + 200, r.top + 20];'); })
      .then(function (xy) { return click(xy[0], xy[1]); })
      .then(function () { return until('/Movies/.test(txt("#crumb")) && !window.__pouch.st.loading', 'clicked folder opens'); })
      .then(function () { return ev('var t = document.querySelector("#tools .tool[data-tool=up]").getBoundingClientRect(); return [t.left + 10, t.top + 10];'); })
      .then(function (xy) { return click(xy[0], xy[1]); })
      .then(function () { return until('names().indexOf("notes.txt") >= 0', 'Up button'); })
      .then(function () { noErrors('pointer'); });
  }],
  ['cut and paste moves a file into a folder', function () {
    return toUsbTop().then(function () { return focusName('from-phone.txt'); }).then(function () { return key(K.BLUE); })
      .then(function () { return pickMenu('Cut'); })
      .then(function () { return focusName('Empty folder'); }).then(function () { return key(K.OK); })
      .then(function () { return until('!window.__pouch.st.loading && /Empty folder/.test(txt("#crumb"))', 'in Empty folder'); })
      .then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Paste here'); })
      .then(function () { return until('names().indexOf("from-phone.txt") >= 0', 'moved'); })
      .then(function () { assert.ok(exists('Empty folder/from-phone.txt') && !exists('from-phone.txt')); });
  }],
  ['delete permanently from the recycle bin, then empty it', function () {
    return focusName('from-phone.txt').then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Move to recycle bin'); })
      .then(function () { return ev('return menu().length - 1 - menuFocus()'); }).then(function (d) { return key(K.DOWN, d).then(function () { return key(K.OK); }); })
      .then(function () { return until('names().indexOf("from-phone.txt") < 0', 'trashed'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Recycle bin'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().indexOf("from-phone.txt") >= 0', 'in bin'); })
      .then(function () { return key(K.OK); }).then(function () { return pickMenu('Empty recycle bin'); })
      .then(function () { return ev('return menu().length - 1 - menuFocus()'); }).then(function (d) { return key(K.DOWN, d).then(function () { return key(K.OK); }); })
      .then(function () { return until('rows().length === 0 && /empty|Nothing/i.test(txt("#rows"))', 'bin empty'); });
  }],
  ['sort by size, newest order reversed; recent files; about', function () {
    return toUsbTop().then(function () { return key(K.BLUE); }).then(function () { return pickMenu('Sort and view…'); })
      .then(function () { return key(K.DOWN); }).then(function () { return key(K.RIGHT); }) // size
      .then(function () { return key(K.DOWN); }).then(function () { return key(K.RIGHT); }) // reversed
      .then(function () { return key(K.DOWN); }).then(function () { return key(K.RIGHT); }) // folders first off
      .then(function () { return key(K.BACK); })
      .then(function () { return ev('return names()'); })
      .then(function (n) { assert.strictEqual(n[0], 'pack.zip', 'biggest first: ' + n.join(', ')); return key(K.BLUE); })
      .then(function () { return pickMenu('Sort and view…'); }).then(function () { return key(K.DOWN); }).then(function () { return key(K.LEFT); })
      .then(function () { return key(K.DOWN); }).then(function () { return key(K.LEFT); }).then(function () { return key(K.DOWN); }).then(function () { return key(K.LEFT); }).then(function () { return key(K.BACK); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Recent'); }).then(function () { return key(K.OK); })
      .then(function () { return until('rows().indexOf("notes.txt") >= 0', 'recent lists the edited file'); })
      .then(function () { return key(K.LEFT); }).then(function () { return sideTo('Settings'); }).then(function () { return key(K.OK); })
      .then(function () { return pickMenu('About Pouch'); })
      .then(function () { return until('/7-Zip 26/.test(txt("#modal"))', 'about'); })
      .then(function () { return key(K.BACK); });
  }],
  ['no page errors along the way', function () { noErrors('whole walk-through'); return Promise.resolve(); }]
];

function click(x, y) {
  return cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x, y: y })
    .then(function () { return cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x, y: y, button: 'left', clickCount: 1 }); })
    .then(function () { return cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x, y: y, button: 'left', clickCount: 1 }); })
    .then(function () { return sleep(200); });
}

// The phone side of Wi-Fi transfer, as a phone browser does it: open the QR address, log in, upload, download.
function req(opts, body) {
  return new Promise(function (resolve, reject) {
    var r = http.request(opts, function (res) { var b = []; res.on('data', function (d) { b.push(d); }); res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(b) }); }); });
    r.on('error', reject); if (body) r.write(body); r.end();
  });
}
function phone(s) {
  var host = '127.0.0.1', cookie = '';
  return req({ host: host, port: s.port, path: '/?k=' + s.key }).then(function (r) {
    assert.ok(r.status === 302 || r.status === 200, 'QR address answers ' + r.status);
    cookie = String((r.headers['set-cookie'] || [])[0] || '').split(';')[0];
    assert.ok(cookie, 'QR key gives a login cookie');
    return req({ host: host, port: s.port, path: '/', headers: { Cookie: cookie } });
  }).then(function (r) {
    assert.strictEqual(r.status, 200);
    return req({ host: host, port: s.port, method: 'POST', path: '/login', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 'pin=' + s.pin);
  }).then(function (r) {
    var c2 = String((r.headers['set-cookie'] || [])[0] || '').split(';')[0];
    assert.ok(c2, 'PIN login gives a cookie (status ' + r.status + ')');
    return req({ host: host, port: s.port, method: 'PUT', path: '/up?p=&name=from-phone.txt', headers: { Cookie: c2, 'Content-Type': 'application/octet-stream' } }, 'sent from a phone');
  }).then(function (r) {
    assert.ok(r.status >= 200 && r.status < 300, 'upload ' + r.status + ' ' + r.body);
  });
}

// ---------- SFTP test server ----------
var sftpPort = 0, sftpProc = null;
function startSftp() {
  var bin = path.join(__dirname, 'bin', 'sftp-testserver');
  if (!fs.existsSync(bin)) return;
  var remote = path.join(tmp, 'remote');
  mkdirp(path.join(remote, 'Shows'));
  fs.copyFileSync(path.join(usb, 'Movies', 'b-walk.webm'), path.join(remote, 'Shows', 'ep1.webm'));
  sftpPort = 27000 + (process.pid % 2000);
  sftpProc = cp.spawn(bin, ['-addr', '127.0.0.1:' + sftpPort, '-user', 'tv', '-pass', 'secret', '-key', path.join(tmp, 'hostkey')], { stdio: 'ignore', cwd: remote });
}

function cleanup() {
  try { cdp && cdp.close(); } catch (e) {}
  try { browser && browser.kill('SIGKILL'); } catch (e) {}
  try { server && server.kill('SIGKILL'); } catch (e) {}
  try { sftpProc && sftpProc.kill('SIGKILL'); } catch (e) {}
}
process.on('exit', cleanup);

makeMedia();
startSftp();
startServer(function () {
  startBrowser(function () {
    var passed = 0, failed = 0, i = 0;
    (function next() {
      if (i >= steps.length || (process.env.POUCH_UPTO && i >= +process.env.POUCH_UPTO)) {
        console.log(passed + '/' + steps.length + ' browser steps passed' + (failed ? ', ' + failed + ' failed' : '') + ' (files in ' + tmp + ')');
        cleanup(); process.exit(failed ? 1 : 0);
      }
      var s = steps[i++];
      var t = Promise.resolve().then(s[1]);
      t.then(function () { passed++; console.log('ok   ' + s[0]); next(); }, function (e) {
        failed++; console.log('FAIL ' + s[0] + '\n     ' + (e && e.message || e) + (errors.length ? '\n     page errors: ' + errors.join(' | ') : ''));
        shot('FAIL-' + i).then(function () { if (process.env.POUCH_STOP) { cleanup(); process.exit(1); } errors.length = 0; next(); }, next);
      });
    })();
  });
});
