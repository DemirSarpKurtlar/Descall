'use strict';
// node electron/screenSources.selftest.cjs: the in-app screen picker opens at once
// (Dec 2026, "ekran paylaşımı geç açılıyor"). get-screen-sources answers the list without
// pictures when asked ({ thumbnails: false }: thumbnailSize 0x0, no window icons) and with
// pictures otherwise (older renderers, the refresh button); the preload passes the option;
// the renderer asks for the fast list and loads the pictures in the background.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, 'main.cjs'), 'utf8');
const at = main.indexOf("trustedHandle('get-screen-sources'");
assert.ok(at > 0, 'get-screen-sources handler');
const body = main.slice(at, main.indexOf('\n});', at));
assert.match(body, /async \(_e, opts\) =>/, 'the handler reads the option');
assert.match(body, /const withThumbs = !\(opts && typeof opts === 'object' && opts\.thumbnails === false\);/, 'default stays with pictures');
assert.match(body, /thumbnailSize: withThumbs \? \{ width: 320, height: 240 \} : \{ width: 0, height: 0 \}/, '0x0 skips the capture of every window');
assert.match(body, /fetchWindowIcons: withThumbs/, 'no icons in the fast list');

const preload = fs.readFileSync(path.join(__dirname, 'preload.cjs'), 'utf8');
assert.match(preload, /getScreenSources: \(opts\) => ipcRenderer\.invoke\('get-screen-sources', opts && typeof opts === 'object' \? \{ thumbnails: opts\.thumbnails !== false \} : undefined\)/, 'preload passes only the boolean');

const share = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'webrtcScreenShare.js'), 'utf8');
assert.match(share, /getScreenSources\(\{ thumbnails: false \}\)/, 'renderer asks for the fast list');
assert.match(share, /loadThumbnails: missing \? \(\) => window\.electronAPI\.getScreenSources\(\{ thumbnails: true \}\) : undefined/, 'pictures only when the list came without them');
assert.match(share, /onPicked\?\.\(sourceId\)/, 'the 12 s start budget starts at the pick');

console.log('screenSources.selftest: ok');
