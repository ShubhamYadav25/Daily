/* Daily offline shell.
   Registered from index.html as './sw.js' — a blob: URL registration is
   rejected by browsers (scriptURL scheme must be http: or https:), which
   is why the previous inline attempt never activated and offline reloads
   failed at the navigation step before any cached script could run.

   Strategy: navigations are network-first with the cached index as the
   offline fallback; same-origin assets are cache-first; cross-origin CDN
   responses are runtime-cached (the page bootstrap additionally stores
   the core scripts in CACHE_LIB, which must survive shell upgrades). */
'use strict';

var CACHE_SHELL = 'daily-shell-v17';
var CACHE_LIB = 'daily-offline-v12';
var KEEP = [CACHE_SHELL, CACHE_LIB];

var PRECACHE = [
    './index.html',
    './daily-icon.png',
    './vendor/qrcode.js',
    './vendor/react.production.min.js',
    './vendor/react-dom.production.min.js',
    './vendor/babel.min.js',
    './vendor/lucide.min.js',
    './vendor/diff.min.js',
    './vendor/katex/katex.min.js',
    './vendor/katex/katex.min.css',
    './vendor/fonts/fonts.css',
    './vendor/jsonrepair.min.js',
    './vendor/json5.min.js',
    './vendor/jsonlint.js',
    './vendor/jsQR.js',
    './vendor/quagga.min.js',
    './vendor/zxing.min.js',
    './vendor/xml-formatter.min.js',
    './vendor/js-yaml.min.js',
    './vendor/sql-formatter.min.js',
    './src/core/code-highlight.js',
    './src/core/sync-engine.js',
    './src/core/ics.js',
    './src/core/pill-select.js',
    './src/core/voice-commands.js?v=3',
    './src/editors/pdf-editor.js',
    './src/editors/pdf-editor.css',
    './src/editors/pdf-unlock-worker.js',
    './src/editors/image-editor.js?v=pro4',
    './src/editors/image-editor.css?v=pro4',
    './src/tools/developer-tools.js',
    './src/tools/case-string-utilities.js',
    './src/tools/hr-tools.js?v=1',
    './src/tools/personal-tools.js?v=1',
    './src/tools/color-tools.js',
    './src/tools/color-tools.css',
    './src/tools/typography-tools.js',
    './src/tools/typography-tools.css',
    './src/tools/layout-tools.js',
    './src/tools/layout-tools.css',
    './src/tools/effects-tools.js',
    './src/tools/effects-tools.css',
    './src/tools/assets-tools.js',
    './src/tools/assets-tools.css',
    './src/tools/design-system.js',
    './src/tools/design-system.css',
    './src/tools/file-sharing.js',
    './src/tools/file-sharing.css',
    './src/tools/file-sharing-worker.js',
    './src/tools/invite-qr.js',
    './src/tools/invite-qr.css'
];

self.addEventListener('install', function (e) {
    e.waitUntil(
        caches.open(CACHE_SHELL).then(function (cache) {
            /* Best-effort: one missing asset must not sink the whole shell. */
            return Promise.allSettled(PRECACHE.map(function (url) { return cache.add(url); }));
        }).then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.filter(function (k) { return KEEP.indexOf(k) === -1; })
                .map(function (k) { return caches.delete(k); }));
        }).then(function () { return self.clients.claim(); })
    );
});

function putShell(request, response) {
    var copy = response.clone();
    caches.open(CACHE_SHELL).then(function (cache) { return cache.put(request, copy); }).catch(function () { });
}

self.addEventListener('fetch', function (e) {
    var request = e.request;
    if (request.method !== 'GET') return;
    var url;
    try { url = new URL(request.url); } catch (_) { return; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.pathname === '/file-sharing-config' || url.pathname.indexOf('/api/') === 0) return;

    if (request.mode === 'navigate') {
        e.respondWith(
            fetch(request).then(function (res) {
                if (res && res.ok) putShell(request, res);
                return res;
            }).catch(function () {
                return caches.match(request).then(function (hit) {
                    return hit || caches.match('./index.html').then(function (x) { return x || Response.error(); });
                });
            })
        );
        return;
    }

    /* Cross-origin (data APIs, lazy CDN libs): network-first so values
       stay fresh online, with the cached copy as the offline fallback.
       Cache-first here would pin weather/quote/holiday JSON forever. */
    if (url.origin !== self.location.origin) {
        e.respondWith(
            fetch(request).then(function (res) {
                if (res && res.ok) putShell(request, res);
                return res;
            }).catch(function () {
                return caches.match(request).then(function (x) { return x || Response.error(); });
            })
        );
        return;
    }

    e.respondWith(
        caches.match(request).then(function (hit) {
            if (hit) return hit;
            return fetch(request).then(function (res) {
                if (res && res.ok) putShell(request, res);
                return res;
            }).catch(function () {
                return caches.match(request).then(function (x) { return x || Response.error(); });
            });
        })
    );
});
