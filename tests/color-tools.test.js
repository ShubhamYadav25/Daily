const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'color-tools.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyColorTools.helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── Parsing ──────────────────────────────────────────────────── */

test('parseColor accepts hex, rgb, hsl, oklch and cmyk forms', () => {
    const h = helpers();
    assert.deepEqual(plain(h.parseColor('#4f8ef7')), { r: 79, g: 142, b: 247 });
    assert.deepEqual(plain(h.parseColor('#F00')), { r: 255, g: 0, b: 0 });
    assert.deepEqual(plain(h.parseColor('rgb(79, 142, 247)')), { r: 79, g: 142, b: 247 });
    assert.deepEqual(plain(h.parseColor('rgba(255, 0, 0, 0.5)')), { r: 255, g: 0, b: 0 });
    assert.deepEqual(plain(h.parseColor('hsl(0 100% 50%)')), { r: 255, g: 0, b: 0 });
    assert.deepEqual(plain(h.parseColor('hsl(120, 100%, 25%)')), { r: 0, g: 128, b: 0 });
    const oklchRed = h.parseColor('oklch(62.8% 0.258 29.23)');
    assert.ok(Math.abs(oklchRed.r - 255) <= 2 && oklchRed.g <= 3 && oklchRed.b <= 3, JSON.stringify(oklchRed));
    assert.deepEqual(plain(h.parseColor('cmyk(0% 100% 100% 0%)')), { r: 255, g: 0, b: 0 });
});

test('parseColor rejects invalid input instead of guessing', () => {
    const h = helpers();
    for (const invalid of ['', 'not-a-color', '#12', '#gggggg', 'rgb(1, 2)', 'hsl(x 1% 2%)', null, undefined]) {
        assert.equal(h.parseColor(invalid), null, String(invalid));
    }
});

/* ── Conversions ──────────────────────────────────────────────── */

test('hex, rgb and hsl conversions round-trip', () => {
    const h = helpers();
    assert.equal(h.toHex({ r: 79, g: 142, b: 247 }), '#4f8ef7');
    assert.equal(h.toHex('#4F8EF7'), '#4f8ef7');
    assert.deepEqual(plain(h.rgbToHsl(255, 0, 0)), { h: 0, s: 1, l: 0.5 });
    assert.deepEqual(plain(h.rgbToHsl('#ffffff')), { h: 0, s: 0, l: 1 });
    assert.deepEqual(plain(h.hslToRgb(240, 1, 0.5)), { r: 0, g: 0, b: 255 });
    for (const hex of ['#4f8ef7', '#f76f6f', '#123456', '#abcdef', '#000000']) {
        const hsl = h.rgbToHsl(hex);
        assert.equal(h.toHex(h.hslToRgb(hsl)), hex, hex);
    }
});

test('oklch conversion matches the known red value and round-trips', () => {
    const h = helpers();
    const red = h.rgbToOklch('#ff0000');
    assert.ok(Math.abs(red.l - 0.628) < 0.002, red.l);
    assert.ok(Math.abs(red.c - 0.258) < 0.002, red.c);
    assert.ok(Math.abs(red.h - 29.23) < 0.1, red.h);
    assert.equal(h.formatOklch('#ff0000'), 'oklch(62.8% 0.258 29.23)');
    for (const hex of ['#4f8ef7', '#f7c35a', '#3ecf8e', '#808080', '#ffffff', '#000000']) {
        const back = h.toHex(h.oklchToRgb(h.rgbToOklch(hex)));
        const original = h.parseColor(hex);
        const roundTripped = h.parseColor(back);
        for (const channel of ['r', 'g', 'b']) {
            assert.ok(Math.abs(roundTripped[channel] - original[channel]) <= 1,
                hex + ' via ' + back + ' channel ' + channel);
        }
    }
});

test('cmyk conversion covers primaries, black and white', () => {
    const h = helpers();
    assert.deepEqual(plain(h.rgbToCmyk('#ff0000')), { c: 0, m: 1, y: 1, k: 0 });
    assert.deepEqual(plain(h.rgbToCmyk('#000000')), { c: 0, m: 0, y: 0, k: 1 });
    assert.deepEqual(plain(h.rgbToCmyk('#ffffff')), { c: 0, m: 0, y: 0, k: 0 });
    assert.equal(h.formatCmyk('#ff0000'), 'cmyk(0% 100% 100% 0%)');
    assert.equal(h.toHex(h.cmykToRgb(h.rgbToCmyk('#4f8ef7'))), '#4f8ef7');
});

test('format strings cover every advertised format', () => {
    const h = helpers();
    assert.deepEqual(plain(h.formatsForColor('#ff0000')), {
        hex: '#ff0000',
        rgb: 'rgb(255, 0, 0)',
        hsl: 'hsl(0 100% 50%)',
        oklch: 'oklch(62.8% 0.258 29.23)',
        cmyk: 'cmyk(0% 100% 100% 0%)'
    });
    assert.equal(h.formatsForColor('junk'), null);
});

/* ── Contrast ─────────────────────────────────────────────────── */

test('contrast ratio and WCAG levels use the standard thresholds', () => {
    const h = helpers();
    assert.ok(Math.abs(h.contrastRatio('#000000', '#ffffff') - 21) < 0.01);
    assert.equal(h.contrastRatio('#4f8ef7', '#4f8ef7'), 1);
    assert.ok(Math.abs(h.relativeLuminance('#ffffff') - 1) < 0.001);
    assert.equal(h.relativeLuminance('#000000'), 0);

    const passing = h.wcagResults('#000000', '#ffffff');
    assert.deepEqual(plain({ aaNormal: passing.aaNormal, aaLarge: passing.aaLarge, aaaNormal: passing.aaaNormal, aaaLarge: passing.aaaLarge }),
        { aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true });

    const failing = h.wcagResults('#777777', '#ffffff');
    assert.equal(failing.aaNormal, false);
    assert.equal(failing.aaLarge, true);
    assert.equal(h.wcagResults(failing.ratio).aaaNormal, false);
});

test('nearest passing colour changes lightness minimally and keeps hue', () => {
    const h = helpers();
    // Already passing colours are returned unchanged.
    assert.equal(h.nearestPassingColor('#000000', '#ffffff', 4.5), '#000000');

    const greyFix = h.nearestPassingColor('#777777', '#ffffff', 4.5);
    assert.ok(h.contrastRatio(greyFix, '#ffffff') >= 4.5, greyFix);
    assert.ok(h.relativeLuminance(greyFix) < h.relativeLuminance('#777777'));

    const amberFix = h.nearestPassingColor('#f7c35a', '#ffffff', 4.5);
    assert.ok(h.contrastRatio(amberFix, '#ffffff') >= 4.5, amberFix);
    const originalHue = h.rgbToHsl('#f7c35a').h;
    const fixedHue = h.rgbToHsl(amberFix).h;
    assert.ok(Math.abs(fixedHue - originalHue) < 1, originalHue + ' -> ' + fixedHue);
    assert.ok(Math.abs(h.rgbToHsl(amberFix).s - h.rgbToHsl('#f7c35a').s) < 0.02);

    // A light colour on a dark background is fixed by lightening.
    const darkFix = h.nearestPassingColor('#3b82f6', '#111827', 4.5);
    assert.ok(h.contrastRatio(darkFix, '#111827') >= 4.5, darkFix);
    assert.equal(h.nearestPassingColor('junk', '#ffffff'), null);
});

/* ── Palette generator ────────────────────────────────────────── */

test('design-system scale puts the base at 500 and darkens monotonically', () => {
    const h = helpers();
    const scale = h.colorScale('#4f8ef7');
    assert.deepEqual(plain(scale.map(entry => entry.step)), [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]);
    assert.equal(scale.find(entry => entry.step === 500).hex, '#4f8ef7');
    const luminances = scale.map(entry => h.relativeLuminance(entry.hex));
    for (let i = 1; i < luminances.length; i += 1) {
        assert.ok(luminances[i] < luminances[i - 1], 'step order at ' + i);
    }
    assert.deepEqual(plain(h.colorScale('junk')), []);
});

test('harmonies produce complementary, analogous and triadic sets', () => {
    const h = helpers();
    const result = h.harmonies('#ff0000');
    assert.deepEqual(plain(result.complementary), ['#ff0000', '#00ffff']);
    assert.deepEqual(plain(result.triadic), ['#ff0000', '#00ff00', '#0000ff']);
    assert.equal(result.analogous.length, 3);
    assert.equal(result.analogous[1], '#ff0000');
    assert.notEqual(result.analogous[0], '#ff0000');
    assert.notEqual(result.analogous[2], '#ff0000');
    assert.deepEqual(plain(h.harmonies('junk').complementary), []);
});

test('readable text colour picks the higher-contrast side', () => {
    const h = helpers();
    assert.equal(h.readableTextColor('#ffffff'), '#111318');
    assert.equal(h.readableTextColor('#000000'), '#ffffff');
    assert.equal(h.readableTextColor('#f7c35a'), '#111318');
});

/* ── Palette from image ───────────────────────────────────────── */

test('extractPalette returns dominant colours first and clamps the count', () => {
    const h = helpers();
    const pixels = [];
    for (let i = 0; i < 70; i += 1) pixels.push([255, 0, 0]);
    for (let i = 0; i < 30; i += 1) pixels.push([0, 0, 255]);
    assert.deepEqual(plain(h.extractPalette(pixels, 2)), ['#ff0000', '#0000ff']);
    // One colour for the whole image is the population-weighted average.
    assert.equal(h.extractPalette(pixels, 1)[0], '#b3004d');
    // Averaging inside a bucket still lands on the bucket colour.
    assert.deepEqual(plain(h.extractPalette([[250, 10, 10], [255, 0, 0], [245, 5, 5]], 1)), ['#fa0505']);
    assert.deepEqual(plain(h.extractPalette([], 5)), []);
    assert.deepEqual(plain(h.extractPalette('junk', 5)), []);
    assert.ok(h.extractPalette(pixels, 99).length <= 10);
    // Fully transparent pixels are ignored when opaque ones exist.
    const withAlpha = [[255, 0, 0, 255], [0, 255, 0, 0], [255, 0, 0, 255]];
    assert.deepEqual(plain(h.extractPalette(withAlpha, 1)), ['#ff0000']);
});

/* ── Colour blindness simulation ──────────────────────────────── */

test('vision simulation keeps greys grey and confuses the expected channels', () => {
    const h = helpers();
    for (const type of ['protanopia', 'deuteranopia', 'tritanopia']) {
        assert.equal(h.simulateColor('#808080', type), '#808080', type);
        assert.equal(h.simulateColor('#808080', type), '#808080', type);
    }
    const protanRed = h.parseColor(h.simulateColor('#ff0000', 'protanopia'));
    assert.ok(protanRed.r < 255, JSON.stringify(protanRed));
    assert.ok(Math.abs(protanRed.r - protanRed.g) < 60, JSON.stringify(protanRed));

    const deuteranRed = h.parseColor(h.simulateColor('#ff0000', 'deuteranopia'));
    assert.ok(deuteranRed.g >= deuteranRed.r, JSON.stringify(deuteranRed));

    const tritanBlue = h.parseColor(h.simulateColor('#0000ff', 'tritanopia'));
    assert.ok(tritanBlue.g > 100, JSON.stringify(tritanBlue));

    assert.equal(h.simulateColor('#4f8ef7', 'normal'), '#4f8ef7');
    assert.equal(h.simulateColor('#4f8ef7', 'unknown-type'), '#4f8ef7');
    assert.deepEqual(h.simulatePalette(['#ff0000', '#0000ff'], 'deuteranopia').length, 2);
});

/* ── Exports ──────────────────────────────────────────────────── */

test('CSS variables and Tailwind export carry the full scale', () => {
    const h = helpers();
    const scale = h.colorScale('#4f8ef7');

    const cssScale = h.cssVariablesForScale(scale, 'Brand');
    assert.ok(cssScale.startsWith(':root {'));
    assert.ok(cssScale.includes('--brand-500: #4f8ef7;'));
    assert.ok(cssScale.includes('--brand-50:'));

    const cssColor = h.cssVariablesForColor('#4f8ef7', 'Brand Blue');
    assert.ok(cssColor.includes('--brand-blue: #4f8ef7;'));
    assert.ok(cssColor.includes('--brand-blue-rgb: 79, 142, 247;'));
    assert.ok(cssColor.includes('--brand-blue-hsl:'));
    assert.ok(cssColor.includes('--brand-blue-oklch:'));

    const tailwind = h.tailwindForScale(scale, 'brand');
    assert.ok(tailwind.includes('brand: {'));
    assert.ok(tailwind.includes("500: '#4f8ef7'"));
    assert.ok(tailwind.includes("50: '"));
    assert.ok(!h.tailwindForScale([], 'brand'));
});

/* ── Gradients ────────────────────────────────────────────────── */

test('gradientCss builds linear, radial and mesh output', () => {
    const h = helpers();
    assert.equal(
        h.gradientCss({ type: 'linear', angle: 135, stops: [{ color: '#ff0000', pos: 0 }, { color: '#0000ff', pos: 100 }] }),
        'linear-gradient(135deg, #ff0000 0%, #0000ff 100%)');
    assert.ok(h.gradientCss({
        type: 'radial', shape: 'ellipse', centerX: 30, centerY: 40,
        stops: [{ color: '#ffffff', pos: 0 }, { color: '#000000', pos: 100 }]
    }).startsWith('radial-gradient(ellipse at 30% 40%,'));

    const mesh = h.gradientCss({
        type: 'mesh', base: '#141e30',
        blobs: [{ color: '#7c3aed', x: 20, y: 25 }, { color: '#0ea5e9', x: 80, y: 20 }]
    });
    assert.ok(mesh.includes('radial-gradient(circle at 20% 25%'));
    assert.ok(mesh.endsWith(', #141e30'));
    assert.equal(mesh.split('radial-gradient').length - 1, 2);

    // Stops are sorted by position and invalid colours fall back safely.
    assert.equal(
        h.gradientCss({ type: 'linear', stops: [{ color: '#0000ff', pos: 100 }, { color: 'junk', pos: 0 }] }),
        'linear-gradient(135deg, #000000 0%, #0000ff 100%)');
});

test('gradient preset library covers linear, radial and mesh types', () => {
    const h = helpers();
    const types = new Set(h.GRADIENT_PRESETS.map(preset => preset.type));
    assert.deepEqual([...types].sort(), ['linear', 'mesh', 'radial']);
    assert.ok(h.GRADIENT_PRESETS.length >= 6);
    for (const preset of h.GRADIENT_PRESETS) {
        assert.ok(preset.name, 'preset needs a name');
        const css = h.gradientCss(preset);
        assert.ok(css.includes('gradient(') || preset.type === 'mesh', preset.name);
    }
});

test('randomHex honours an injected rng', () => {
    const h = helpers();
    assert.equal(h.randomHex(() => 0), '#000000');
    assert.equal(h.randomHex(() => 0.999), '#ffffff');
    assert.match(h.randomHex(), /^#[0-9a-f]{6}$/);
});

/* ── Wiring ───────────────────────────────────────────────────── */

test('color tools are wired into the Design header section', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    for (const expected of [
        'src="./src/tools/color-tools.js"', 'href="./src/tools/color-tools.css"',
        "id: 'color', key: '8'", "label: 'Color Tools'", "icon: 'Palette'",
        "ids: ['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']",
        'const [showColor, setShowColor]', 'color: () => setShowColor(true)',
        'showEncoding', 'showColor', 'setShowColor(false);',
        "(showColor || mountedViews.has('color'))", '<window.DailyColorTools.ColorTools',
        "label: 'Color Tools', action: () => setShowColor(true)"
    ]) assert.ok(index.includes(expected), expected);

    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'color-tools.css'), 'utf8');
    assert.ok(css.includes('.ct-swatch'));
    assert.ok(css.includes('@media (max-width: 640px)'));
});
