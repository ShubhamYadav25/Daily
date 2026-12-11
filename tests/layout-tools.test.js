const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'layout-tools.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyLayoutTools.helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── Grid CSS ─────────────────────────────────────────────────── */

test('buildGridCss emits clean fixed-track CSS', () => {
    const h = helpers();
    assert.equal(h.buildGridCss(), [
        '.layout-grid {',
        '  display: grid;',
        '  grid-template-columns: repeat(3, 1fr);',
        '  grid-template-rows: repeat(2, 1fr);',
        '  gap: 16px;',
        '  justify-items: stretch;',
        '  align-items: stretch;',
        '}'
    ].join('\n'));

    const custom = h.buildGridCss({ columns: 4, rows: 3, gapPx: 24, justifyItems: 'center', alignItems: 'start' });
    assert.ok(custom.includes('grid-template-columns: repeat(4, 1fr);'));
    assert.ok(custom.includes('grid-template-rows: repeat(3, 1fr);'));
    assert.ok(custom.includes('gap: 24px;'));
    assert.ok(custom.includes('justify-items: center;'));
    assert.ok(custom.includes('align-items: start;'));
});

test('buildGridCss supports auto-fit minmax mode', () => {
    const h = helpers();
    const css = h.buildGridCss({ mode: 'auto-fit', minTrackPx: 180, rows: 2 });
    assert.ok(css.includes('grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));'));
    assert.equal(h.gridColumnsCss({ mode: 'auto-fit', minTrackPx: 120 }), 'repeat(auto-fit, minmax(120px, 1fr))');
    assert.equal(h.gridColumnsCss({ columns: 5 }), 'repeat(5, 1fr)');
});

test('buildGridCss clamps and falls back instead of emitting invalid CSS', () => {
    const h = helpers();
    const css = h.buildGridCss({ columns: 0, rows: 99, gapPx: -20, justifyItems: 'banana', alignItems: null });
    assert.ok(css.includes('repeat(1, 1fr)'));
    assert.ok(css.includes('gap: 0px;'));
    assert.ok(css.includes('justify-items: stretch;'));
    assert.ok(css.includes('align-items: stretch;'));
    assert.ok(!css.includes('banana'));
    assert.ok(!css.includes('NaN'));
});

/* ── Flexbox CSS ──────────────────────────────────────────────── */

test('buildFlexCss emits clean container and item rules', () => {
    const h = helpers();
    assert.equal(h.buildFlexCss(), [
        '.layout-flex {',
        '  display: flex;',
        '  flex-direction: row;',
        '  flex-wrap: wrap;',
        '  justify-content: center;',
        '  align-items: center;',
        '  align-content: stretch;',
        '  gap: 12px;',
        '}',
        '',
        '.layout-flex > * {',
        '  flex: 0 1 120px;',
        '}'
    ].join('\n'));
});

test('buildFlexCss honours direction, distribution and grow', () => {
    const h = helpers();
    const css = h.buildFlexCss({
        direction: 'column', wrap: 'nowrap', justifyContent: 'space-between',
        alignItems: 'flex-end', alignContent: 'center', gapPx: 8,
        itemGrow: true, itemBasisPx: 200
    });
    assert.ok(css.includes('flex-direction: column;'));
    assert.ok(css.includes('flex-wrap: nowrap;'));
    assert.ok(css.includes('justify-content: space-between;'));
    assert.ok(css.includes('align-items: flex-end;'));
    assert.ok(css.includes('align-content: center;'));
    assert.ok(css.includes('gap: 8px;'));
    assert.ok(css.includes('flex: 1 1 200px;'));
});

test('buildFlexCss falls back to safe values for invalid input', () => {
    const h = helpers();
    const css = h.buildFlexCss({ direction: 'diagonal', wrap: 'sometimes', justifyContent: 'spread', gapPx: 'x' });
    assert.ok(css.includes('flex-direction: row;'));
    assert.ok(css.includes('flex-wrap: wrap;'));
    assert.ok(css.includes('justify-content: center;'));
    assert.ok(css.includes('gap: 12px;'));
    assert.ok(!css.includes('NaN'));
});

/* ── Spacing scale ────────────────────────────────────────────── */

test('generateSpacingScale derives every token from the base unit', () => {
    const h = helpers();
    const scale = h.generateSpacingScale(8, 16);
    const byToken = Object.fromEntries(scale.map(entry => [entry.token, entry]));
    assert.equal(byToken.none.px, 0);
    assert.equal(byToken.xxs.px, 2);
    assert.equal(byToken.xs.px, 4);
    assert.equal(byToken.sm.px, 8);
    assert.equal(byToken.sm.rem, 0.5);
    assert.equal(byToken.md.px, 12);
    assert.equal(byToken.md.rem, 0.75);
    assert.equal(byToken.lg.px, 16);
    assert.equal(byToken['2xl'].px, 32);
    assert.equal(byToken['8xl'].px, 128);
    assert.equal(byToken['8xl'].rem, 8);
    // Monotonic non-decreasing, and every value is a whole multiple of the base.
    for (let i = 1; i < scale.length; i += 1) {
        assert.ok(scale[i].px >= scale[i - 1].px, scale[i].token);
    }
    for (const entry of scale) {
        assert.ok(Number.isInteger(entry.px / (8 * entry.multiplier)) || entry.multiplier === 0 ||
            Math.abs(entry.px - 8 * entry.multiplier) < 1e-9, entry.token);
    }
});

test('generateSpacingScale honours custom base and root sizes', () => {
    const h = helpers();
    const scale = h.generateSpacingScale(4, 10);
    const byToken = Object.fromEntries(scale.map(entry => [entry.token, entry]));
    assert.equal(byToken.sm.px, 4);
    assert.equal(byToken.sm.rem, 0.4);
    assert.equal(byToken.lg.px, 8);
    assert.equal(byToken.lg.rem, 0.8);
    // Defaults are the classic 8-pt system at a 16px root.
    const defaults = h.generateSpacingScale();
    assert.equal(defaults.find(e => e.token === 'md').px, 12);
});

test('spacing exports produce CSS variables and a Tailwind spacing block', () => {
    const h = helpers();
    const scale = h.generateSpacingScale(8, 16);
    const css = h.cssVariablesForSpacing(scale);
    assert.ok(css.startsWith(':root {'));
    assert.ok(css.includes('--space-none: 0px;'));
    assert.ok(css.includes('--space-md: 0.75rem;'));
    assert.ok(css.includes('--space-8xl: 8rem;'));

    const tailwind = h.tailwindSpacing(scale);
    assert.ok(tailwind.startsWith('spacing: {'));
    assert.ok(tailwind.includes("none: '0px'"));
    assert.ok(tailwind.includes("md: '0.75rem'"));
    assert.ok(tailwind.includes('"2xl": \'2rem\''));
    assert.equal(h.cssVariablesForSpacing([]), '');
    assert.equal(h.tailwindSpacing([]), '');
    assert.equal(h.spacingTokenValue({ px: 0, rem: 0 }), '0px');
});

/* ── Reference data ───────────────────────────────────────────── */

test('reference catalogues are complete and sane', () => {
    const h = helpers();
    const ids = new Set();
    for (const device of h.SCREEN_SIZES) {
        assert.ok(!ids.has(device.id), device.id);
        ids.add(device.id);
        assert.ok(device.width > 0 && device.height > 0, device.name);
        assert.ok(device.name && device.category, device.name);
    }
    assert.ok(h.SCREEN_SIZES.some(d => d.category === 'Phone'));
    assert.ok(h.SCREEN_SIZES.some(d => d.category === 'Tablet'));
    assert.ok(h.SCREEN_SIZES.some(d => d.category === 'Desktop'));

    for (const entry of h.SOCIAL_SIZES) {
        assert.ok(entry.width > 0 && entry.height > 0, entry.platform);
        assert.ok(entry.platform && entry.usage);
    }
    assert.ok(h.SOCIAL_SIZES.some(s => s.platform === 'Instagram'));
    assert.ok(h.SOCIAL_SIZES.some(s => s.platform === 'YouTube'));

    for (const ratio of h.ASPECT_RATIOS) {
        assert.ok(ratio.width > 0 && ratio.height > 0, ratio.name);
    }
    assert.ok(h.ASPECT_RATIOS.length >= 10);
});

test('aspect ratio helpers reduce fractions and describe orientation', () => {
    const h = helpers();
    assert.equal(h.gcd(1080, 1350), 270);
    assert.equal(h.aspectRatioLabel(1920, 1080), '16:9');
    assert.equal(h.aspectRatioLabel(1080, 1080), '1:1');
    assert.equal(h.aspectRatioLabel(1000, 1500), '2:3');
    assert.equal(h.orientationOf(390, 844), 'Portrait');
    assert.equal(h.orientationOf(1920, 1080), 'Landscape');
    assert.equal(h.orientationOf(500, 500), 'Square');
    assert.equal(h.ratioDecimal(16, 9), 1.78);
    assert.equal(h.ratioPercent(16, 9), 56.25);
    assert.equal(h.ratioPercent(9, 16), 177.78);
    // Tidy fractions stay fractional; messy ones become decimals.
    assert.equal(h.ratioDisplay(1920, 1080), '16:9');
    assert.equal(h.ratioDisplay(1512, 982), '1.5397');
    assert.equal(h.ratioDisplay(1080, 1350), '4:5');
});

test('searchReference searches devices, social sizes and ratios together', () => {
    const h = helpers();

    const iphones = h.searchReference('iphone', 'all');
    assert.ok(iphones.devices.length >= 3);
    assert.ok(iphones.devices.every(d => d.name.toLowerCase().includes('iphone')));

    const instagram = h.searchReference('instagram', 'all');
    assert.equal(instagram.social.length, 3);
    assert.ok(instagram.social.some(s => s.width === 1080 && s.height === 1920));

    const wide = h.searchReference('16:9', 'ratios');
    assert.ok(wide.ratios.some(r => r.width === 16 && r.height === 9));
    assert.equal(wide.devices.length, 0);

    const byCategory = h.searchReference('', 'devices');
    assert.equal(byCategory.devices.length, h.SCREEN_SIZES.length);
    assert.equal(byCategory.social.length, 0);
    assert.equal(byCategory.ratios.length, 0);

    const everything = h.searchReference('', 'all');
    assert.equal(everything.devices.length, h.SCREEN_SIZES.length);
    assert.equal(everything.social.length, h.SOCIAL_SIZES.length);
    assert.equal(everything.ratios.length, h.ASPECT_RATIOS.length);

    const none = h.searchReference('zzz-no-match-zzz', 'all');
    assert.deepEqual(plain(none), { devices: [], social: [], ratios: [] });
});

/* ── Responsive previewer helpers ─────────────────────────────── */

test('normalizeUrl completes bare domains and leaves valid URLs alone', () => {
    const h = helpers();
    assert.equal(h.normalizeUrl('example.com'), 'https://example.com');
    assert.equal(h.normalizeUrl('www.example.com/path'), 'https://www.example.com/path');
    assert.equal(h.normalizeUrl('http://localhost:8124/index.html'), 'http://localhost:8124/index.html');
    assert.equal(h.normalizeUrl('localhost:3000'), 'http://localhost:3000');
    assert.equal(h.normalizeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
    assert.equal(h.normalizeUrl(''), '');
    assert.equal(h.normalizeUrl('   '), '');
    assert.equal(h.normalizeUrl('not a url'), '');
    assert.equal(h.normalizeUrl('no-tld'), '');
});

test('frameDimensions swaps width and height in landscape', () => {
    const h = helpers();
    const phone = { width: 390, height: 844 };
    assert.deepEqual(plain(h.frameDimensions(phone, 'portrait')), { width: 390, height: 844 });
    assert.deepEqual(plain(h.frameDimensions(phone, 'landscape')), { width: 844, height: 390 });
    assert.deepEqual(plain(h.frameDimensions(null, 'portrait')), { width: 390, height: 844 });
});

test('mockDesignHtml is a responsive standalone document', () => {
    const h = helpers();
    const html = h.mockDesignHtml();
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes('@media (max-width:640px)'));
    assert.ok(html.includes('grid-template-columns:repeat(3,1fr)'));
    assert.ok(html.includes('grid-template-columns:1fr'));
    assert.ok(html.includes('<meta name="viewport"'));
});

/* ── Wiring ───────────────────────────────────────────────────── */

test('layout tools are wired into the Design header section', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    for (const expected of [
        'src="./src/tools/layout-tools.js"', 'href="./src/tools/layout-tools.css"',
        "id: 'layout', key: '0'", "label: 'Layout & Spacing'", "icon: 'LayoutGrid'",
        "ids: ['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']",
        'const [showLayout, setShowLayout]', 'layout: () => setShowLayout(true)',
        'showTypography || showLayout', 'setShowLayout(false);',
        "(showLayout || mountedViews.has('layout'))", '<window.DailyLayoutTools.LayoutTools',
        "label: 'Layout & Spacing', action: () => setShowLayout(true)"
    ]) assert.ok(index.includes(expected), expected);

    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'layout-tools.css'), 'utf8');
    assert.ok(css.includes('.lt-device-grid'));
    assert.ok(css.includes('@media (max-width: 640px)'));
});
