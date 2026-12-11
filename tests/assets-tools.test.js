const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'assets-tools.js'), 'utf8');

function loadApi() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyAssetsTools;
}

function helpers() {
    return loadApi().helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── SVG optimiser ────────────────────────────────────────────── */

test('optimizeSvg strips comments, metadata and editor attributes', () => {
    const h = helpers();
    const input = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!-- Exported from a design tool -->',
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="24" height="24" viewBox="0 0 24 24" fill="none" inkscape:label="arrow" data-name="arrow-right">',
        '<metadata>Created with an editor</metadata>',
        '<title>Arrow</title>',
        '<path d="M5 12h14.0000"/>',
        '</svg>'
    ].join('\n');
    const result = h.optimizeSvg(input);
    assert.ok(result.afterBytes < result.beforeBytes);
    assert.ok(result.savedPercent > 0);
    assert.equal(result.removed.comments, 1);
    assert.equal(result.removed.metadata, 3); // xml decl + metadata + title
    assert.equal(result.removed.editorAttributes, 3); // xmlns:inkscape, inkscape:label, data-name
    assert.ok(!result.svg.includes('<!--'));
    assert.ok(!result.svg.includes('<metadata'));
    assert.ok(!result.svg.includes('<title>'));
    assert.ok(!result.svg.includes('inkscape'));
    assert.ok(!result.svg.includes('data-name'));
    assert.ok(result.svg.startsWith('<svg'));
    assert.ok(result.svg.includes('M5 12h14'));
});

test('optimizeSvg honours options and rounds numbers to the precision', () => {
    const h = helpers();
    const input = '<svg viewBox="0 0 24.6 24">\n  <path d="M1.4 2.6"/>\n</svg>';
    const kept = h.optimizeSvg(input, { precision: 0, removeComments: false });
    assert.ok(kept.svg.includes('25'));
    assert.ok(kept.svg.includes('M1 3'));
    const precise = h.optimizeSvg('<svg viewBox="0 0 24.6 24"><path d="M1.4 2.6"/></svg>', { precision: 3 });
    assert.ok(precise.svg.includes('24.6'));
    assert.ok(precise.svg.includes('M1.4 2.6'));
    // Whitespace between tags collapses regardless.
    assert.ok(kept.svg.includes('><path'));
    assert.equal(h.optimizeSvg('').afterBytes, 0);
});

test('extractSvgColors lists unique colours in encounter order', () => {
    const h = helpers();
    const svg = '<svg><path fill="#F00" stroke="rgb(0, 128, 255)"/><circle fill="#00ff00"/><path stroke="currentColor"/></svg>';
    assert.deepEqual(plain(h.extractSvgColors(svg)), ['#ff0000', '#00ff00', '#0080ff', 'currentColor']);
    assert.deepEqual(plain(h.extractSvgColors('<svg><path d="M0 0"/></svg>')), []);
});

test('recolorSvg replaces hex, rgb() and currentColor', () => {
    const h = helpers();
    const svg = '<svg fill="#FF0000"><path stroke="rgb(0, 0, 255)" stroke-width="2"/><circle stroke="currentColor"/></svg>';
    const out = h.recolorSvg(svg, '#00FF00');
    assert.ok(!out.includes('#FF0000'));
    assert.ok(!out.includes('rgb('));
    assert.ok(!out.includes('currentColor'));
    assert.equal(out.split('#00ff00').length - 1, 3);
    assert.equal(h.normalizeHex('junk', '#123456'), '#123456');
});

/* ── Compression metadata ─────────────────────────────────────── */

test('formatBytes, format mimes and output names', () => {
    const h = helpers();
    assert.equal(h.formatBytes(500), '500 B');
    assert.equal(h.formatBytes(1023), '1023 B');
    assert.equal(h.formatBytes(1024), '1 KB');
    assert.equal(h.formatBytes(1536), '1.5 KB');
    assert.equal(h.formatBytes(1048576), '1 MB');
    assert.equal(h.formatBytes(2621440), '2.5 MB');
    assert.equal(h.mimeForFormat('jpg'), 'image/jpeg');
    assert.equal(h.mimeForFormat('jpeg'), 'image/jpeg');
    assert.equal(h.mimeForFormat('webp'), 'image/webp');
    assert.equal(h.mimeForFormat('avif'), 'image/avif');
    assert.equal(h.mimeForFormat('png'), 'image/png');
    assert.equal(h.extensionForFormat('jpeg'), 'jpg');
    assert.equal(h.outputFileName('photo.PNG', 'webp'), 'photo.webp');
    assert.equal(h.outputFileName('archive.tar.gz', 'jpeg'), 'archive.tar.jpg');
    assert.equal(h.outputFileName('noext', 'png'), 'noext.png');
    assert.equal(h.savingsPercent(1000, 250), 75);
    assert.equal(h.savingsPercent(1000, 1200), -20);
    assert.equal(h.savingsPercent(0, 100), 0);
});

/* ── Background removal ───────────────────────────────────────── */

function syntheticPhoto() {
    const width = 10;
    const height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
        data[i * 4] = 255; data[i * 4 + 1] = 255; data[i * 4 + 2] = 255; data[i * 4 + 3] = 255;
    }
    for (let y = 4; y <= 6; y += 1) {
        for (let x = 4; x <= 6; x += 1) {
            const idx = (y * width + x) * 4;
            data[idx] = 255; data[idx + 1] = 0; data[idx + 2] = 0;
        }
    }
    return { data, width, height };
}

test('sampleEdgeColor averages the corners, ignoring transparency', () => {
    const h = helpers();
    const photo = syntheticPhoto();
    assert.deepEqual(plain(h.sampleEdgeColor(photo.data, photo.width, photo.height)),
        { r: 255, g: 255, b: 255 });
});

test('removeBackground flood-fills the backdrop and preserves the subject', () => {
    const h = helpers();
    const photo = syntheticPhoto();
    const result = h.removeBackground(photo.data, photo.width, photo.height, 42);
    const alphaAt = (x, y) => result.data[(y * photo.width + x) * 4 + 3];
    assert.equal(alphaAt(0, 0), 0);
    assert.equal(alphaAt(9, 9), 0);
    assert.equal(alphaAt(0, 5), 0);
    assert.equal(alphaAt(5, 5), 255);
    assert.equal(alphaAt(4, 5), 255);
    // The subject's own colour is untouched.
    const centre = (5 * photo.width + 5) * 4;
    assert.deepEqual([result.data[centre], result.data[centre + 1], result.data[centre + 2]], [255, 0, 0]);
    // Input is not mutated.
    assert.equal(photo.data[3], 255);
});

test('removeBackground with a huge tolerance removes everything', () => {
    const h = helpers();
    const photo = syntheticPhoto();
    const result = h.removeBackground(photo.data, photo.width, photo.height, 400);
    assert.equal(result.data[(5 * photo.width + 5) * 4 + 3], 0);
    const empty = h.removeBackground(new Uint8ClampedArray(0), 0, 0, 42);
    assert.equal(empty.width, 0);
    assert.equal(empty.data.length, 0);
});

/* ── Icons ────────────────────────────────────────────────────── */

test('lucideSlug and prettyIconLabel convert naming schemes', () => {
    const h = helpers();
    assert.equal(h.lucideSlug('ArrowRight'), 'arrow-right');
    assert.equal(h.lucideSlug('ALargeSmall'), 'a-large-small');
    assert.equal(h.lucideSlug('Grid2x2'), 'grid-2x-2');
    assert.equal(h.prettyIconLabel('arrow-right'), 'Arrow Right');
    assert.equal(h.prettyIconLabel('heading-1'), 'Heading 1');
});

test('parseRemoteIconFiles filters, dedupes and sorts a CDN file list', () => {
    const h = helpers();
    const files = [
        { name: '/24/outline/heart.svg' },
        { name: '/24/outline/academic-cap.svg' },
        { name: '/24/outline/heart.svg' },
        { name: '/24/outline/README.md' },
        { name: '/24/solid/heart.svg' },
        { name: '/20/solid/star.svg' },
        '/24/outline/nested/deep.svg'
    ];
    const parsed = h.parseRemoteIconFiles(files, {
        prefix: '24/outline/', set: 'heroicons', urlBase: 'https://cdn.example/24/outline/'
    });
    assert.deepEqual(plain(parsed.map(e => e.name)), ['academic-cap', 'heart']);
    assert.equal(parsed[0].label, 'Academic Cap');
    assert.equal(parsed[0].url, 'https://cdn.example/24/outline/academic-cap.svg');
    assert.equal(parsed[0].set, 'heroicons');
    assert.deepEqual(plain(h.parseRemoteIconFiles(null, {})), []);
});

test('searchIcons matches tokens across sets and filters by set', () => {
    const h = helpers();
    const index = [
        { set: 'lucide', name: 'arrow-right', label: 'Arrow Right' },
        { set: 'lucide', name: 'arrow-left', label: 'Arrow Left' },
        { set: 'heroicons', name: 'arrow-long-right', label: 'Arrow Long Right' },
        { set: 'phosphor', name: 'heart', label: 'Heart' }
    ];
    assert.deepEqual(plain(h.searchIcons(index, 'arrow', 'all').map(e => e.name)),
        ['arrow-left', 'arrow-right', 'arrow-long-right']);
    // Every token must appear somewhere in the entry (name or label).
    assert.deepEqual(plain(h.searchIcons(index, 'arrow right', 'all').map(e => e.name)),
        ['arrow-right', 'arrow-long-right']);
    assert.deepEqual(plain(h.searchIcons(index, 'arrow', 'heroicons').map(e => e.name)),
        ['arrow-long-right']);
    assert.equal(h.searchIcons(index, '', 'all').length, 4);
    assert.deepEqual(plain(h.searchIcons(index, 'zzz', 'all')), []);
});

test('lucideSvgString builds a coloured, sized standalone SVG', () => {
    const h = helpers();
    const node = ['arrow-right', {}, [['path', { d: 'M5 12h14' }], ['path', { d: 'm12 5 7 7-7 7' }]]];
    const svg = h.lucideSvgString(node, { size: 32, color: '#ff0000', strokeWidth: 1.5 });
    assert.ok(svg.startsWith('<svg '));
    assert.ok(svg.includes('width="32"'));
    assert.ok(svg.includes('height="32"'));
    assert.ok(svg.includes('viewBox="0 0 24 24"'));
    assert.ok(svg.includes('stroke="#ff0000"'));
    assert.ok(svg.includes('stroke-width="1.5"'));
    assert.ok(svg.includes('<path d="M5 12h14"/>'));
    assert.ok(!svg.includes('currentColor'));
});

test('applyIconColor recolours and resizes fetched SVGs', () => {
    const h = helpers();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none"><path stroke="currentColor" stroke-width="1.5" d="M4 4h16"/></svg>';
    const out = h.applyIconColor(svg, '#00ff00', 20, null);
    assert.ok(out.includes('width="20"'));
    assert.ok(out.includes('height="20"'));
    assert.ok(out.includes('stroke="#00ff00"'));
    assert.ok(!out.includes('currentColor'));
    const noStroke = h.applyIconColor('<svg viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>', '#123456', 48, 2);
    assert.ok(noStroke.includes('width="48"'));
    assert.ok(noStroke.includes('fill="#123456"'));
});

test('svgToReact emits a valid component with camelCase attributes', () => {
    const h = helpers();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" d="M5 12h14"></path></svg>';
    const component = h.svgToReact(svg, 'Arrow Right');
    assert.ok(component.startsWith('export function ArrowRightIcon(props) {'));
    assert.ok(component.includes('strokeWidth="2"'));
    assert.ok(component.includes('<path strokeLinecap="round" d="M5 12h14" />'));
    assert.ok(component.includes('{...props}'));
    assert.ok(!component.includes('stroke-width'));
    assert.ok(!component.includes('xmlns'));
    assert.equal(h.svgToReact('junk', 'X'), '');
    const empty = h.svgToReact('<svg viewBox="0 0 24 24"></svg>', 'Box');
    assert.ok(empty.includes('<svg viewBox="0 0 24 24" {...props} />'));
});

/* ── Favicon ──────────────────────────────────────────────────── */

test('buildIco writes a standards-shaped ICO container', () => {
    const h = helpers();
    const ico = h.buildIco([
        { size: 32, data: new Uint8Array([4, 5]) },
        { size: 16, data: new Uint8Array([1, 2, 3]) }
    ]);
    assert.equal(ico.length, 6 + 32 + 3 + 2);
    const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
    assert.equal(view.getUint16(0, true), 0); // reserved
    assert.equal(view.getUint16(2, true), 1); // type: icon
    assert.equal(view.getUint16(4, true), 2); // count
    // Entries are sorted ascending by size regardless of input order.
    assert.equal(ico[6], 16);
    assert.equal(ico[7], 16);
    assert.equal(view.getUint16(6 + 4, true), 1); // planes
    assert.equal(view.getUint16(6 + 6, true), 32); // bit count
    assert.equal(view.getUint32(6 + 8, true), 3); // bytes in resource
    assert.equal(view.getUint32(6 + 12, true), 38); // offset after header
    assert.equal(ico[38], 1);
    assert.equal(ico[39], 2);
    assert.equal(ico[40], 3);
    assert.equal(ico[6 + 16], 32);
    assert.equal(view.getUint32(6 + 16 + 12, true), 41);
    assert.equal(h.buildIco([]).length, 6);
});

test('favicon sizes, manifest and HTML snippets are complete', () => {
    const h = helpers();
    const files = h.FAVICON_SIZES.map(s => s.file);
    assert.equal(new Set(files).size, files.length);
    for (const expected of ['favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png',
        'android-chrome-192x192.png', 'android-chrome-512x512.png', 'maskable-icon-512x512.png']) {
        assert.ok(files.includes(expected), expected);
    }
    const manifest = JSON.parse(h.manifestSnippet('Daily'));
    assert.equal(manifest.name, 'Daily');
    assert.equal(manifest.icons.length, 3);
    assert.equal(manifest.icons[0].sizes, '192x192');
    assert.equal(manifest.icons[2].purpose, 'maskable');
    assert.ok(manifest.icons[2].src.includes('maskable'));

    const html = h.faviconHtmlSnippet();
    assert.ok(html.includes('apple-touch-icon'));
    assert.ok(html.includes('sizes="180x180"'));
    assert.ok(html.includes('rel="manifest"'));
    assert.ok(html.includes('favicon.ico'));
});

/* ── Mockups ──────────────────────────────────────────────────── */

test('buildMockupSvg frames phone, laptop and browser distinctly', () => {
    const h = helpers();
    const href = 'data:image/png;base64,AAA';
    const phone = h.buildMockupSvg({ frame: 'phone', imageHref: href, backgroundFrom: '#FF0000', backgroundTo: '#0000FF' });
    assert.ok(phone.includes('mockup-phone-body'));
    assert.ok(phone.includes('stop-color="#ff0000"'));
    assert.ok(phone.includes('href="data:image/png;base64,AAA"'));
    assert.ok(phone.indexOf('<image') < phone.indexOf('mockup-dynamic-island'),
        'dynamic island paints above the screenshot');

    const laptop = h.buildMockupSvg({ frame: 'laptop', imageHref: href });
    assert.ok(laptop.includes('mockup-laptop-base'));
    assert.ok(laptop.includes('points="110,505 790,505 835,555 65,555"'));
    assert.ok(laptop.indexOf('<image') < laptop.indexOf('mockup-camera'));

    const browser = h.buildMockupSvg({ frame: 'browser', imageHref: href });
    assert.ok(browser.includes('#ff5f57'));
    assert.ok(browser.includes('mockup-browser-url'));
    assert.ok(browser.indexOf('<image') < browser.indexOf('mockup-browser-bar'),
        'browser chrome paints above the screenshot');

    const empty = h.buildMockupSvg({ frame: 'phone', imageHref: '' });
    assert.ok(!empty.includes('<image'));
    assert.ok(empty.includes('mockup-screen'));
});

test('buildMockupSvg escapes the image href as an XML attribute', () => {
    const h = helpers();
    const svg = h.buildMockupSvg({ frame: 'phone', imageHref: 'data:x,<a>&"b"' });
    assert.ok(svg.includes('&amp;'));
    assert.ok(svg.includes('&quot;'));
    assert.ok(!svg.includes('<a>&"b"'));
    // Unknown frames fall back to the phone.
    assert.ok(h.buildMockupSvg({ frame: 'toaster' }).includes('mockup-phone-body'));
});

/* ── Wiring ───────────────────────────────────────────────────── */

test('assets tools are wired into the Design header section', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    for (const expected of [
        'src="./src/tools/assets-tools.js"', 'href="./src/tools/assets-tools.css"',
        "id: 'assets', key: '='", "label: 'Assets & Images'", "icon: 'ImagePlus'",
        "ids: ['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']",
        'const [showAssets, setShowAssets]', 'assets: () => setShowAssets(true)',
        'showEffects || showAssets', 'setShowAssets(false);',
        "(showAssets || mountedViews.has('assets'))", '<window.DailyAssetsTools.AssetsTools',
        "label: 'Assets & Images', action: () => setShowAssets(true)"
    ]) assert.ok(index.includes(expected), expected);

    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'assets-tools.css'), 'utf8');
    assert.ok(css.includes('.at-compare'));
    assert.ok(css.includes('@media (max-width: 640px)'));
});
