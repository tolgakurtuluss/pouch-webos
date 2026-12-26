// Source checks run before every build:
// - every script the TV runs parses as ES5 (webOS 3: Chromium 38 and Node.js 0.12),
// - app, service, package.json and CHANGELOG agree on the version,
// - app ID and service ID match everywhere.
'use strict';
var fs = require('fs');
var path = require('path');
var acorn = require('acorn');

var root = path.join(__dirname, '..');
var errors = [];
function read(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }

var es5 = ['app/app.js', 'app/core.js', 'app/strings.js', 'service/index.js', 'service/sevenzip.js', 'service/fsops.js', 'service/archives.js', 'service/tasks.js', 'service/fileserver.js', 'service/trash.js', 'service/media.js', 'service/share.js', 'service/netfs.js'];
es5.forEach(function (f) {
  try { acorn.parse(read(f), { ecmaVersion: 5, sourceType: 'script' }); } catch (e) { errors.push(f + ': not ES5 (' + e.message + ')'); }
});

// The bundled QR code library and the Wi-Fi transfer page scripts must parse as ES5 too.
try { acorn.parse(read('app/lib/qrcode.js'), { ecmaVersion: 5 }); } catch (e) { errors.push('app/lib/qrcode.js: not ES5 (' + e.message + ')'); }
require(path.join(root, 'service/share.js'))._pages.forEach(function (html, i) {
  var m = /<script>([\s\S]*?)<\/script>/.exec(html);
  try { acorn.parse(m[1], { ecmaVersion: 5 }); } catch (e) { errors.push('Wi-Fi transfer page ' + i + ': not ES5 (' + e.message + ')'); }
});

// APIs that ES5 parsing does not catch but Node.js 0.12 / Chromium 38 lack.
var banned = [/\bObject\.assign\b/, /\bArray\.from\b/, /\.includes\(/, /\.startsWith\(/, /\.endsWith\(/, /\bfetch\(/, /\.padStart\(/, /\bnew Map\b/, /\bnew Set\b/,
  /\bBuffer\.from\b/, /\bBuffer\.alloc\b/, /\bPromise\b/, /\.find\(/, /\.findIndex\(/, /\bfs\.copyFile/, /\bfs\.rm\(/, /recursive:/, /\.repeat\(/];
es5.forEach(function (f) {
  var src = read(f), comments = [];
  acorn.parse(src, { ecmaVersion: 5, onComment: function (b, t, start, end) { comments.push([start, end]); } });
  for (var i = comments.length - 1; i >= 0; i--) src = src.slice(0, comments[i][0]) + src.slice(comments[i][1]);
  banned.forEach(function (re) { if (re.test(src)) errors.push(f + ': uses ' + re + ' (missing on webOS 3)'); });
});

var app = JSON.parse(read('app/appinfo.json'));
var svcPkg = JSON.parse(read('service/package.json'));
var svcJson = JSON.parse(read('service/services.json'));
var pkg = JSON.parse(read('package.json'));
var appJsVer = (/var VERSION = '([^']+)'/.exec(read('app/app.js')) || [])[1];
var svcVer = (/var VERSION = '([^']+)'/.exec(read('service/index.js')) || [])[1];
var changelog = (/^## \[?([0-9.]+)/m.exec(read('CHANGELOG.md')) || [])[1];
[['service/package.json', svcPkg.version], ['package.json', pkg.version], ['app/app.js VERSION', appJsVer], ['service/index.js VERSION', svcVer], ['CHANGELOG.md newest entry', changelog]].forEach(function (p) {
  if (p[1] !== app.version) errors.push(p[0] + ' has version ' + p[1] + ', appinfo.json has ' + app.version);
});
var svcId = app.id + '.service';
if (svcPkg.name !== svcId) errors.push('service/package.json name must be ' + svcId);
if (svcJson.id !== svcId || svcJson.services[0].name !== svcId) errors.push('service/services.json must use ' + svcId);
if (read('service/index.js').indexOf("new Service('" + svcId + "')") < 0) errors.push('service/index.js must register ' + svcId);
// webos-service registers "info" and "quit" itself and keeps its own handler if a service registers them again.
if (/\.register\(\s*['"](info|quit)['"]/.test(read('service/index.js'))) errors.push('service/index.js must not register "info" or "quit" (webos-service built-ins)');
if (read('app/app.js').indexOf("luna://" + svcId + "/") < 0) errors.push('app/app.js must call luna://' + svcId + '/');

if (errors.length) { console.error('check failed:\n - ' + errors.join('\n - ')); process.exit(1); }
console.log('check ok: ' + es5.length + ' ES5 files, version ' + app.version);
