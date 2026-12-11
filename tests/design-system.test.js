const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'design-system.js'), 'utf8');

function helpers() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyDesignSystem.helpers;
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

/* ── Parsing & harmonies ──────────────────────────────────────── */

test('parseHex accepts 3/6 digit hex and rejects other input', () => {
    const h = helpers();
    assert.deepEqual(plain(h.parseHex('#4f8ef7')), { r: 79, g: 142, b: 247 });
    assert.deepEqual(plain(h.parseHex('#f00')), { r: 255, g: 0, b: 0 });
    assert.equal(h.parseHex('blue'), null);
    assert.equal(h.parseHex('#12'), null);
    assert.equal(h.parseHex(null), null);
    assert.equal(h.toHex({ r: 255, g: 0, b: 0 }), '#ff0000');
});

test('harmonyColors rotates hues for triadic and complementary', () => {
    const h = helpers();
    const triadic = h.harmonyColors('#ff0000', 'triadic');
    assert.equal(triadic[0], '#ff0000');
    assert.equal(triadic[1], '#00ff00');
    assert.equal(triadic[2], '#0000ff');
    const complement = h.harmonyColors('#ff0000', 'complementary');
    assert.deepEqual(plain(complement), ['#ff0000', '#00ffff']);
    assert.equal(h.harmonyColors('not-a-color', 'triadic'), null);
});

test('colorScale anchors step 500 at the base colour and neutralRamp runs light to dark', () => {
    const h = helpers();
    const scale = h.colorScale('#4f8ef7');
    assert.equal(scale['500'], '#4f8ef7');
    assert.equal(Object.keys(scale).length, 10);
    assert.ok(h.relativeLuminance(scale['50']) > h.relativeLuminance(scale['900']));
    assert.ok(h.relativeLuminance(scale['50']) > h.relativeLuminance(scale['500']));
    const neutral = h.neutralRamp('#4f8ef7');
    assert.equal(Object.keys(neutral).length, 10);
    assert.ok(h.contrastRatio(neutral['900'], neutral['50']) > 10);
});

/* ── Contrast ─────────────────────────────────────────────────── */

test('contrastRatio gives 21 for black on white and 1 for identical colours', () => {
    const h = helpers();
    assert.ok(Math.abs(h.contrastRatio('#000000', '#ffffff') - 21) < 0.01);
    assert.ok(Math.abs(h.contrastRatio('#4f8ef7', '#4f8ef7') - 1) < 0.001);
    assert.ok(Math.abs(h.contrastRatio('#ffffff', '#000000') - h.contrastRatio('#000000', '#ffffff')) < 0.001);
});

test('contrastChecksFor reports named pairs with AA verdicts for both themes', () => {
    const h = helpers();
    const tokens = h.buildTokens(null);
    const light = h.contrastChecksFor(tokens, false);
    const dark = h.contrastChecksFor(tokens, true);
    assert.ok(light.length >= 5);
    const textOnSurface = light.find(c => c.name === 'Text on surface');
    assert.ok(textOnSurface.passAA, JSON.stringify(textOnSurface));
    const darkText = dark.find(c => c.name === 'Text on surface');
    assert.ok(darkText.passAA, JSON.stringify(darkText));
    assert.notEqual(light[0].bg, dark[0].bg);
    light.forEach(c => {
        assert.equal(typeof c.ratio, 'number');
        assert.equal(c.passAA, c.ratio >= 4.5);
    });
});

/* ── Foundations & tokens ─────────────────────────────────────── */

test('sanitizeFoundations falls back for invalid colour, fonts, harmony and clamps spacing', () => {
    const h = helpers();
    const clean = h.sanitizeFoundations({ baseColor: 'nope', harmony: 'rainbow', fontHeading: 'Comic Sans', spacingBase: 99, radiusStyle: 'blob', shadowDepth: 'deep' });
    assert.equal(clean.baseColor, h.DEFAULT_FOUNDATIONS.baseColor);
    assert.equal(clean.harmony, 'triadic');
    assert.equal(clean.fontHeading, h.DEFAULT_FOUNDATIONS.fontHeading);
    assert.equal(clean.fontBody, 'Inter');
    assert.equal(clean.spacingBase, 16);
    assert.equal(clean.radiusStyle, 'soft');
    assert.equal(clean.shadowDepth, 'soft');
});

test('buildTokens derives roles, scales, fonts, radius, shadow and spacing', () => {
    const h = helpers();
    const tokens = h.buildTokens({ baseColor: '#ff0000', harmony: 'triadic', fontHeading: 'Fraunces', fontBody: 'DM Sans', spacingBase: 4, radiusStyle: 'round', shadowDepth: 'flat' });
    assert.equal(tokens.color.primary, '#ff0000');
    assert.equal(tokens.color.secondary, '#00ff00');
    assert.equal(tokens.color.accent, '#0000ff');
    assert.equal(tokens.color.primaryScale['500'], '#ff0000');
    assert.equal(tokens.font.heading, 'Fraunces');
    assert.ok(tokens.font.bodyStack.includes('DM Sans'));
    assert.equal(tokens.radius.md, '20px');
    assert.equal(tokens.shadow.card, 'none');
    assert.equal(tokens.space.md, '12px');
    assert.equal(tokens.space['2xl'], '32px');
    assert.equal(tokens.color.surface, '#ffffff');
    assert.notEqual(tokens.color.surfaceDark, tokens.color.surface);
});

test('radiusFor, shadowFor and spacingFor map every style', () => {
    const h = helpers();
    assert.equal(h.radiusFor('sharp').md, '4px');
    assert.equal(h.radiusFor('pill').md, '9999px');
    assert.equal(h.radiusFor('unknown').md, h.radiusFor('soft').md);
    assert.equal(h.shadowFor('flat').raised, 'none');
    assert.ok(h.shadowFor('elevation').card.includes('rgba'));
    assert.equal(h.spacingFor(8).lg, '32px');
    assert.equal(h.spacingFor(2).xs, '2px');
});

/* ── Exports ──────────────────────────────────────────────────── */

test('token exports produce CSS variables, SCSS, Tailwind and design-tokens JSON', () => {
    const h = helpers();
    const tokens = h.buildTokens({ baseColor: '#4f8ef7', harmony: 'complementary', spacingBase: 8 });

    const css = h.tokensToCssVariables(tokens);
    assert.ok(css.startsWith(':root {'));
    assert.ok(css.includes('--color-primary: #4f8ef7;'));
    assert.ok(css.includes('--color-neutral-900:'));
    assert.ok(css.includes('--font-heading:'));
    assert.ok(css.includes('--radius-md:'));
    assert.ok(css.includes('--space-lg: 32px;'));

    const scss = h.tokensToScss(tokens);
    assert.ok(scss.includes('$color-primary: #4f8ef7;'));
    assert.ok(scss.includes('$font-body:'));

    const tailwind = h.tokensToTailwind(tokens);
    assert.ok(tailwind.includes('module.exports'));
    assert.ok(tailwind.includes("primary: {"));
    assert.ok(tailwind.includes("DEFAULT: '#4f8ef7'"));
    assert.ok(tailwind.includes('fontFamily'));
    assert.ok(tailwind.includes('boxShadow'));

    const parsed = JSON.parse(h.tokensToDesignTokensJson(tokens));
    assert.equal(parsed.color.primary.$value, '#4f8ef7');
    assert.equal(parsed.color.primary.$type, 'color');
    assert.equal(parsed.color.neutral['900'].$type, 'color');
    assert.equal(parsed.borderRadius.md.$type, 'dimension');
    assert.equal(parsed.boxShadow.card.$type, 'shadow');
    assert.equal(parsed.fontFamily.heading.$type, 'fontFamily');
    assert.ok(Array.isArray(parsed.fontFamily.heading.$value));
});

test('sanitizeKit rejects nameless kits and sanitizes foundations', () => {
    const h = helpers();
    assert.equal(h.sanitizeKit(null), null);
    assert.equal(h.sanitizeKit({ foundations: {} }), null);
    const kit = h.sanitizeKit({ name: '  Rebrand  ', foundations: { baseColor: '#ff0000', spacingBase: 4 } });
    assert.equal(kit.name, 'Rebrand');
    assert.equal(kit.foundations.baseColor, '#ff0000');
    assert.equal(kit.foundations.spacingBase, 4);
    assert.ok(typeof kit.id === 'string' && kit.id.length > 0);
});

/* ── App wiring ───────────────────────────────────────────────── */

test('index.html loads and registers the Design System Studio', () => {
    const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(index.includes('src="./src/tools/design-system.js"'));
    assert.ok(index.includes('href="./src/tools/design-system.css"'));
    assert.ok(index.includes('DailyDesignSystem.DesignSystemStudio'));
    assert.ok(index.includes('showDesignSystem'));
    assert.ok(index.includes("id: 'designsystem'"));
    assert.ok(index.includes("'designsystem': showDesignSystem") || index.includes('designsystem: showDesignSystem'));
    const server = fs.readFileSync(path.join(__dirname, '..', 'Backend', 'server.js'), 'utf8');
    assert.ok(server.includes("'/src/tools/design-system.js': 'src/tools/design-system.js'"));
    assert.ok(server.includes("'/src/tools/design-system.css': 'src/tools/design-system.css'"));
});
