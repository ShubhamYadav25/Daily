const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'typography-tools.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyTypographyTools.helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── Font catalogue & stacks ──────────────────────────────────── */

test('font catalogue contains unique free fonts with sane weights', () => {
    const h = helpers();
    const families = h.FONT_CATALOG.map(font => font.family);
    assert.equal(new Set(families).size, families.length);
    const categories = new Set(['sans-serif', 'serif', 'monospace', 'display', 'handwriting']);
    for (const font of h.FONT_CATALOG) {
        assert.ok(categories.has(font.category), font.family + ' category ' + font.category);
        assert.ok(font.weights.length >= 1, font.family);
        assert.deepEqual(plain(font.weights), [...font.weights].sort((a, b) => a - b));
        for (const weight of font.weights) assert.ok(weight >= 100 && weight <= 900, font.family);
    }
    // Well-known families the pairings and tester rely on.
    for (const expected of ['Inter', 'Playfair Display', 'DM Serif Display', 'Space Grotesk', 'JetBrains Mono']) {
        assert.ok(h.getFont(expected), expected);
    }
    assert.ok(h.getFont('inter'), 'lookup is case-insensitive');
    assert.equal(h.getFont('Not A Real Font'), null);
});

test('fontStack puts the webfont first and a sensible system fallback after it', () => {
    const h = helpers();
    assert.ok(h.fontStack('Inter').startsWith('"Inter", system-ui'));
    assert.ok(h.fontStack('Inter').endsWith('sans-serif'));
    assert.ok(h.fontStack('Playfair Display').includes('Georgia'));
    assert.ok(h.fontStack('JetBrains Mono').includes('monospace'));
    assert.ok(h.fontStack('Unknown Font').includes('"Unknown Font"'));
    assert.ok(h.fontStack('Unknown Font').endsWith('sans-serif'));
});

test('bestWeight returns the closest available weight', () => {
    const h = helpers();
    assert.equal(h.bestWeight(h.getFont('Inter'), 700), 700);
    assert.equal(h.bestWeight(h.getFont('DM Serif Display'), 700), 400);
    assert.equal(h.bestWeight(h.getFont('Libre Baskerville'), 500), 400);
    assert.equal(h.bestWeight(null, 600), 600);
});

/* ── Google Fonts URLs ────────────────────────────────────────── */

test('googleFontsUrl encodes families, merges and sorts weights', () => {
    const h = helpers();
    assert.equal(
        h.googleFontsUrl([{ family: 'Inter', weights: [700, 400, 400] }]),
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap');
    // Families are sorted alphabetically regardless of input order.
    assert.equal(
        h.googleFontsUrl([
            { family: 'Playfair Display', weights: [700] },
            { family: 'Inter', weights: [400] }
        ]),
        'https://fonts.googleapis.com/css2?family=Inter:wght@400&family=Playfair+Display:wght@700&display=swap');
    // A bare family name requests the default weight only.
    assert.equal(
        h.googleFontsUrl(['DM Sans']),
        'https://fonts.googleapis.com/css2?family=DM+Sans&display=swap');
    assert.equal(
        h.googleFontsUrl([{ family: 'Inter', weights: [400] }, { family: 'Inter', weights: [700] }]),
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap');
    assert.equal(h.googleFontsUrl([]), 'https://fonts.googleapis.com/css2?display=swap');
});

test('googleFontsImportCss wraps the URL in an @import rule', () => {
    const h = helpers();
    const css = h.googleFontsImportCss([{ family: 'Inter', weights: [400, 700] }]);
    assert.ok(css.startsWith("@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap');"));
});

/* ── Pairings ─────────────────────────────────────────────────── */

test('every curated pairing references catalogue fonts', () => {
    const h = helpers();
    assert.ok(h.FONT_PAIRINGS.length >= 10);
    const names = new Set();
    for (const pairing of h.FONT_PAIRINGS) {
        assert.ok(h.getFont(pairing.heading), pairing.id + ' heading ' + pairing.heading);
        assert.ok(h.getFont(pairing.body), pairing.id + ' body ' + pairing.body);
        assert.ok(pairing.tags.length >= 1, pairing.id);
        assert.ok(!names.has(pairing.name), pairing.name);
        names.add(pairing.name);
    }
});

test('filterPairings filters by mood and free-text search', () => {
    const h = helpers();
    const editorial = h.filterPairings(h.FONT_PAIRINGS, { mood: 'editorial' });
    assert.ok(editorial.length >= 3);
    assert.ok(editorial.every(pairing => pairing.tags.includes('editorial')));

    const lora = h.filterPairings(h.FONT_PAIRINGS, { query: 'lora' });
    assert.equal(lora.length, 1);
    assert.equal(lora[0].heading, 'Lora');

    const upper = h.filterPairings(h.FONT_PAIRINGS, { query: 'INTER' });
    assert.ok(upper.length >= 3);

    assert.deepEqual(plain(h.filterPairings(h.FONT_PAIRINGS, { mood: 'bold', query: 'lora' })), []);
    assert.equal(h.filterPairings(h.FONT_PAIRINGS, {}).length, h.FONT_PAIRINGS.length);
    assert.equal(h.filterPairings(h.FONT_PAIRINGS).length, h.FONT_PAIRINGS.length);
});

test('generatePairing builds a valid, deterministic combination from an rng', () => {
    const h = helpers();
    const pairing = h.generatePairing(() => 0);
    assert.ok(h.getFont(pairing.heading));
    assert.ok(h.getFont(pairing.body));
    assert.notEqual(pairing.heading, pairing.body);
    // rng 0 picks the first sans heading and the first serif body.
    assert.equal(pairing.heading, 'Inter');
    assert.equal(pairing.body, 'Playfair Display');

    const seeded = (() => { let seed = 42; return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; })();
    for (let i = 0; i < 25; i += 1) {
        const generated = h.generatePairing(seeded);
        assert.ok(h.getFont(generated.heading));
        assert.ok(h.getFont(generated.body));
        assert.notEqual(generated.heading, generated.body);
        const headingFont = h.getFont(generated.heading);
        if (headingFont.category === 'serif' || headingFont.category === 'display') {
            assert.equal(h.getFont(generated.body).category, 'sans-serif');
        }
    }
});

test('pairingCss emits heading and body font-family rules', () => {
    const h = helpers();
    const css = h.pairingCss(h.FONT_PAIRINGS[0]);
    assert.ok(css.includes('.font-heading'));
    assert.ok(css.includes('"Playfair Display"'));
    assert.ok(css.includes('.font-body'));
    assert.ok(css.includes('"Inter"'));
    assert.equal(h.pairingCss(null), '');
});

/* ── Type scale ───────────────────────────────────────────────── */

test('generateTypeScale follows the ratio from the base step', () => {
    const h = helpers();
    const scale = h.generateTypeScale(16, 1.25, 16);
    const byName = Object.fromEntries(scale.map(entry => [entry.name, entry]));
    assert.equal(byName.base.sizePx, 16);
    assert.equal(byName.base.sizeRem, 1);
    assert.equal(byName.lg.sizePx, 20);
    assert.equal(byName.lg.sizeRem, 1.25);
    assert.equal(byName.xl.sizePx, 25);
    assert.equal(byName.xs.sizePx, 10.24); // base / ratio²
    assert.equal(byName.sm.sizePx, 12.8); // base / ratio
    for (let i = 1; i < scale.length; i += 1) {
        const ratio = scale[i].sizePx / scale[i - 1].sizePx;
        assert.ok(Math.abs(ratio - 1.25) < 0.01, scale[i].name + ' ratio ' + ratio);
        assert.ok(scale[i].sizePx > scale[i - 1].sizePx);
    }
});

test('generateTypeScale honours a custom root size for rem values', () => {
    const h = helpers();
    const scale = h.generateTypeScale(18, 1.333, 10);
    const base = scale.find(entry => entry.name === 'base');
    assert.equal(base.sizePx, 18);
    assert.equal(base.sizeRem, 1.8);
    const lg = scale.find(entry => entry.name === 'lg');
    assert.ok(Math.abs(lg.sizePx - 23.994) < 0.01, lg.sizePx);
    assert.ok(Math.abs(lg.sizeRem - 2.3994) < 0.01, lg.sizeRem);
});

test('lineHeightRecommendation tightens as sizes grow', () => {
    const h = helpers();
    assert.equal(h.lineHeightRecommendation(12), 1.6);
    assert.equal(h.lineHeightRecommendation(16), 1.6);
    assert.equal(h.lineHeightRecommendation(17), 1.5);
    assert.equal(h.lineHeightRecommendation(20), 1.5);
    assert.equal(h.lineHeightRecommendation(21), 1.42);
    assert.equal(h.lineHeightRecommendation(34), 1.32);
    assert.equal(h.lineHeightRecommendation(60), 1.16);
    assert.equal(h.lineHeightRecommendation(84), 1.1);
    assert.equal(h.lineHeightRecommendation(120), 1.05);
    let previous = Infinity;
    for (const size of [12, 16, 20, 24, 30, 40, 55, 72, 96, 140]) {
        const lh = h.lineHeightRecommendation(size);
        assert.ok(lh <= previous, size + 'px line-height ' + lh);
        previous = lh;
    }
});

test('cssForScale emits variables and text-* classes with line-heights', () => {
    const h = helpers();
    const css = h.cssForScale(h.generateTypeScale(16, 1.25, 16));
    assert.ok(css.includes('--font-size-base: 1rem;'));
    assert.ok(css.includes('--font-size-lg: 1.25rem;'));
    assert.ok(css.includes('.text-lg {'));
    assert.ok(css.includes('font-size: 1.25rem;'));
    assert.ok(css.includes('line-height: 1.5;'));
    assert.equal(h.cssForScale([]), '');
    const rule = h.cssRuleForScaleEntry(h.generateTypeScale(16, 1.25, 16).find(e => e.name === 'base'));
    assert.ok(rule.startsWith('.text-base {'));
    assert.ok(rule.includes('line-height: 1.6;'));
});

/* ── Fluid type ───────────────────────────────────────────────── */

test('fluidType builds the expected clamp() for a classic case', () => {
    const h = helpers();
    const fluid = h.fluidType({
        minSizePx: 16, maxSizePx: 24,
        minViewportPx: 360, maxViewportPx: 1280, rootSizePx: 16
    });
    assert.equal(fluid.valid, true);
    assert.equal(fluid.clamp, 'clamp(1rem, 0.8043rem + 0.8696vw, 1.5rem)');
    assert.equal(fluid.preferred, '0.8043rem + 0.8696vw');
    assert.equal(fluid.minRem, 1);
    assert.equal(fluid.maxRem, 1.5);
    assert.ok(Math.abs(fluid.slopeVw - 0.8696) < 0.001);
});

test('fluidType handles a negative intercept and custom root size', () => {
    const h = helpers();
    const fluid = h.fluidType({
        minSizePx: 10, maxSizePx: 60,
        minViewportPx: 300, maxViewportPx: 1200, rootSizePx: 16
    });
    assert.equal(fluid.valid, true);
    assert.ok(fluid.clamp.includes('vw - '), fluid.clamp);
    const rooted = h.fluidType({
        minSizePx: 20, maxSizePx: 40,
        minViewportPx: 400, maxViewportPx: 1200, rootSizePx: 10
    });
    assert.equal(rooted.minRem, 2);
    assert.equal(rooted.maxRem, 4);
});

test('fluidType rejects viewports that do not increase', () => {
    const h = helpers();
    const fluid = h.fluidType({
        minSizePx: 16, maxSizePx: 24,
        minViewportPx: 1280, maxViewportPx: 360, rootSizePx: 16
    });
    assert.equal(fluid.valid, false);
    assert.equal(fluid.clamp, '');
    assert.equal(h.fluidCssText(fluid), '');
    assert.equal(h.fluidSizeAtViewport(
        { minSizePx: 16, maxSizePx: 24, minViewportPx: 1280, maxViewportPx: 360 }, 800), 16);
});

test('fluidSizeAtViewport interpolates linearly and clamps outside the range', () => {
    const h = helpers();
    const config = {
        minSizePx: 16, maxSizePx: 24,
        minViewportPx: 360, maxViewportPx: 1280, rootSizePx: 16
    };
    assert.equal(h.fluidSizeAtViewport(config, 200), 16);
    assert.equal(h.fluidSizeAtViewport(config, 360), 16);
    assert.equal(h.fluidSizeAtViewport(config, 820), 20);
    assert.ok(Math.abs(h.fluidSizeAtViewport(config, 800) - 19.83) < 0.01);
    assert.equal(h.fluidSizeAtViewport(config, 1280), 24);
    assert.equal(h.fluidSizeAtViewport(config, 2000), 24);
    // Defaults apply when fields are omitted.
    assert.equal(h.fluidSizeAtViewport({}, 360), 16);
});

test('fluidCssText wraps the clamp in a utility class', () => {
    const h = helpers();
    const fluid = h.fluidType({
        minSizePx: 16, maxSizePx: 24,
        minViewportPx: 360, maxViewportPx: 1280, rootSizePx: 16
    });
    assert.equal(h.fluidCssText(fluid),
        '.fluid-text {\n  font-size: clamp(1rem, 0.8043rem + 0.8696vw, 1.5rem);\n}');
    for (const preset of h.FLUID_PRESETS) {
        assert.ok(preset.maxSizePx > preset.minSizePx, preset.name);
        const generated = h.fluidType({ ...preset, minViewportPx: 360, maxViewportPx: 1280, rootSizePx: 16 });
        assert.equal(generated.valid, true, preset.name);
    }
});

/* ── Wiring ───────────────────────────────────────────────────── */

test('typography tools are wired into the Design header section', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    for (const expected of [
        'src="./src/tools/typography-tools.js"', 'href="./src/tools/typography-tools.css"',
        "id: 'typo', key: '9'", "label: 'Typography Tools'", "icon: 'Type'",
        "ids: ['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']",
        'const [showTypography, setShowTypography]', 'typo: () => setShowTypography(true)',
        'showColor || showTypography', 'setShowTypography(false);',
        "(showTypography || mountedViews.has('typo'))", '<window.DailyTypographyTools.TypographyTools',
        "label: 'Typography Tools', action: () => setShowTypography(true)"
    ]) assert.ok(index.includes(expected), expected);

    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'typography-tools.css'), 'utf8');
    assert.ok(css.includes('.tt-pairing-grid'));
    assert.ok(css.includes('@media (max-width: 640px)'));
});
