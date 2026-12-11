const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'effects-tools.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyEffectsTools.helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── Colour helpers ───────────────────────────────────────────── */

test('hex parsing, rgba strings and shading behave predictably', () => {
    const h = helpers();
    assert.deepEqual(plain(h.parseHex('#4f8ef7')), { r: 79, g: 142, b: 247 });
    assert.deepEqual(plain(h.parseHex('#F00')), { r: 255, g: 0, b: 0 });
    assert.equal(h.parseHex('blue'), null);
    assert.equal(h.rgbaString('#4f8ef7', 0.35), 'rgba(79, 142, 247, 0.35)');
    assert.equal(h.rgbaString('#000000', 1), 'rgba(0, 0, 0, 1)');
    assert.equal(h.shadeColor('#808080', -0.2), '#666666');
    assert.equal(h.shadeColor('#808080', 0.5), '#c0c0c0');
    assert.equal(h.shadeColor('#ffffff', 0.5), '#ffffff');
    assert.equal(h.shadeColor('#000000', -0.5), '#000000');
    assert.equal(h.normalizeHex('junk', '#123456'), '#123456');
    assert.equal(h.normalizeHex('#ABC'), '#aabbcc');
});

/* ── Shadows ──────────────────────────────────────────────────── */

test('buildBoxShadow renders one and many layers', () => {
    const h = helpers();
    assert.equal(
        h.buildBoxShadow([{ x: 0, y: 8, blur: 24, spread: 0, color: '#101828', alpha: 12 }]),
        '0px 8px 24px 0px rgba(16, 24, 40, 0.12)');
    const layered = h.buildBoxShadow([
        { x: 0, y: 1, blur: 2, spread: 0, color: '#000000', alpha: 14 },
        { x: 0, y: 8, blur: 24, spread: -4, color: '#4f8ef7', alpha: 20, inset: true }
    ]);
    assert.ok(layered.includes(',\n  '));
    assert.ok(layered.includes('inset 0px 8px 24px -4px rgba(79, 142, 247, 0.2)'));
    assert.equal(
        h.shadowCssText([{ x: 0, y: 8, blur: 24, spread: 0, color: '#101828', alpha: 12 }]),
        'box-shadow: 0px 8px 24px 0px rgba(16, 24, 40, 0.12);');
    // Empty/invalid input falls back to a usable default shadow.
    assert.ok(h.buildBoxShadow([]).includes('rgba(16, 24, 40, 0.12)'));
    assert.ok(h.buildBoxShadow(null).includes('24px'));
});

test('shadow presets are layered, categorised, and valid', () => {
    const h = helpers();
    assert.ok(h.SHADOW_PRESETS.length >= 10);
    const categories = new Set(h.SHADOW_PRESETS.map(p => p.category));
    assert.ok(categories.has('Soft'));
    assert.ok(categories.has('Elevation'));
    const names = new Set();
    for (const preset of h.SHADOW_PRESETS) {
        assert.ok(!names.has(preset.name), preset.name);
        names.add(preset.name);
        assert.ok(preset.layers.length >= 2, preset.name + ' should be layered');
        for (const layer of preset.layers) {
            assert.ok(layer.alpha >= 0 && layer.alpha <= 100, preset.name);
            assert.ok(layer.blur >= 0, preset.name);
            assert.ok(h.parseHex(layer.color), preset.name);
        }
        const css = h.buildBoxShadow(preset.layers);
        assert.ok(css.includes('rgba('), preset.name);
        assert.ok(!css.includes('NaN'), preset.name);
    }
    // Higher elevations cast larger, softer shadows than lower ones.
    const shadowOf = name => h.SHADOW_PRESETS.find(p => p.name === name);
    const blurSum = preset => preset.layers.reduce((sum, l) => sum + l.blur, 0);
    assert.ok(blurSum(shadowOf('Elevation 4')) > blurSum(shadowOf('Elevation 1')));
    assert.ok(blurSum(shadowOf('Elevation 2')) > blurSum(shadowOf('Elevation 1')));
});

/* ── Border radius ────────────────────────────────────────────── */

test('formatBorderRadius collapses equal corners in CSS shorthand order', () => {
    const h = helpers();
    assert.equal(h.formatBorderRadius({ tl: 16, tr: 16, br: 16, bl: 16 }), '16px');
    assert.equal(h.formatBorderRadius({ tl: 999, tr: 999, br: 999, bl: 999 }), '999px');
    assert.equal(h.formatBorderRadius({ tl: 48, tr: 0, br: 48, bl: 0 }), '48px 0px');
    assert.equal(h.formatBorderRadius({ tl: 10, tr: 20, br: 30, bl: 20 }), '10px 20px 30px');
    assert.equal(h.formatBorderRadius({ tl: 1, tr: 2, br: 3, bl: 4 }), '1px 2px 3px 4px');
    assert.equal(h.borderRadiusCss({ tl: 16, tr: 16, br: 16, bl: 16 }), 'border-radius: 16px;');
    assert.equal(h.formatBorderRadius(null), '0px');
});

test('radius presets cover symmetric and asymmetric shapes', () => {
    const h = helpers();
    const names = plain(h.RADIUS_PRESETS.map(p => p.name));
    for (const expected of ['None', 'Soft', 'Pill', 'Arch', 'Leaf']) assert.ok(names.includes(expected), expected);
    for (const preset of h.RADIUS_PRESETS) {
        const css = h.formatBorderRadius(preset.corners);
        assert.ok(css.endsWith('px') || css.includes('px '), preset.name);
        assert.ok(!css.includes('NaN'), preset.name);
    }
});

/* ── Glassmorphism ────────────────────────────────────────────── */

test('buildGlassCss emits tinted, blurred, saturated glass', () => {
    const h = helpers();
    const css = h.buildGlassCss({
        color: '#ffffff', alpha: 18, blur: 16, saturate: 180,
        borderAlpha: 35, radius: 20, shadowAlpha: 12
    });
    assert.ok(css.startsWith('.glass-card {'));
    assert.ok(css.includes('background: rgba(255, 255, 255, 0.18);'));
    assert.ok(css.includes('backdrop-filter: blur(16px) saturate(180%);'));
    assert.ok(css.includes('-webkit-backdrop-filter: blur(16px) saturate(180%);'));
    assert.ok(css.includes('border: 1px solid rgba(255, 255, 255, 0.35);'));
    assert.ok(css.includes('border-radius: 20px;'));
    assert.ok(css.includes('box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);'));

    const tinted = h.buildGlassCss({ color: '#4f8ef7', alpha: 25, blur: 8, saturate: 140, borderAlpha: 10, radius: 12, shadowAlpha: 20 });
    assert.ok(tinted.includes('rgba(79, 142, 247, 0.25)'));
    // Border is never more transparent than the tint itself.
    assert.ok(tinted.includes('border: 1px solid rgba(79, 142, 247, 0.25);'));
});

/* ── Neumorphism ──────────────────────────────────────────────── */

test('neumorphism colours are derived from the surface colour', () => {
    const h = helpers();
    const colors = h.neumorphismColors({ surface: '#e0e5ec', intensity: 70 });
    assert.equal(colors.surface, '#e0e5ec');
    assert.equal(colors.light, '#eceff3');
    assert.equal(colors.dark, '#b4b8be');
    assert.equal(colors.alpha, 0.7);
    const stronger = h.neumorphismColors({ surface: '#e0e5ec', intensity: 95 });
    assert.ok(h.parseHex(stronger.dark));
    assert.notEqual(stronger.dark, colors.dark);
});

test('buildNeumorphismCss places light and dark shadows per direction', () => {
    const h = helpers();
    const base = { surface: '#e0e5ec', distance: 14, blur: 28, intensity: 70, direction: 'top-left', pressed: false, radius: 24 };
    const css = h.buildNeumorphismCss(base);
    assert.ok(css.includes('background: #e0e5ec;'));
    assert.ok(css.includes('border-radius: 24px;'));
    assert.ok(css.includes('-14px -14px 28px rgba(236, 239, 243, 0.85)'));
    assert.ok(css.includes('14px 14px 28px rgba(180, 184, 190, 0.7)'));

    const bottomRight = h.buildNeumorphismCss({ ...base, direction: 'bottom-right' });
    assert.ok(bottomRight.includes('14px 14px 28px rgba(236, 239, 243, 0.85)'));
    assert.ok(bottomRight.includes('-14px -14px 28px rgba(180, 184, 190, 0.7)'));

    const pressed = h.buildNeumorphismCss({ ...base, pressed: true });
    assert.ok(pressed.includes('inset -14px -14px 28px'));
    assert.ok(pressed.includes('inset 14px 14px 28px'));
});

/* ── Blobs & waves ────────────────────────────────────────────── */

test('blobPath is deterministic per seed and respects point count', () => {
    const h = helpers();
    const config = { points: 8, variance: 35, seed: 7 };
    const first = h.blobPath(config);
    assert.equal(h.blobPath(config), first);
    assert.notEqual(h.blobPath({ ...config, seed: 8 }), first);
    assert.notEqual(h.blobPath({ ...config, points: 5 }), first);
    assert.ok(first.startsWith('M'));
    assert.ok(first.endsWith(' Z'));
    assert.equal(first.split('Q').length - 1, 8);
    assert.equal(h.blobPath({ ...config, points: 5 }).split('Q').length - 1, 5);
});

test('blobPath with zero variance is a true circle of points', () => {
    const h = helpers();
    const points = h.blobPoints({ points: 8, variance: 0, seed: 99 });
    assert.equal(points.length, 8);
    for (const point of points) {
        const distance = Math.hypot(point.x - 50, point.y - 50);
        assert.ok(Math.abs(distance - 38) < 0.1, 'distance ' + distance);
    }
    // Every preset generates a closed smooth path.
    for (const preset of h.BLOB_PRESETS) {
        const path = h.blobPath(preset);
        assert.ok(path.startsWith('M') && path.endsWith(' Z'), preset.name);
        assert.equal(path.split('Q').length - 1, preset.points, preset.name);
    }
});

test('blobSvg and data URIs carry the fill colour encoded', () => {
    const h = helpers();
    const svg = h.blobSvg({ points: 8, variance: 35, seed: 7 }, '#4f8ef7');
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'));
    assert.ok(svg.includes('fill="#4f8ef7"'));
    const uri = h.encodeSvgDataUri(svg);
    assert.ok(uri.startsWith('url("data:image/svg+xml,%3Csvg'));
    assert.ok(uri.includes('%234f8ef7'));
});

test('waveDividerPath builds smooth and angular dividers', () => {
    const h = helpers();
    const smooth = h.waveDividerPath({ amplitude: 70, waves: 3, phase: 0, style: 'smooth' });
    assert.ok(smooth.startsWith('M0,160'));
    assert.ok(smooth.includes('Q'));
    assert.ok(smooth.endsWith('L1440,320 L0,320 Z'));

    const angular = h.waveDividerPath({ amplitude: 70, waves: 3, phase: 0, style: 'angular' });
    assert.ok(!angular.includes('Q'));
    assert.ok(angular.includes('L'));
    assert.ok(angular.endsWith('L1440,320 L0,320 Z'));

    const flipped = h.waveDividerPath({ amplitude: 70, waves: 3, phase: Math.PI / 2, style: 'smooth', flip: true });
    assert.ok(flipped.startsWith('M0,90'), flipped.slice(0, 20));
    assert.ok(flipped.endsWith('L1440,0 L0,0 Z'));

    const flat = h.waveDividerPath({ amplitude: 0, waves: 3, style: 'angular' });
    assert.ok(flat.includes('L1440,160'), flat.slice(0, 80));

    for (const preset of h.WAVE_PRESETS) {
        const path = h.waveDividerPath(preset);
        assert.ok(path.startsWith('M'), preset.name);
        assert.ok(path.endsWith('Z'), preset.name);
        assert.ok(!path.includes('NaN'), preset.name);
    }
    const svg = h.waveSvg({ amplitude: 70, waves: 3, style: 'smooth' }, '#f76f6f');
    assert.ok(svg.includes('preserveAspectRatio="none"'));
    assert.ok(svg.includes('fill="#f76f6f"'));
});

/* ── Patterns ─────────────────────────────────────────────────── */

test('patternCss builds dots, grid and stripes backgrounds', () => {
    const h = helpers();
    const dots = h.patternCss({ type: 'dots', foreground: '#17202b', background: '#ffffff', tileSize: 24, thickness: 3 });
    assert.equal(dots.backgroundColor, '#ffffff');
    assert.equal(dots.backgroundImage, 'radial-gradient(circle, #17202b 3px, transparent 3.5px)');
    assert.equal(dots.backgroundSize, '24px 24px');

    const grid = h.patternCss({ type: 'grid', foreground: '#17202b', background: '#ffffff', tileSize: 28, thickness: 1 });
    assert.ok(grid.backgroundImage.includes('linear-gradient(#17202b 1px, transparent 1px)'));
    assert.ok(grid.backgroundImage.includes('linear-gradient(90deg, #17202b 1px, transparent 1px)'));
    assert.equal(grid.backgroundSize, '28px 28px');

    const stripes = h.patternCss({ type: 'stripes', foreground: '#17202b', background: '#f7c35a', tileSize: 28, thickness: 10, angle: 45 });
    assert.equal(stripes.backgroundImage,
        'repeating-linear-gradient(45deg, #17202b 0px, #17202b 10px, transparent 10px, transparent 28px)');
    assert.equal(stripes.backgroundSize, 'auto');
    // The CSS text omits background-size for repeating gradients.
    const stripesText = h.patternCssText({ type: 'stripes', foreground: '#17202b', background: '#f7c35a', tileSize: 28, thickness: 10, angle: 45 });
    assert.ok(!stripesText.includes('background-size'));
});

test('patternSvg emits seamless tiles for every type', () => {
    const h = helpers();
    const dots = h.patternSvg({ type: 'dots', foreground: '#17202b', background: '#ffffff', tileSize: 24, thickness: 3 });
    assert.ok(dots.includes('<circle cx="12" cy="12" r="3" fill="#17202b"/>'));

    const grid = h.patternSvg({ type: 'grid', foreground: '#17202b', background: '#ffffff', tileSize: 28, thickness: 1 });
    assert.ok(grid.includes('M0 0H28M0 0V28'));
    assert.ok(grid.includes('stroke="#17202b"'));

    const stripes = h.patternSvg({ type: 'stripes', foreground: '#17202b', background: '#f7c35a', tileSize: 28, thickness: 10, angle: 45 });
    assert.ok(stripes.includes('patternTransform="rotate(45)"'));
    assert.ok(stripes.includes('fill="url(#stripe)"'));

    const noise = h.patternSvg({ type: 'noise', foreground: '#17202b', background: '#ffffff', tileSize: 180, noiseFrequency: 0.9, noiseSeed: 7, noiseOpacity: 0.35 });
    assert.ok(noise.includes('<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7"/>'));
    assert.ok(noise.includes('opacity="0.35"'));

    const noiseCss = h.patternCss({ type: 'noise', background: '#ffffff', tileSize: 180, noiseFrequency: 0.9, noiseSeed: 7, noiseOpacity: 0.35 });
    assert.ok(noiseCss.backgroundImage.startsWith('url("data:image/svg+xml,'));
    assert.equal(noiseCss.backgroundSize, '180px 180px');
});

test('pattern presets cover all types with valid configs', () => {
    const h = helpers();
    const types = new Set(h.PATTERN_PRESETS.map(p => p.type));
    assert.deepEqual([...types].sort(), ['dots', 'grid', 'noise', 'stripes']);
    for (const preset of h.PATTERN_PRESETS) {
        const cssText = h.patternCssText(preset);
        assert.ok(cssText.startsWith('.pattern {'), preset.name);
        assert.ok(cssText.includes('background-color:'), preset.name);
        assert.ok(h.patternSvg(preset).includes('<svg'), preset.name);
        assert.ok(!cssText.includes('NaN'), preset.name);
    }
    // Unknown types fall back to dots rather than breaking.
    assert.ok(h.patternCss({ type: 'plaid' }).backgroundImage.includes('radial-gradient'));
});

/* ── Wiring ───────────────────────────────────────────────────── */

test('visual effects are wired into the Design header section', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    for (const expected of [
        'src="./src/tools/effects-tools.js"', 'href="./src/tools/effects-tools.css"',
        "id: 'effects', key: '-'", "label: 'Visual Effects'", "icon: 'Sparkles'",
        "ids: ['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']",
        'const [showEffects, setShowEffects]', 'effects: () => setShowEffects(true)',
        'showLayout || showEffects', 'setShowEffects(false);',
        "(showEffects || mountedViews.has('effects'))", '<window.DailyEffectsTools.VisualEffects',
        "label: 'Visual Effects', action: () => setShowEffects(true)"
    ]) assert.ok(index.includes(expected), expected);

    const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'effects-tools.css'), 'utf8');
    assert.ok(css.includes('.fx-shadow-stage'));
    assert.ok(css.includes('@media (max-width: 640px)'));
});
