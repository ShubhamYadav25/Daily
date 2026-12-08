/*
 * Daily. — Visual Effects Generators
 * ------------------------------------------------------------------
 * Layered realistic box-shadow generator (soft & elevation
 * presets, multi-layer editor) · border-radius, glassmorphism and
 * neumorphism generators · blob & wave SVG shape makers ·
 * seamless pattern generator (dots, grid, stripes, noise) as
 * CSS or SVG backgrounds.
 *
 * The module is a plain script loaded before React boots and
 * exposes `window.DailyEffectsTools`. All string building, shape
 * maths and data live in `helpers` as small pure functions so
 * they can be unit tested in Node (see effects-tools.test.js).
 * The React panel at the bottom is the only DOM-aware part.
 */
(function () {
    'use strict';

    var h = function (type, props) {
        return window.React.createElement.apply(window.React, arguments);
    };

    /* ══════════════════════════════════════════════════════════
       PURE HELPERS
       ══════════════════════════════════════════════════════════ */

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function roundTo(value, digits) {
        var factor = Math.pow(10, digits);
        return Math.round(Number(value) * factor) / factor;
    }

    function formatNumber(value) {
        return String(roundTo(value, 4));
    }

    function finiteOr(value, fallback) {
        var number = Number(value);
        return Number.isFinite(number) ? number : fallback;
    }

    function intInRange(value, fallback, min, max) {
        return clamp(Math.round(finiteOr(value, fallback)), min, max);
    }

    function pickWhitelisted(value, allowed, fallback) {
        var wanted = String(value == null ? '' : value);
        return allowed.indexOf(wanted) >= 0 ? wanted : fallback;
    }

    function parseHex(input) {
        var text = String(input == null ? '' : input).trim().toLowerCase();
        var match = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
        if (!match) return null;
        var digits = match[1];
        if (digits.length === 3) {
            return {
                r: parseInt(digits[0] + digits[0], 16),
                g: parseInt(digits[1] + digits[1], 16),
                b: parseInt(digits[2] + digits[2], 16)
            };
        }
        return {
            r: parseInt(digits.slice(0, 2), 16),
            g: parseInt(digits.slice(2, 4), 16),
            b: parseInt(digits.slice(4, 6), 16)
        };
    }

    function toHex(rgb) {
        function part(value) {
            var text = clamp(Math.round(Number(value) || 0), 0, 255).toString(16);
            return text.length < 2 ? '0' + text : text;
        }
        return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b);
    }

    function normalizeHex(input, fallback) {
        var parsed = parseHex(input);
        return parsed ? toHex(parsed) : (fallback || '#000000');
    }

    function rgbaString(input, alpha) {
        var rgb = parseHex(input) || { r: 0, g: 0, b: 0 };
        return 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' +
            formatNumber(clamp(finiteOr(alpha, 1), 0, 1)) + ')';
    }

    /* amount: -1 (pure black) … 0 (unchanged) … 1 (pure white) */
    function shadeColor(input, amount) {
        var rgb = parseHex(input);
        if (!rgb) return normalizeHex(input);
        var t = clamp(finiteOr(amount, 0), -1, 1);
        var target = t < 0 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
        var mix = Math.abs(t);
        return toHex({
            r: Math.round(rgb.r + (target.r - rgb.r) * mix),
            g: Math.round(rgb.g + (target.g - rgb.g) * mix),
            b: Math.round(rgb.b + (target.b - rgb.b) * mix)
        });
    }

    function seededRandom(seed) {
        var state = (Math.abs(Math.round(finiteOr(seed, 1))) || 1) >>> 0;
        return function () {
            state = (state * 1664525 + 1013904223) >>> 0;
            return state / 4294967296;
        };
    }

    /* ── Shadows ── */

    function shadowLayerToCss(layer) {
        var item = layer || {};
        var prefix = item.inset ? 'inset ' : '';
        return prefix +
            intInRange(item.x, 0, -200, 200) + 'px ' +
            intInRange(item.y, 0, -200, 300) + 'px ' +
            intInRange(item.blur, 0, 0, 400) + 'px ' +
            intInRange(item.spread, 0, -100, 200) + 'px ' +
            rgbaString(item.color, finiteOr(item.alpha, 100) / 100);
    }

    function buildBoxShadow(layers) {
        var list = (Array.isArray(layers) && layers.length ? layers : [{ x: 0, y: 8, blur: 24, spread: 0, color: '#101828', alpha: 12 }])
            .map(shadowLayerToCss);
        return list.join(',\n  ');
    }

    function shadowCssText(layers) {
        return 'box-shadow: ' + buildBoxShadow(layers) + ';';
    }

    function layer(x, y, blur, spread, color, alpha, inset) {
        return {
            x: x, y: y, blur: blur, spread: spread,
            color: color, alpha: alpha, inset: !!inset
        };
    }

    var SHADOW_PRESETS = [
        {
            name: 'Whisper', category: 'Soft',
            layers: [layer(0, 1, 2, 0, '#101828', 6), layer(0, 4, 8, 0, '#101828', 5), layer(0, 12, 24, 0, '#101828', 7)]
        },
        {
            name: 'Cloud', category: 'Soft',
            layers: [layer(0, 2, 4, 0, '#101828', 4), layer(0, 8, 16, 0, '#101828', 5), layer(0, 24, 48, 0, '#101828', 8)]
        },
        {
            name: 'Velvet', category: 'Soft',
            layers: [layer(0, 4, 10, 0, '#101828', 5), layer(0, 16, 32, 0, '#101828', 7), layer(0, 40, 80, 0, '#101828', 12)]
        },
        {
            name: 'Felt (inset)', category: 'Soft',
            layers: [layer(0, 2, 6, 0, '#101828', 10, true), layer(0, -1, 4, 0, '#ffffff', 55, true)]
        },
        {
            name: 'Studio', category: 'Layered',
            layers: [layer(0, 8, 16, 0, '#101828', 4), layer(0, 24, 40, 0, '#101828', 10), layer(0, 64, 96, 0, '#101828', 14)]
        },
        {
            name: 'Elevation 1', category: 'Elevation',
            layers: [layer(0, 1, 1, 0, '#000000', 14), layer(0, 2, 2, 0, '#000000', 10)]
        },
        {
            name: 'Elevation 2', category: 'Elevation',
            layers: [layer(0, 2, 2, 0, '#000000', 14), layer(0, 4, 8, 0, '#000000', 10)]
        },
        {
            name: 'Elevation 3', category: 'Elevation',
            layers: [layer(0, 4, 6, 0, '#000000', 14), layer(0, 10, 20, 0, '#000000', 12), layer(0, 16, 32, 0, '#000000', 8)]
        },
        {
            name: 'Elevation 4', category: 'Elevation',
            layers: [layer(0, 8, 12, 0, '#000000', 14), layer(0, 24, 40, 0, '#000000', 12), layer(0, 48, 72, 0, '#000000', 10)]
        },
        {
            name: 'Linkedin-ish lift', category: 'Elevation',
            layers: [layer(0, 0, 0, 1, '#101828', 8), layer(0, 4, 8, 0, '#101828', 10), layer(0, 12, 24, 0, '#101828', 6)]
        },
        {
            name: 'Blue glow', category: 'Layered',
            layers: [layer(0, 4, 16, 0, '#4f8ef7', 35), layer(0, 8, 32, 0, '#4f8ef7', 22)]
        },
        {
            name: 'Sunset glow', category: 'Layered',
            layers: [layer(0, 4, 16, 0, '#f76f6f', 35), layer(0, 10, 36, 0, '#fb923c', 22)]
        }
    ];

    /* ── Border radius ── */

    function formatBorderRadius(corners) {
        var c = corners || {};
        var tl = intInRange(c.tl, 0, 0, 999);
        var tr = intInRange(c.tr, tl, 0, 999);
        var br = intInRange(c.br, tl, 0, 999);
        var bl = intInRange(c.bl, tr, 0, 999);
        if (tl === tr && tr === br && br === bl) return tl + 'px';
        if (tl === br && tr === bl) return tl + 'px ' + tr + 'px';
        if (tr === bl) return tl + 'px ' + tr + 'px ' + br + 'px';
        return tl + 'px ' + tr + 'px ' + br + 'px ' + bl + 'px';
    }

    function borderRadiusCss(corners) {
        return 'border-radius: ' + formatBorderRadius(corners) + ';';
    }

    var RADIUS_PRESETS = [
        { name: 'None', corners: { tl: 0, tr: 0, br: 0, bl: 0 } },
        { name: 'Soft', corners: { tl: 8, tr: 8, br: 8, bl: 8 } },
        { name: 'Rounded', corners: { tl: 16, tr: 16, br: 16, bl: 16 } },
        { name: 'Squircle-ish', corners: { tl: 32, tr: 32, br: 32, bl: 32 } },
        { name: 'Pill', corners: { tl: 999, tr: 999, br: 999, bl: 999 } },
        { name: 'Arch', corners: { tl: 999, tr: 999, br: 0, bl: 0 } },
        { name: 'Leaf', corners: { tl: 0, tr: 48, br: 0, bl: 48 } },
        { name: 'Teardrop', corners: { tl: 0, tr: 52, br: 52, bl: 52 } }
    ];

    /* ── Glassmorphism ── */

    function buildGlassCss(config) {
        var cfg = config || {};
        var color = normalizeHex(cfg.color, '#ffffff');
        var alpha = clamp(finiteOr(cfg.alpha, 18), 0, 100) / 100;
        var borderAlpha = clamp(finiteOr(cfg.borderAlpha, 35), 0, 100) / 100;
        var blur = roundTo(clamp(finiteOr(cfg.blur, 16), 0, 100), 2);
        var saturate = intInRange(cfg.saturate, 180, 0, 400);
        var radius = intInRange(cfg.radius, 20, 0, 999);
        var shadowAlpha = clamp(finiteOr(cfg.shadowAlpha, 12), 0, 100) / 100;
        var lines = [
            '.glass-card {',
            '  background: ' + rgbaString(color, alpha) + ';',
            '  backdrop-filter: blur(' + formatNumber(blur) + 'px) saturate(' + saturate + '%);',
            '  -webkit-backdrop-filter: blur(' + formatNumber(blur) + 'px) saturate(' + saturate + '%);',
            '  border: 1px solid ' + rgbaString(color, Math.max(borderAlpha, alpha)) + ';',
            '  border-radius: ' + radius + 'px;',
            '  box-shadow: 0 8px 32px rgba(0, 0, 0, ' + formatNumber(shadowAlpha) + ');',
            '}'
        ];
        return lines.join('\n');
    }

    /* ── Neumorphism ── */

    var NEU_DIRECTION_SIGNS = {
        'top-left': { lightX: -1, lightY: -1 },
        'top-right': { lightX: 1, lightY: -1 },
        'bottom-left': { lightX: -1, lightY: 1 },
        'bottom-right': { lightX: 1, lightY: 1 }
    };

    function neumorphismColors(config) {
        var cfg = config || {};
        var surface = normalizeHex(cfg.surface, '#e0e5ec');
        var factor = clamp(finiteOr(cfg.intensity, 70), 0, 100) / 100;
        return {
            surface: surface,
            light: shadeColor(surface, 0.55 * factor),
            dark: shadeColor(surface, -0.28 * factor),
            alpha: roundTo(clamp(factor, 0, 1), 2)
        };
    }

    function neumorphismShadow(config) {
        var cfg = config || {};
        var colors = neumorphismColors(cfg);
        var signs = NEU_DIRECTION_SIGNS[pickWhitelisted(cfg.direction, Object.keys(NEU_DIRECTION_SIGNS), 'top-left')];
        var distance = intInRange(cfg.distance, 14, 0, 60);
        var blur = intInRange(cfg.blur, 28, 0, 200);
        var inset = cfg.pressed ? 'inset ' : '';
        var light = inset + (signs.lightX * distance) + 'px ' + (signs.lightY * distance) + 'px ' + blur + 'px ' +
            rgbaString(colors.light, Math.min(1, colors.alpha + 0.15));
        var dark = inset + (-signs.lightX * distance) + 'px ' + (-signs.lightY * distance) + 'px ' + blur + 'px ' +
            rgbaString(colors.dark, colors.alpha);
        return { shadow: light + ',\n    ' + dark, colors: colors, distance: distance, blur: blur };
    }

    function buildNeumorphismCss(config) {
        var cfg = config || {};
        var result = neumorphismShadow(cfg);
        var radius = intInRange(cfg.radius, 24, 0, 999);
        return '.neu-card {\n' +
            '  background: ' + result.colors.surface + ';\n' +
            '  border-radius: ' + radius + 'px;\n' +
            '  box-shadow: ' + result.shadow + ';\n' +
            '}';
    }

    /* ── Blob shapes ── */

    function blobPoints(config, rng) {
        var cfg = config || {};
        var count = intInRange(cfg.points, 8, 3, 24);
        var variance = clamp(finiteOr(cfg.variance, 35), 0, 90) / 100;
        var radius = clamp(finiteOr(cfg.radius, 38), 1, 49);
        var cx = finiteOr(cfg.centerX, 50);
        var cy = finiteOr(cfg.centerY, 50);
        var random = typeof rng === 'function' ? rng : seededRandom(cfg.seed == null ? 7 : cfg.seed);
        var points = [];
        for (var i = 0; i < count; i += 1) {
            var angle = (i / count) * Math.PI * 2 - Math.PI / 2;
            var pointRadius = radius * (1 + (random() * 2 - 1) * variance);
            points.push({
                x: roundTo(cx + Math.cos(angle) * pointRadius, 2),
                y: roundTo(cy + Math.sin(angle) * pointRadius, 2)
            });
        }
        return points;
    }

    function midpoint(a, b) {
        return { x: roundTo((a.x + b.x) / 2, 2), y: roundTo((a.y + b.y) / 2, 2) };
    }

    /* Smooth closed blob through the midpoints of generated points. */
    function blobPath(config, rng) {
        var points = blobPoints(config, rng);
        if (points.length < 3) return '';
        var segments = [];
        var firstMid = midpoint(points[points.length - 1], points[0]);
        segments.push('M' + formatNumber(firstMid.x) + ',' + formatNumber(firstMid.y));
        for (var i = 0; i < points.length; i += 1) {
            var next = points[(i + 1) % points.length];
            var mid = midpoint(points[i], next);
            segments.push('Q' + formatNumber(points[i].x) + ',' + formatNumber(points[i].y) +
                ' ' + formatNumber(mid.x) + ',' + formatNumber(mid.y));
        }
        return segments.join(' ') + ' Z';
    }

    function blobSvg(config, fill) {
        var cfg = config || {};
        var color = normalizeHex(fill == null ? cfg.fill : fill, '#4f8ef7');
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
            '<path d="' + blobPath(cfg) + '" fill="' + color + '"/></svg>';
    }

    function encodeSvgDataUri(svg) {
        return 'url("data:image/svg+xml,' + encodeURIComponent(String(svg)).replace(/'/g, '%27') + '")';
    }

    var BLOB_PRESETS = [
        { name: 'Classic blob', seed: 7, points: 8, variance: 35 },
        { name: 'Pebble', seed: 3, points: 6, variance: 18 },
        { name: 'Flower', seed: 11, points: 12, variance: 42 },
        { name: 'Spiky', seed: 5, points: 10, variance: 62 },
        { name: 'Egg', seed: 21, points: 7, variance: 24 },
        { name: 'Cloud-ish', seed: 9, points: 9, variance: 50 }
    ];

    /* ── Wave shapes ── */

    function waveDividerPath(config) {
        var cfg = config || {};
        var width = intInRange(cfg.width, 1440, 100, 4000);
        var height = intInRange(cfg.height, 320, 50, 1000);
        var amplitude = clamp(finiteOr(cfg.amplitude, 70), 0, height / 2);
        var waves = clamp(finiteOr(cfg.waves, 3), 0.25, 12);
        var phase = finiteOr(cfg.phase, 0);
        var style = pickWhitelisted(cfg.style, ['smooth', 'angular'], 'smooth');
        var flip = !!cfg.flip;
        var segments = Math.max(8, Math.round(waves * 8));
        var points = [];
        for (var i = 0; i <= segments; i += 1) {
            var x = width * i / segments;
            var y = height / 2 + Math.sin(phase + (2 * Math.PI * waves * i) / segments) * amplitude;
            if (flip) y = height - y;
            points.push({ x: roundTo(x, 2), y: roundTo(clamp(y, 0, height), 2) });
        }
        var parts = [];
        if (style === 'angular') {
            points.forEach(function (point, index) {
                parts.push((index === 0 ? 'M' : 'L') + formatNumber(point.x) + ',' + formatNumber(point.y));
            });
        } else {
            parts.push('M' + formatNumber(points[0].x) + ',' + formatNumber(points[0].y));
            for (var j = 1; j < points.length - 1; j += 1) {
                var mid = midpoint(points[j], points[j + 1]);
                parts.push('Q' + formatNumber(points[j].x) + ',' + formatNumber(points[j].y) +
                    ' ' + formatNumber(mid.x) + ',' + formatNumber(mid.y));
            }
            var last = points[points.length - 1];
            parts.push('L' + formatNumber(last.x) + ',' + formatNumber(last.y));
        }
        if (flip) parts.push('L' + width + ',0 L0,0 Z');
        else parts.push('L' + width + ',' + height + ' L0,' + height + ' Z');
        return parts.join(' ');
    }

    function waveSvg(config, fill) {
        var cfg = config || {};
        var color = normalizeHex(fill == null ? cfg.fill : fill, '#4f8ef7');
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 320" preserveAspectRatio="none">' +
            '<path d="' + waveDividerPath(cfg) + '" fill="' + color + '"/></svg>';
    }

    var WAVE_PRESETS = [
        { name: 'Gentle', amplitude: 50, waves: 2, phase: 0, style: 'smooth', flip: false },
        { name: 'Rolling', amplitude: 80, waves: 3, phase: 0, style: 'smooth', flip: false },
        { name: 'Bouncy', amplitude: 90, waves: 5, phase: 1.2, style: 'smooth', flip: false },
        { name: 'Echo (angular)', amplitude: 70, waves: 4, phase: 0, style: 'angular', flip: false },
        { name: 'Top wave', amplitude: 60, waves: 3, phase: 0.6, style: 'smooth', flip: true },
        { name: 'Calm', amplitude: 24, waves: 1.5, phase: 0, style: 'smooth', flip: false }
    ];

    /* ── Patterns ── */

    var PATTERN_TYPES = ['dots', 'grid', 'stripes', 'noise'];

    function normalizedPattern(config) {
        var cfg = config || {};
        return {
            type: pickWhitelisted(cfg.type, PATTERN_TYPES, 'dots'),
            foreground: normalizeHex(cfg.foreground, '#17202b'),
            background: normalizeHex(cfg.background, '#ffffff'),
            tileSize: intInRange(cfg.tileSize, 24, 8, 400),
            thickness: roundTo(clamp(finiteOr(cfg.thickness, 2), 0.5, 60), 2),
            angle: Math.round(clamp(finiteOr(cfg.angle, 45), 0, 180)),
            noiseFrequency: roundTo(clamp(finiteOr(cfg.noiseFrequency, 0.8), 0.05, 2), 2),
            noiseSeed: intInRange(cfg.noiseSeed, 4, 0, 999),
            noiseOpacity: roundTo(clamp(finiteOr(cfg.noiseOpacity, 0.5), 0.05, 1), 2)
        };
    }

    function patternSvg(config) {
        var cfg = normalizedPattern(config);
        if (cfg.type === 'dots') {
            var radius = Math.min(cfg.thickness, cfg.tileSize / 2);
            return '<svg xmlns="http://www.w3.org/2000/svg" width="' + cfg.tileSize + '" height="' + cfg.tileSize + '">' +
                '<circle cx="' + formatNumber(cfg.tileSize / 2) + '" cy="' + formatNumber(cfg.tileSize / 2) +
                '" r="' + formatNumber(radius) + '" fill="' + cfg.foreground + '"/></svg>';
        }
        if (cfg.type === 'grid') {
            return '<svg xmlns="http://www.w3.org/2000/svg" width="' + cfg.tileSize + '" height="' + cfg.tileSize + '">' +
                '<path d="M0 0H' + cfg.tileSize + 'M0 0V' + cfg.tileSize + '" stroke="' + cfg.foreground +
                '" stroke-width="' + formatNumber(cfg.thickness) + '"/></svg>';
        }
        if (cfg.type === 'stripes') {
            return '<svg xmlns="http://www.w3.org/2000/svg" width="' + cfg.tileSize + '" height="' + cfg.tileSize + '">' +
                '<defs><pattern id="stripe" width="' + cfg.tileSize + '" height="' + cfg.tileSize +
                '" patternUnits="userSpaceOnUse" patternTransform="rotate(' + cfg.angle + ')">' +
                '<rect width="' + formatNumber(cfg.thickness) + '" height="' + cfg.tileSize +
                '" fill="' + cfg.foreground + '"/></pattern></defs>' +
                '<rect width="' + cfg.tileSize + '" height="' + cfg.tileSize + '" fill="url(#stripe)"/></svg>';
        }
        return '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
            '<filter id="noise"><feTurbulence type="fractalNoise" baseFrequency="' + formatNumber(cfg.noiseFrequency) +
            '" numOctaves="3" seed="' + cfg.noiseSeed + '"/>' +
            '<feColorMatrix type="saturate" values="0"/></filter>' +
            '<rect width="200" height="200" filter="url(#noise)" opacity="' + formatNumber(cfg.noiseOpacity) + '"/></svg>';
    }

    function patternCss(config) {
        var cfg = normalizedPattern(config);
        if (cfg.type === 'dots') {
            var radius = Math.min(cfg.thickness, cfg.tileSize / 2);
            return {
                backgroundColor: cfg.background,
                backgroundImage: 'radial-gradient(circle, ' + cfg.foreground + ' ' + formatNumber(radius) +
                    'px, transparent ' + formatNumber(radius + 0.5) + 'px)',
                backgroundSize: cfg.tileSize + 'px ' + cfg.tileSize + 'px'
            };
        }
        if (cfg.type === 'grid') {
            return {
                backgroundColor: cfg.background,
                backgroundImage: 'linear-gradient(' + cfg.foreground + ' ' + formatNumber(cfg.thickness) +
                    'px, transparent ' + formatNumber(cfg.thickness) + 'px), linear-gradient(90deg, ' +
                    cfg.foreground + ' ' + formatNumber(cfg.thickness) + 'px, transparent ' +
                    formatNumber(cfg.thickness) + 'px)',
                backgroundSize: cfg.tileSize + 'px ' + cfg.tileSize + 'px'
            };
        }
        if (cfg.type === 'stripes') {
            return {
                backgroundColor: cfg.background,
                backgroundImage: 'repeating-linear-gradient(' + cfg.angle + 'deg, ' + cfg.foreground +
                    ' 0px, ' + cfg.foreground + ' ' + formatNumber(cfg.thickness) + 'px, transparent ' +
                    formatNumber(cfg.thickness) + 'px, transparent ' + cfg.tileSize + 'px)',
                backgroundSize: 'auto'
            };
        }
        return {
            backgroundColor: cfg.background,
            backgroundImage: encodeSvgDataUri(patternSvg(cfg)),
            backgroundSize: cfg.tileSize + 'px ' + cfg.tileSize + 'px'
        };
    }

    function patternCssText(config) {
        var css = patternCss(config);
        var lines = [
            '.pattern {',
            '  background-color: ' + css.backgroundColor + ';',
            '  background-image: ' + css.backgroundImage + ';'
        ];
        if (css.backgroundSize !== 'auto') lines.push('  background-size: ' + css.backgroundSize + ';');
        lines.push('}');
        return lines.join('\n');
    }

    var PATTERN_PRESETS = [
        { name: 'Classic dots', type: 'dots', foreground: '#17202b', background: '#ffffff', tileSize: 20, thickness: 2 },
        { name: 'Blueprint', type: 'grid', foreground: '#93c5fd', background: '#1d4ed8', tileSize: 28, thickness: 1 },
        { name: 'Graph paper', type: 'grid', foreground: '#dbeafe', background: '#ffffff', tileSize: 24, thickness: 1 },
        { name: 'Bold stripes', type: 'stripes', foreground: '#17202b', background: '#f7c35a', tileSize: 28, thickness: 10, angle: 45 },
        { name: 'Fine noise', type: 'noise', foreground: '#17202b', background: '#ffffff', tileSize: 180, noiseFrequency: 0.9, noiseSeed: 7, noiseOpacity: 0.35 },
        { name: 'Denim dots', type: 'dots', foreground: '#ffffff', background: '#1e3a5f', tileSize: 18, thickness: 2 }
    ];

    /* ══════════════════════════════════════════════════════════
       REACT PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'shadows', label: 'Shadows' },
        { id: 'surfaces', label: 'Surfaces' },
        { id: 'shapes', label: 'Blobs & Waves' },
        { id: 'patterns', label: 'Patterns' }
    ];

    function Segmented(props) {
        return h('div', {
            className: 'fx-seg', role: 'group', 'aria-label': props.label || ''
        }, props.options.map(function (option) {
            var active = props.value === option.id;
            return h('button', {
                key: option.id, type: 'button', className: 'fx-seg-btn' + (active ? ' active' : ''),
                'aria-pressed': active, title: option.hint || option.label,
                onClick: function () { props.onChange(option.id); }
            }, option.label);
        }));
    }

    function SliderRow(props) {
        return h('div', { className: 'fx-slider-row' },
            h('span', { className: 'fx-slider-label' }, props.label),
            h('input', {
                type: 'range', className: 'fx-range', min: props.min, max: props.max,
                step: props.step || 1, value: props.value,
                onChange: function (event) { props.onChange(Number(event.target.value)); },
                'aria-label': props.label
            }),
            h('span', { className: 'fx-slider-value' },
                props.format ? props.format(props.value) : String(Math.round(props.value)))
        );
    }

    function ColorRow(props) {
        return h('div', { className: 'fx-color-row' },
            h('span', { className: 'fx-slider-label' }, props.label),
            h('input', {
                type: 'color', className: 'fx-picker', value: props.value,
                onChange: function (event) { props.onChange(event.target.value); },
                'aria-label': props.label + ' colour picker'
            }),
            h('code', { className: 'fx-hex' }, props.value)
        );
    }

    function VisualEffects(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;

        var tabPair = useState('shadows'); var tab = tabPair[0], setTab = tabPair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'effects') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
                if (detail.tab === 'surfaces' && ['radius', 'glass', 'neu'].indexOf(detail.mode) !== -1) setSurfaceMode(detail.mode);
                if (detail.tab === 'shapes' && ['blob', 'wave'].indexOf(detail.mode) !== -1) setShapeMode(detail.mode);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var layersPair = useState(function () {
            return SHADOW_PRESETS[1].layers.map(function (l) { return Object.assign({}, l); });
        }); var shLayers = layersPair[0], setShLayers = layersPair[1];
        var backdropPair = useState('light'); var shBackdrop = backdropPair[0], setShBackdrop = backdropPair[1];
        var surfacePair = useState('radius'); var surfaceMode = surfacePair[0], setSurfaceMode = surfacePair[1];
        var cornersPair = useState({ tl: 16, tr: 16, br: 16, bl: 16 });
        var radiusCorners = cornersPair[0], setRadiusCorners = cornersPair[1];
        var linkedPair = useState(true); var radiusLinked = linkedPair[0], setRadiusLinked = linkedPair[1];
        var glassColorPair = useState('#ffffff'); var glassColor = glassColorPair[0], setGlassColor = glassColorPair[1];
        var glassAlphaPair = useState(18); var glassAlpha = glassAlphaPair[0], setGlassAlpha = glassAlphaPair[1];
        var glassBlurPair = useState(16); var glassBlur = glassBlurPair[0], setGlassBlur = glassBlurPair[1];
        var glassSatPair = useState(180); var glassSaturate = glassSatPair[0], setGlassSaturate = glassSatPair[1];
        var glassBorderPair = useState(35); var glassBorderAlpha = glassBorderPair[0], setGlassBorderAlpha = glassBorderPair[1];
        var glassRadiusPair = useState(20); var glassRadius = glassRadiusPair[0], setGlassRadius = glassRadiusPair[1];
        var glassShadowPair = useState(12); var glassShadowAlpha = glassShadowPair[0], setGlassShadowAlpha = glassShadowPair[1];
        var neuColorPair = useState('#e0e5ec'); var neuColor = neuColorPair[0], setNeuColor = neuColorPair[1];
        var neuDistPair = useState(14); var neuDistance = neuDistPair[0], setNeuDistance = neuDistPair[1];
        var neuBlurPair = useState(28); var neuBlur = neuBlurPair[0], setNeuBlur = neuBlurPair[1];
        var neuIntPair = useState(70); var neuIntensity = neuIntPair[0], setNeuIntensity = neuIntPair[1];
        var neuDirPair = useState('top-left'); var neuDirection = neuDirPair[0], setNeuDirection = neuDirPair[1];
        var neuPressedPair = useState(false); var neuPressed = neuPressedPair[0], setNeuPressed = neuPressedPair[1];
        var neuRadiusPair = useState(24); var neuRadius = neuRadiusPair[0], setNeuRadius = neuRadiusPair[1];
        var shapeModePair = useState('blob'); var shapeMode = shapeModePair[0], setShapeMode = shapeModePair[1];
        var blobPointsPair = useState(8); var blobPointsCount = blobPointsPair[0], setBlobPointsCount = blobPointsPair[1];
        var blobVarPair = useState(35); var blobVariance = blobVarPair[0], setBlobVariance = blobVarPair[1];
        var blobSeedPair = useState(7); var blobSeed = blobSeedPair[0], setBlobSeed = blobSeedPair[1];
        var blobFillPair = useState('#4f8ef7'); var blobFill = blobFillPair[0], setBlobFill = blobFillPair[1];
        var waveAmpPair = useState(70); var waveAmplitude = waveAmpPair[0], setWaveAmplitude = waveAmpPair[1];
        var waveFreqPair = useState(3); var waveFrequency = waveFreqPair[0], setWaveFrequency = waveFreqPair[1];
        var wavePhasePair = useState(0); var wavePhase = wavePhasePair[0], setWavePhase = wavePhasePair[1];
        var waveStylePair = useState('smooth'); var waveStyle = waveStylePair[0], setWaveStyle = waveStylePair[1];
        var waveFlipPair = useState(false); var waveFlip = waveFlipPair[0], setWaveFlip = waveFlipPair[1];
        var waveFillPair = useState('#4f8ef7'); var waveFill = waveFillPair[0], setWaveFill = waveFillPair[1];
        var patTypePair = useState('dots'); var patternType = patTypePair[0], setPatternType = patTypePair[1];
        var patFgPair = useState('#17202b'); var patternFg = patFgPair[0], setPatternFg = patFgPair[1];
        var patBgPair = useState('#ffffff'); var patternBg = patBgPair[0], setPatternBg = patBgPair[1];
        var patTilePair = useState(24); var patternTile = patTilePair[0], setPatternTile = patTilePair[1];
        var patThickPair = useState(2); var patternThickness = patThickPair[0], setPatternThickness = patThickPair[1];
        var patAnglePair = useState(45); var patternAngle = patAnglePair[0], setPatternAngle = patAnglePair[1];
        var patFreqPair = useState(80); var patternFreqPct = patFreqPair[0], setPatternFreqPct = patFreqPair[1];
        var patSeedPair = useState(4); var patternSeed = patSeedPair[0], setPatternSeed = patSeedPair[1];
        var patOpacityPair = useState(50); var patternOpacity = patOpacityPair[0], setPatternOpacity = patOpacityPair[1];
        var toastPair = useState(''); var toast = toastPair[0], setToast = toastPair[1];
        var toastTimer = useRef(null);

        useEffect(function () {
            return function () { if (toastTimer.current) clearTimeout(toastTimer.current); };
        }, []);

        function notify(message) {
            setToast(message);
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(function () { setToast(''); }, 1800);
        }

        function copyText(text, label) {
            function done() { notify((label || 'Copied') + ' ✓'); }
            function fallback() {
                var area = document.createElement('textarea');
                area.value = text;
                area.style.position = 'fixed';
                area.style.opacity = '0';
                document.body.appendChild(area);
                area.select();
                try { document.execCommand('copy'); done(); }
                catch (e) { notify('Copy failed — select the text manually'); }
                document.body.removeChild(area);
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done, fallback);
            } else fallback();
        }

        function updateLayer(index, patch) {
            setShLayers(shLayers.map(function (layerItem, i) {
                return i === index ? Object.assign({}, layerItem, patch) : layerItem;
            }));
        }

        /* ── Shadows tab ── */
        function renderShadowLayer(layerItem, index) {
            return h('div', { key: index, className: 'fx-layer-card' },
                h('div', { className: 'fx-layer-head' },
                    h('span', { className: 'fx-layer-name' }, 'Layer ' + (index + 1)),
                    h('button', {
                        type: 'button',
                        className: 'fx-seg-btn' + (layerItem.inset ? ' active' : ''),
                        'aria-pressed': !!layerItem.inset,
                        onClick: function () { updateLayer(index, { inset: !layerItem.inset }); }
                    }, 'Inset'),
                    h('button', {
                        type: 'button', className: 'ibtn fx-remove-btn',
                        disabled: shLayers.length <= 1,
                        'aria-label': 'Remove shadow layer ' + (index + 1), title: 'Remove layer',
                        onClick: function () {
                            setShLayers(shLayers.filter(function (l, i) { return i !== index; }));
                        }
                    }, h(Icon, { name: 'X', size: 13 }))
                ),
                h('div', { className: 'fx-two-col' },
                    h(SliderRow, {
                        label: 'Offset X', value: layerItem.x, min: -60, max: 60,
                        onChange: function (v) { updateLayer(index, { x: v }); },
                        format: function (v) { return Math.round(v) + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Offset Y', value: layerItem.y, min: -60, max: 120,
                        onChange: function (v) { updateLayer(index, { y: v }); },
                        format: function (v) { return Math.round(v) + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Blur', value: layerItem.blur, min: 0, max: 160,
                        onChange: function (v) { updateLayer(index, { blur: v }); },
                        format: function (v) { return Math.round(v) + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Spread', value: layerItem.spread, min: -20, max: 60,
                        onChange: function (v) { updateLayer(index, { spread: v }); },
                        format: function (v) { return Math.round(v) + 'px'; }
                    })
                ),
                h('div', { className: 'fx-two-col' },
                    h(ColorRow, {
                        label: 'Colour', value: layerItem.color,
                        onChange: function (v) { updateLayer(index, { color: v }); }
                    }),
                    h(SliderRow, {
                        label: 'Alpha', value: layerItem.alpha, min: 0, max: 100,
                        onChange: function (v) { updateLayer(index, { alpha: v }); },
                        format: function (v) { return Math.round(v) + '%'; }
                    })
                )
            );
        }

        function renderShadowsTab() {
            var dark = shBackdrop === 'dark';
            return h('div', { className: 'fx-pad' },
                h('div', { className: 'fx-title' }, 'Shadow generator'),
                h('p', { className: 'fx-hint' },
                    'Realistic shadows are layered: a tight contact shadow plus wide, faint ambient light. Pick a soft or elevation preset, then tune each layer.'),
                h('div', { className: 'fx-preset-grid' }, SHADOW_PRESETS.map(function (preset) {
                    return h('button', {
                        key: preset.name, type: 'button', className: 'fx-preset',
                        'aria-label': 'Apply ' + preset.name + ' shadow preset',
                        onClick: function () {
                            setShLayers(preset.layers.map(function (l) { return Object.assign({}, l); }));
                            notify('Preset applied: ' + preset.name);
                        }
                    },
                        h('span', { className: 'fx-preset-chip' }, preset.category),
                        h('span', {
                            className: 'fx-preset-box',
                            style: { boxShadow: buildBoxShadow(preset.layers) }
                        }),
                        h('span', { className: 'fx-preset-name' }, preset.name)
                    );
                })),
                h('div', {
                    className: 'fx-shadow-stage' + (dark ? ' dark' : ''),
                    role: 'img', 'aria-label': 'Shadow preview'
                },
                    h('div', {
                        className: 'fx-shadow-card',
                        style: {
                            boxShadow: buildBoxShadow(shLayers),
                            background: dark ? '#2b2e35' : '#ffffff',
                            color: dark ? '#e8e9eb' : '#17202b'
                        }
                    },
                        h('div', { className: 'fx-shadow-card-title' }, 'Layered & realistic'),
                        h('p', { className: 'fx-hint' }, shLayers.length + (shLayers.length === 1 ? ' layer' : ' layers') + ' — contact + ambient.')
                    ),
                    h('div', { className: 'fx-row fx-stage-row' },
                        h(Segmented, {
                            label: 'Preview backdrop',
                            options: [
                                { id: 'light', label: 'Light backdrop' },
                                { id: 'dark', label: 'Dark backdrop' }
                            ],
                            value: shBackdrop, onChange: setShBackdrop
                        })
                    )
                ),
                h('div', null,
                    h('div', { className: 'fx-section-label' }, 'Layers'),
                    shLayers.map(renderShadowLayer),
                    h('button', {
                        type: 'button', className: 'btn', disabled: shLayers.length >= 5,
                        onClick: function () {
                            var last = shLayers[shLayers.length - 1];
                            setShLayers(shLayers.concat([Object.assign({}, last, {
                                y: last.y + 16, blur: last.blur + 24, alpha: Math.max(2, Math.round(last.alpha / 2))
                            })]));
                        }
                    }, h(Icon, { name: 'Plus', size: 14 }), ' Add layer')
                ),
                h('pre', { className: 'fx-code' }, shadowCssText(shLayers)),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(shadowCssText(shLayers), 'Box shadow'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy box-shadow')
            );
        }

        /* ── Surfaces tab ── */
        function setCorner(key, value) {
            if (radiusLinked) {
                setRadiusCorners({ tl: value, tr: value, br: value, bl: value });
            } else {
                var next = Object.assign({}, radiusCorners);
                next[key] = value;
                setRadiusCorners(next);
            }
        }

        function renderRadiusControls() {
            return h('div', null,
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h('div', { className: 'fx-section-label' }, 'Corners'),
                        h(Segmented, {
                            label: 'Link corners',
                            options: [
                                { id: 'linked', label: 'All corners linked' },
                                { id: 'independent', label: 'Independent' }
                            ],
                            value: radiusLinked ? 'linked' : 'independent',
                            onChange: function (id) { setRadiusLinked(id === 'linked'); }
                        }),
                        h(SliderRow, {
                            label: 'All corners', value: Math.min(radiusCorners.tl, 200), min: 0, max: 200,
                            disabled: !radiusLinked,
                            onChange: function (v) { setCorner('tl', v); },
                            format: function (v) { return Math.round(v) + 'px'; }
                        })
                    ),
                    h('div', null,
                        h('div', { className: 'fx-section-label' }, 'Presets'),
                        h('div', { className: 'fx-row' }, RADIUS_PRESETS.map(function (preset) {
                            return h('button', {
                                key: preset.name, type: 'button', className: 'btn',
                                onClick: function () {
                                    setRadiusCorners(Object.assign({}, preset.corners));
                                    setRadiusLinked(false);
                                }
                            }, preset.name);
                        }))
                    )
                ),
                !radiusLinked && h('div', { className: 'fx-controls-grid' },
                    h(SliderRow, {
                        label: 'Top-left', value: Math.min(radiusCorners.tl, 200), min: 0, max: 200,
                        onChange: function (v) { setCorner('tl', v); },
                        format: function () { return radiusCorners.tl + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Top-right', value: Math.min(radiusCorners.tr, 200), min: 0, max: 200,
                        onChange: function (v) { setCorner('tr', v); },
                        format: function () { return radiusCorners.tr + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Bottom-right', value: Math.min(radiusCorners.br, 200), min: 0, max: 200,
                        onChange: function (v) { setCorner('br', v); },
                        format: function () { return radiusCorners.br + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Bottom-left', value: Math.min(radiusCorners.bl, 200), min: 0, max: 200,
                        onChange: function (v) { setCorner('bl', v); },
                        format: function () { return radiusCorners.bl + 'px'; }
                    })
                ),
                h('div', { className: 'fx-surface-stage' },
                    h('div', {
                        className: 'fx-radius-box',
                        style: { borderRadius: formatBorderRadius(radiusCorners) }
                    }, 'border-radius')
                ),
                h('pre', { className: 'fx-code' }, '.rounded-box {\n  ' + borderRadiusCss(radiusCorners) + '\n}'),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(borderRadiusCss(radiusCorners), 'Border radius'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy border-radius')
            );
        }

        function glassConfig() {
            return {
                color: glassColor, alpha: glassAlpha, blur: glassBlur,
                saturate: glassSaturate, borderAlpha: glassBorderAlpha,
                radius: glassRadius, shadowAlpha: glassShadowAlpha
            };
        }

        function renderGlassControls() {
            return h('div', null,
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h(ColorRow, { label: 'Tint colour', value: glassColor, onChange: setGlassColor }),
                        h(SliderRow, {
                            label: 'Tint opacity', value: glassAlpha, min: 0, max: 70,
                            onChange: setGlassAlpha, format: function (v) { return Math.round(v) + '%'; }
                        }),
                        h(SliderRow, {
                            label: 'Border opacity', value: glassBorderAlpha, min: 0, max: 100,
                            onChange: setGlassBorderAlpha, format: function (v) { return Math.round(v) + '%'; }
                        })
                    ),
                    h('div', null,
                        h(SliderRow, {
                            label: 'Blur', value: glassBlur, min: 0, max: 40, step: 0.5,
                            onChange: setGlassBlur, format: function (v) { return formatNumber(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Saturate', value: glassSaturate, min: 100, max: 300, step: 10,
                            onChange: setGlassSaturate, format: function (v) { return Math.round(v) + '%'; }
                        }),
                        h(SliderRow, {
                            label: 'Radius', value: glassRadius, min: 0, max: 48,
                            onChange: setGlassRadius, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Shadow', value: glassShadowAlpha, min: 0, max: 60,
                            onChange: setGlassShadowAlpha, format: function (v) { return Math.round(v) + '%'; }
                        })
                    )
                ),
                h('div', { className: 'fx-glass-stage' },
                    h('div', {
                        className: 'fx-glass-card',
                        style: {
                            background: rgbaString(glassColor, glassAlpha / 100),
                            backdropFilter: 'blur(' + glassBlur + 'px) saturate(' + glassSaturate + '%)',
                            WebkitBackdropFilter: 'blur(' + glassBlur + 'px) saturate(' + glassSaturate + '%)',
                            border: '1px solid ' + rgbaString(glassColor, Math.max(glassBorderAlpha, glassAlpha) / 100),
                            borderRadius: glassRadius + 'px',
                            boxShadow: '0 8px 32px rgba(0,0,0,' + glassShadowAlpha / 100 + ')'
                        }
                    },
                        h('div', { className: 'fx-glass-title' }, 'Frosted glass'),
                        h('p', null, 'Backdrop blur over a colourful layer — the card tints whatever scrolls beneath it.')
                    )
                ),
                h('pre', { className: 'fx-code' }, buildGlassCss(glassConfig())),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(buildGlassCss(glassConfig()), 'Glassmorphism CSS'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy glass CSS')
            );
        }

        function neuConfig() {
            return {
                surface: neuColor, distance: neuDistance, blur: neuBlur,
                intensity: neuIntensity, direction: neuDirection,
                pressed: neuPressed, radius: neuRadius
            };
        }

        function renderNeuControls() {
            var result = neumorphismShadow(neuConfig());
            var cardStyle = {
                background: neuColor,
                borderRadius: neuRadius + 'px',
                boxShadow: result.shadow.replace(/\n\s*/g, ' ')
            };
            return h('div', null,
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h(ColorRow, { label: 'Surface colour', value: neuColor, onChange: setNeuColor }),
                        h(SliderRow, {
                            label: 'Distance', value: neuDistance, min: 2, max: 40,
                            onChange: setNeuDistance, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Blur', value: neuBlur, min: 4, max: 100,
                            onChange: setNeuBlur, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    ),
                    h('div', null,
                        h(SliderRow, {
                            label: 'Shadow intensity', value: neuIntensity, min: 30, max: 95,
                            onChange: setNeuIntensity, format: function (v) { return Math.round(v) + '%'; }
                        }),
                        h(SliderRow, {
                            label: 'Radius', value: neuRadius, min: 0, max: 60,
                            onChange: setNeuRadius, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h('div', { className: 'fx-select-field' },
                            h('label', { className: 'fx-label' }, 'Light source'),
                            h(Segmented, {
                                label: 'Light direction',
                                options: Object.keys(NEU_DIRECTION_SIGNS).map(function (key) {
                                    return { id: key, label: key.replace('-', ' · ') };
                                }),
                                value: neuDirection, onChange: setNeuDirection
                            })
                        ),
                        h('div', { className: 'fx-select-field' },
                            h('label', { className: 'fx-label' }, 'State'),
                            h(Segmented, {
                                label: 'Neumorphism state',
                                options: [
                                    { id: 'outset', label: 'Raised' },
                                    { id: 'pressed', label: 'Pressed (inset)' }
                                ],
                                value: neuPressed ? 'pressed' : 'outset',
                                onChange: function (id) { setNeuPressed(id === 'pressed'); }
                            })
                        )
                    )
                ),
                h('div', {
                    className: 'fx-neu-stage',
                    style: { background: neuColor }
                },
                    h('div', { className: 'fx-neu-card', style: cardStyle },
                        h('div', { className: 'fx-glass-title' }, 'Soft UI'),
                        h('p', null, 'Shapes extrude from the surface using a light and a dark shadow tinted from the background colour.')
                    ),
                    h('div', {
                        className: 'fx-neu-circle',
                        style: Object.assign({}, cardStyle, { borderRadius: '50%' }),
                        'aria-hidden': true
                    }, h(Icon, { name: 'Check', size: 20 }))
                ),
                h('pre', { className: 'fx-code' }, buildNeumorphismCss(neuConfig())),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(buildNeumorphismCss(neuConfig()), 'Neumorphism CSS'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy neumorphism CSS')
            );
        }

        function renderSurfacesTab() {
            return h('div', { className: 'fx-pad' },
                h('div', { className: 'fx-title' }, 'Radius, glass & neumorphism'),
                h(Segmented, {
                    label: 'Surface style',
                    options: [
                        { id: 'radius', label: 'Border radius' },
                        { id: 'glass', label: 'Glassmorphism' },
                        { id: 'neu', label: 'Neumorphism' }
                    ],
                    value: surfaceMode, onChange: setSurfaceMode
                }),
                surfaceMode === 'radius' ? renderRadiusControls()
                    : surfaceMode === 'glass' ? renderGlassControls()
                    : renderNeuControls()
            );
        }

        /* ── Shapes tab ── */
        function currentBlobConfig() {
            return { points: blobPointsCount, variance: blobVariance, seed: blobSeed, fill: blobFill };
        }

        function currentWaveConfig() {
            return {
                amplitude: waveAmplitude, waves: waveFrequency, phase: wavePhase,
                style: waveStyle, flip: waveFlip, fill: waveFill
            };
        }

        function renderBlobControls() {
            var path = blobPath(currentBlobConfig());
            return h('div', null,
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h(SliderRow, {
                            label: 'Points', value: blobPointsCount, min: 3, max: 16,
                            onChange: setBlobPointsCount, format: function (v) { return String(Math.round(v)); }
                        }),
                        h(SliderRow, {
                            label: 'Irregularity', value: blobVariance, min: 0, max: 80,
                            onChange: setBlobVariance, format: function (v) { return Math.round(v) + '%'; }
                        })
                    ),
                    h('div', null,
                        h(ColorRow, { label: 'Fill', value: blobFill, onChange: setBlobFill }),
                        h('div', { className: 'fx-row' },
                            h('span', { className: 'fx-slider-label' }, 'Seed'),
                            h('input', {
                                type: 'number', className: 'finput fx-number-input', value: blobSeed,
                                min: 0, max: 9999,
                                onChange: function (e) { setBlobSeed(intInRange(e.target.value, 7, 0, 9999)); },
                                'aria-label': 'Blob seed'
                            }),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { setBlobSeed(Math.floor(Math.random() * 10000)); }
                            }, h(Icon, { name: 'Shuffle', size: 14 }), ' Random seed')
                        )
                    )
                ),
                h('div', { className: 'fx-shape-stage' },
                    h('svg', {
                        viewBox: '0 0 100 100', className: 'fx-shape-svg',
                        role: 'img', 'aria-label': 'Blob preview'
                    }, h('path', { d: path, fill: blobFill }))
                ),
                h('div', null,
                    h('div', { className: 'fx-section-label' }, 'Presets'),
                    h('div', { className: 'fx-shape-presets' }, BLOB_PRESETS.map(function (preset) {
                        var presetPath = blobPath(preset);
                        return h('button', {
                            key: preset.name, type: 'button', className: 'fx-shape-preset',
                            'aria-label': 'Apply ' + preset.name + ' blob preset',
                            onClick: function () {
                                setBlobSeed(preset.seed);
                                setBlobPointsCount(preset.points);
                                setBlobVariance(preset.variance);
                            }
                        },
                            h('svg', { viewBox: '0 0 100 100', 'aria-hidden': true },
                                h('path', { d: presetPath, fill: blobFill })),
                            h('span', null, preset.name)
                        );
                    }))
                ),
                h('pre', { className: 'fx-code' }, blobSvg(currentBlobConfig())),
                h('div', { className: 'fx-row' },
                    h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { copyText(blobSvg(currentBlobConfig()), 'Blob SVG'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy SVG'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () {
                            copyText('background-image: ' + encodeSvgDataUri(blobSvg(currentBlobConfig())) + ';\nbackground-repeat: no-repeat;\nbackground-size: contain;', 'Blob CSS background');
                        }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS background')
                )
            );
        }

        function renderWaveControls() {
            var waveConfig = currentWaveConfig();
            return h('div', null,
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h(SliderRow, {
                            label: 'Amplitude', value: waveAmplitude, min: 0, max: 140,
                            onChange: setWaveAmplitude, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Waves', value: waveFrequency, min: 0.5, max: 6, step: 0.5,
                            onChange: setWaveFrequency, format: function (v) { return formatNumber(v); }
                        }),
                        h(SliderRow, {
                            label: 'Phase', value: wavePhase, min: 0, max: 6.28, step: 0.1,
                            onChange: setWavePhase, format: function (v) { return formatNumber(v) + ' rad'; }
                        })
                    ),
                    h('div', null,
                        h(ColorRow, { label: 'Fill', value: waveFill, onChange: setWaveFill }),
                        h('div', { className: 'fx-select-field' },
                            h('label', { className: 'fx-label' }, 'Edge'),
                            h(Segmented, {
                                label: 'Wave edge style',
                                options: [
                                    { id: 'smooth', label: 'Smooth' },
                                    { id: 'angular', label: 'Angular' }
                                ],
                                value: waveStyle, onChange: setWaveStyle
                            })
                        ),
                        h('div', { className: 'fx-select-field' },
                            h('label', { className: 'fx-label' }, 'Position'),
                            h(Segmented, {
                                label: 'Wave position',
                                options: [
                                    { id: 'bottom', label: 'Divider at bottom' },
                                    { id: 'top', label: 'Divider at top' }
                                ],
                                value: waveFlip ? 'top' : 'bottom',
                                onChange: function (id) { setWaveFlip(id === 'top'); }
                            })
                        )
                    )
                ),
                h('div', { className: 'fx-wave-stage' },
                    h('svg', {
                        viewBox: '0 0 1440 320', preserveAspectRatio: 'none',
                        className: 'fx-wave-svg' + (waveFlip ? ' flipped' : ''),
                        role: 'img', 'aria-label': 'Wave divider preview'
                    }, h('path', { d: waveDividerPath(waveConfig), fill: waveFill }))
                ),
                h('div', null,
                    h('div', { className: 'fx-section-label' }, 'Presets'),
                    h('div', { className: 'fx-row' }, WAVE_PRESETS.map(function (preset) {
                        return h('button', {
                            key: preset.name, type: 'button', className: 'btn',
                            onClick: function () {
                                setWaveAmplitude(preset.amplitude);
                                setWaveFrequency(preset.waves);
                                setWavePhase(preset.phase);
                                setWaveStyle(preset.style);
                                setWaveFlip(preset.flip);
                            }
                        }, preset.name);
                    }))
                ),
                h('pre', { className: 'fx-code' }, waveSvg(waveConfig)),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(waveSvg(waveConfig), 'Wave SVG'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy SVG divider')
            );
        }

        function renderShapesTab() {
            return h('div', { className: 'fx-pad' },
                h('div', { className: 'fx-title' }, 'Blob & wave shapes'),
                h('p', { className: 'fx-hint' },
                    'Organic SVG shapes for backgrounds, hero sections and section dividers. Tune, generate, copy the SVG.'),
                h(Segmented, {
                    label: 'Shape type',
                    options: [
                        { id: 'blob', label: 'Blob' },
                        { id: 'wave', label: 'Wave divider' }
                    ],
                    value: shapeMode, onChange: setShapeMode
                }),
                shapeMode === 'blob' ? renderBlobControls() : renderWaveControls()
            );
        }

        /* ── Patterns tab ── */
        function currentPatternConfig() {
            return {
                type: patternType, foreground: patternFg, background: patternBg,
                tileSize: patternTile, thickness: patternThickness, angle: patternAngle,
                noiseFrequency: patternFreqPct / 100, noiseSeed: patternSeed,
                noiseOpacity: patternOpacity / 100
            };
        }

        function applyPatternPreset(preset) {
            setPatternType(preset.type);
            setPatternFg(preset.foreground);
            setPatternBg(preset.background);
            setPatternTile(preset.tileSize != null ? preset.tileSize : 24);
            setPatternThickness(preset.thickness != null ? preset.thickness : 2);
            if (preset.angle != null) setPatternAngle(preset.angle);
            if (preset.noiseFrequency != null) setPatternFreqPct(Math.round(preset.noiseFrequency * 100));
            if (preset.noiseSeed != null) setPatternSeed(preset.noiseSeed);
            if (preset.noiseOpacity != null) setPatternOpacity(Math.round(preset.noiseOpacity * 100));
        }

        function renderPatternsTab() {
            var config = currentPatternConfig();
            var css = patternCss(config);
            var isNoise = patternType === 'noise';
            var thicknessLabel = patternType === 'dots' ? 'Dot radius'
                : patternType === 'grid' ? 'Line width' : 'Stripe width';
            var thicknessMin = patternType === 'grid' ? 0.5 : patternType === 'dots' ? 0.5 : 2;
            var thicknessMax = patternType === 'dots' ? 12 : patternType === 'grid' ? 6 : 40;
            return h('div', { className: 'fx-pad' },
                h('div', { className: 'fx-title' }, 'Pattern generator'),
                h('p', { className: 'fx-hint' },
                    'Seamless dots, grids, stripes and noise — as CSS backgrounds or standalone SVG tiles.'),
                h(Segmented, {
                    label: 'Pattern type',
                    options: [
                        { id: 'dots', label: 'Dots' },
                        { id: 'grid', label: 'Grid' },
                        { id: 'stripes', label: 'Stripes' },
                        { id: 'noise', label: 'Noise' }
                    ],
                    value: patternType, onChange: setPatternType
                }),
                h('div', { className: 'fx-controls-grid' },
                    h('div', null,
                        h(ColorRow, { label: 'Foreground', value: patternFg, onChange: setPatternFg }),
                        h(ColorRow, { label: 'Background', value: patternBg, onChange: setPatternBg })
                    ),
                    h('div', null,
                        h(SliderRow, {
                            label: isNoise ? 'Tile size' : 'Tile size', value: patternTile,
                            min: isNoise ? 80 : 12, max: isNoise ? 320 : 96, step: isNoise ? 10 : 1,
                            onChange: setPatternTile, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        !isNoise && h(SliderRow, {
                            label: thicknessLabel, value: patternThickness,
                            min: thicknessMin, max: thicknessMax, step: patternType === 'grid' ? 0.5 : 0.5,
                            onChange: setPatternThickness, format: function (v) { return formatNumber(v) + 'px'; }
                        }),
                        patternType === 'stripes' && h(SliderRow, {
                            label: 'Angle', value: patternAngle, min: 0, max: 180,
                            onChange: setPatternAngle, format: function (v) { return Math.round(v) + '°'; }
                        }),
                        isNoise && h('div', null,
                            h(SliderRow, {
                                label: 'Grain size', value: patternFreqPct, min: 20, max: 150,
                                onChange: setPatternFreqPct,
                                format: function (v) { return formatNumber(v / 100); }
                            }),
                            h(SliderRow, {
                                label: 'Seed', value: patternSeed, min: 0, max: 100,
                                onChange: setPatternSeed, format: function (v) { return String(Math.round(v)); }
                            }),
                            h(SliderRow, {
                                label: 'Opacity', value: patternOpacity, min: 10, max: 100,
                                onChange: setPatternOpacity, format: function (v) { return Math.round(v) + '%'; }
                            })
                        )
                    )
                ),
                h('div', {
                    className: 'fx-pattern-preview',
                    style: css,
                    role: 'img', 'aria-label': patternType + ' pattern preview'
                }),
                h('div', null,
                    h('div', { className: 'fx-section-label' }, 'Presets'),
                    h('div', { className: 'fx-row' }, PATTERN_PRESETS.map(function (preset) {
                        return h('button', {
                            key: preset.name, type: 'button', className: 'btn',
                            onClick: function () { applyPatternPreset(preset); notify('Preset applied: ' + preset.name); }
                        }, preset.name);
                    }))
                ),
                h('pre', { className: 'fx-code' }, patternCssText(config)),
                h('div', { className: 'fx-row' },
                    h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { copyText(patternCssText(config), 'Pattern CSS'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { copyText(patternSvg(config), 'Pattern SVG'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy SVG tile')
                )
            );
        }

        function renderActiveTab() {
            if (tab === 'surfaces') return renderSurfacesTab();
            if (tab === 'shapes') return renderShapesTab();
            if (tab === 'patterns') return renderPatternsTab();
            return renderShadowsTab();
        }

        return h(Panel, {
            title: 'Visual Effects', icon: 'Sparkles', onClose: onClose,
            initW: 1060, initH: 720, storageKey: 'effectstools', className: 'effects-tools-window'
        },
            h('div', { className: 'fx-root' },
                h('div', { role: 'tablist', 'aria-label': 'Visual effect tool', className: 'fx-tabs' },
                    TABS.map(function (item) {
                        var active = item.id === tab;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab', id: 'effects-tab-' + item.id,
                            'aria-selected': active, className: 'fx-tab' + (active ? ' active' : ''),
                            onClick: function () { setTab(item.id); }
                        }, item.label);
                    })),
                h('div', {
                    role: 'tabpanel', id: 'effects-content',
                    'aria-labelledby': 'effects-tab-' + tab, className: 'fx-scroll'
                }, renderActiveTab()),
                toast && h('div', { role: 'status', className: 'fx-toast' }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyEffectsTools = {
        VisualEffects: VisualEffects,
        helpers: {
            clamp: clamp,
            roundTo: roundTo,
            formatNumber: formatNumber,
            parseHex: parseHex,
            toHex: toHex,
            normalizeHex: normalizeHex,
            rgbaString: rgbaString,
            shadeColor: shadeColor,
            seededRandom: seededRandom,
            buildBoxShadow: buildBoxShadow,
            shadowLayerToCss: shadowLayerToCss,
            shadowCssText: shadowCssText,
            SHADOW_PRESETS: SHADOW_PRESETS,
            formatBorderRadius: formatBorderRadius,
            borderRadiusCss: borderRadiusCss,
            RADIUS_PRESETS: RADIUS_PRESETS,
            buildGlassCss: buildGlassCss,
            NEU_DIRECTION_SIGNS: NEU_DIRECTION_SIGNS,
            neumorphismColors: neumorphismColors,
            neumorphismShadow: neumorphismShadow,
            buildNeumorphismCss: buildNeumorphismCss,
            blobPoints: blobPoints,
            blobPath: blobPath,
            blobSvg: blobSvg,
            encodeSvgDataUri: encodeSvgDataUri,
            BLOB_PRESETS: BLOB_PRESETS,
            waveDividerPath: waveDividerPath,
            waveSvg: waveSvg,
            WAVE_PRESETS: WAVE_PRESETS,
            PATTERN_TYPES: PATTERN_TYPES,
            normalizedPattern: normalizedPattern,
            patternSvg: patternSvg,
            patternCss: patternCss,
            patternCssText: patternCssText,
            PATTERN_PRESETS: PATTERN_PRESETS
        }
    };
})();
