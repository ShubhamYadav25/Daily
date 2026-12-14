/*
 * Daily. — Color Tools
 * ------------------------------------------------------------------
 * Palette generator (harmonies + 50–900 design-system scale) ·
 * WCAG contrast checker with nearest passing colour · HEX/RGB/HSL/
 * OKLCH/CMYK converter with CSS-variable & Tailwind export ·
 * palette extraction from an image · colour-blindness simulator ·
 * linear/radial/mesh gradient builder with presets.
 *
 * The module is a plain script loaded before React boots and exposes
 * `window.DailyColorTools`. All colour maths lives in `helpers` as
 * small pure functions so it can be unit tested in Node (see
 * color-tools.test.js). The React panel at the bottom is the only
 * part that touches the DOM, and it uses React.createElement.
 */
(function () {
    'use strict';

    var h = function (type, props) {
        return window.React.createElement.apply(window.React, arguments);
    };

    var PillSelect = window.PillSelect || function (props) {
        return h('select', {
            className: 'fselect', value: props.value, disabled: props.disabled,
            'aria-label': props.ariaLabel, style: props.style,
            onChange: function (e) { props.onChange(e.target.value); }
        }, (props.options || []).map(function (o) {
            return h('option', { key: String(o.value), value: o.value, disabled: o.disabled }, o.label);
        }));
    };

    /* ══════════════════════════════════════════════════════════
       PURE COLOUR HELPERS
       ══════════════════════════════════════════════════════════ */

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function clamp255(value) {
        return clamp(Math.round(Number(value) || 0), 0, 255);
    }

    function normalizeHue(hue) {
        var value = Number(hue) || 0;
        return ((value % 360) + 360) % 360;
    }

    function rgbObject(r, g, b) {
        if (typeof r === 'string') {
            var parsed = parseColor(r);
            if (!parsed) return { r: 0, g: 0, b: 0 };
            r = parsed.r; g = parsed.g; b = parsed.b;
        }
        if (r && typeof r === 'object') { b = r.b; g = r.g; r = r.r; }
        return { r: clamp255(r), g: clamp255(g), b: clamp255(b) };
    }

    function toHex(r, g, b) {
        var rgb = rgbObject(r, g, b);
        function part(value) {
            var text = clamp255(value).toString(16);
            return text.length < 2 ? '0' + text : text;
        }
        return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b);
    }

    function hslToRgb(hue, saturation, lightness) {
        if (hue && typeof hue === 'object') {
            lightness = hue.l; saturation = hue.s; hue = hue.h;
        }
        var hValue = normalizeHue(hue) / 60;
        var s = clamp(Number(saturation) || 0, 0, 1);
        var l = clamp(Number(lightness) || 0, 0, 1);
        var c = (1 - Math.abs(2 * l - 1)) * s;
        var x = c * (1 - Math.abs(hValue % 2 - 1));
        var m = l - c / 2;
        var rgb;
        if (hValue < 1) rgb = [c, x, 0];
        else if (hValue < 2) rgb = [x, c, 0];
        else if (hValue < 3) rgb = [0, c, x];
        else if (hValue < 4) rgb = [0, x, c];
        else if (hValue < 5) rgb = [x, 0, c];
        else rgb = [c, 0, x];
        return {
            r: clamp255((rgb[0] + m) * 255),
            g: clamp255((rgb[1] + m) * 255),
            b: clamp255((rgb[2] + m) * 255)
        };
    }

    function rgbToHsl(r, g, b) {
        var rgb = rgbObject(r, g, b);
        var red = rgb.r / 255, green = rgb.g / 255, blue = rgb.b / 255;
        var max = Math.max(red, green, blue), min = Math.min(red, green, blue);
        var lightness = (max + min) / 2;
        if (max === min) return { h: 0, s: 0, l: lightness };
        var delta = max - min;
        var saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
        var hue;
        if (max === red) hue = ((green - blue) / delta + (green < blue ? 6 : 0)) * 60;
        else if (max === green) hue = ((blue - red) / delta + 2) * 60;
        else hue = ((red - green) / delta + 4) * 60;
        return { h: normalizeHue(hue), s: clamp(saturation, 0, 1), l: lightness };
    }

    function srgbToLinear(channel) {
        var value = clamp(Number(channel) || 0, 0, 1);
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    }

    function linearToSrgb(channel) {
        var value = clamp(Number(channel) || 0, 0, 1);
        return value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
    }

    function rgbToOklch(r, g, b) {
        var rgb = rgbObject(r, g, b);
        var red = srgbToLinear(rgb.r / 255);
        var green = srgbToLinear(rgb.g / 255);
        var blue = srgbToLinear(rgb.b / 255);
        var l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
        var m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
        var s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
        l = Math.cbrt(l); m = Math.cbrt(m); s = Math.cbrt(s);
        var lightness = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
        var a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
        var bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
        var chroma = Math.sqrt(a * a + bb * bb);
        return {
            l: clamp(lightness, 0, 1),
            c: Math.max(0, chroma),
            h: chroma < 0.000001 ? 0 : normalizeHue(Math.atan2(bb, a) * 180 / Math.PI)
        };
    }

    function oklchToRgb(l, c, h) {
        if (l && typeof l === 'object') { h = l.h; c = l.c; l = l.l; }
        var lightness = clamp(Number(l) || 0, 0, 1);
        var chroma = Math.max(0, Number(c) || 0);
        var hue = normalizeHue(h) * Math.PI / 180;
        var a = chroma * Math.cos(hue), b = chroma * Math.sin(hue);
        var lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
        var mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
        var sRoot = lightness - 0.0894841775 * a - 1.2914855480 * b;
        var lCube = lRoot * lRoot * lRoot;
        var mCube = mRoot * mRoot * mRoot;
        var sCube = sRoot * sRoot * sRoot;
        var red = +4.0767416621 * lCube - 3.3077115913 * mCube + 0.2309699292 * sCube;
        var green = -1.2684380046 * lCube + 2.6097574011 * mCube - 0.3413193965 * sCube;
        var blue = -0.0041960863 * lCube - 0.7034186147 * mCube + 1.7076147010 * sCube;
        return {
            r: clamp255(linearToSrgb(red) * 255),
            g: clamp255(linearToSrgb(green) * 255),
            b: clamp255(linearToSrgb(blue) * 255)
        };
    }

    function rgbToCmyk(r, g, b) {
        var rgb = rgbObject(r, g, b);
        var red = rgb.r / 255, green = rgb.g / 255, blue = rgb.b / 255;
        var k = 1 - Math.max(red, green, blue);
        if (k >= 1) return { c: 0, m: 0, y: 0, k: 1 };
        return {
            c: (1 - red - k) / (1 - k),
            m: (1 - green - k) / (1 - k),
            y: (1 - blue - k) / (1 - k),
            k: k
        };
    }

    function cmykToRgb(c, m, y, k) {
        if (c && typeof c === 'object') { k = c.k; y = c.y; m = c.m; c = c.c; }
        var cyan = clamp(Number(c) || 0, 0, 1);
        var magenta = clamp(Number(m) || 0, 0, 1);
        var yellow = clamp(Number(y) || 0, 0, 1);
        var black = clamp(Number(k) || 0, 0, 1);
        return {
            r: clamp255(255 * (1 - cyan) * (1 - black)),
            g: clamp255(255 * (1 - magenta) * (1 - black)),
            b: clamp255(255 * (1 - yellow) * (1 - black))
        };
    }

    function parseChannelToken(token) {
        var text = String(token).trim();
        if (text.endsWith('%')) return clamp255(parseFloat(text) * 255 / 100);
        return clamp255(parseFloat(text));
    }

    function parsePercentToken(token) {
        return clamp(parseFloat(String(token).trim()), 0, 100) / 100;
    }

    /* Accepts #rgb/#rrggbb (alpha digits ignored), rgb()/rgba(),
       hsl()/hsla(), oklch() and cmyk(). Returns {r,g,b} or null. */
    function parseColor(input) {
        if (input && typeof input === 'object' && input.r !== undefined) return rgbObject(input);
        var text = String(input == null ? '' : input).trim().toLowerCase();
        if (!text) return null;

        var hexMatch = text.match(/^#([0-9a-f]{3,8})$/);
        if (hexMatch) {
            var digits = hexMatch[1];
            if (digits.length === 3 || digits.length === 4) {
                return {
                    r: parseInt(digits[0] + digits[0], 16),
                    g: parseInt(digits[1] + digits[1], 16),
                    b: parseInt(digits[2] + digits[2], 16)
                };
            }
            if (digits.length === 6 || digits.length === 8) {
                return {
                    r: parseInt(digits.slice(0, 2), 16),
                    g: parseInt(digits.slice(2, 4), 16),
                    b: parseInt(digits.slice(4, 6), 16)
                };
            }
            return null;
        }

        var fnMatch = text.match(/^([a-z]+)\((.*)\)$/);
        if (!fnMatch) return null;
        var fn = fnMatch[1];
        var body = fnMatch[2].split('/')[0].trim();
        var tokens = body.indexOf(',') >= 0
            ? body.split(',').map(function (token) { return token.trim(); })
            : body.split(/\s+/).filter(Boolean);
        if (tokens.length < 3) return null;

        if (fn === 'rgb' || fn === 'rgba') {
            if (!tokens.slice(0, 3).every(function (token) { return !Number.isNaN(parseFloat(token)); })) return null;
            return {
                r: parseChannelToken(tokens[0]),
                g: parseChannelToken(tokens[1]),
                b: parseChannelToken(tokens[2])
            };
        }
        if (fn === 'hsl' || fn === 'hsla') {
            var hue = parseFloat(tokens[0]);
            if (Number.isNaN(hue)) return null;
            return hslToRgb(hue, parsePercentToken(tokens[1]), parsePercentToken(tokens[2]));
        }
        if (fn === 'oklch') {
            var lightnessToken = tokens[0];
            var lightness = lightnessToken.endsWith('%')
                ? parseFloat(lightnessToken) / 100 : parseFloat(lightnessToken);
            var chroma = parseFloat(tokens[1]);
            var hueValue = parseFloat(tokens[2]);
            if ([lightness, chroma, hueValue].some(Number.isNaN)) return null;
            return oklchToRgb(clamp(lightness, 0, 1), chroma, hueValue);
        }
        if (fn === 'cmyk') {
            return cmykToRgb(
                parsePercentToken(tokens[0]), parsePercentToken(tokens[1]),
                parsePercentToken(tokens[2]), tokens[3] ? parsePercentToken(tokens[3]) : 0
            );
        }
        return null;
    }

    function toRgb(input) {
        return parseColor(input);
    }

    function formatRgb(input) {
        var rgb = toRgb(input);
        if (!rgb) return '';
        return 'rgb(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ')';
    }

    function formatHsl(input) {
        var rgb = toRgb(input);
        if (!rgb) return '';
        var hsl = rgbToHsl(rgb);
        return 'hsl(' + Math.round(hsl.h) + ' ' + Math.round(hsl.s * 100) + '% ' +
            Math.round(hsl.l * 100) + '%)';
    }

    function formatOklch(input) {
        var rgb = toRgb(input);
        if (!rgb) return '';
        var oklch = rgbToOklch(rgb);
        return 'oklch(' + (oklch.l * 100).toFixed(1) + '% ' + oklch.c.toFixed(3) + ' ' +
            oklch.h.toFixed(2) + ')';
    }

    function formatCmyk(input) {
        var rgb = toRgb(input);
        if (!rgb) return '';
        var cmyk = rgbToCmyk(rgb);
        function pct(value) { return Math.round(value * 100) + '%'; }
        return 'cmyk(' + pct(cmyk.c) + ' ' + pct(cmyk.m) + ' ' + pct(cmyk.y) + ' ' + pct(cmyk.k) + ')';
    }

    function formatsForColor(input) {
        var rgb = toRgb(input);
        if (!rgb) return null;
        return {
            hex: toHex(rgb),
            rgb: formatRgb(rgb),
            hsl: formatHsl(rgb),
            oklch: formatOklch(rgb),
            cmyk: formatCmyk(rgb)
        };
    }

    function relativeLuminance(input) {
        var rgb = toRgb(input);
        if (!rgb) return 0;
        return 0.2126 * srgbToLinear(rgb.r / 255) +
            0.7152 * srgbToLinear(rgb.g / 255) +
            0.0722 * srgbToLinear(rgb.b / 255);
    }

    function contrastRatio(a, b) {
        var first = toRgb(a), second = toRgb(b);
        if (!first || !second) return 1;
        var l1 = relativeLuminance(first), l2 = relativeLuminance(second);
        var lighter = Math.max(l1, l2), darker = Math.min(l1, l2);
        return (lighter + 0.05) / (darker + 0.05);
    }

    function wcagResults(a, b) {
        var ratio = (b === undefined && typeof a === 'number') ? a : contrastRatio(a, b);
        return {
            ratio: ratio,
            aaNormal: ratio >= 4.5,
            aaLarge: ratio >= 3,
            aaaNormal: ratio >= 7,
            aaaLarge: ratio >= 4.5
        };
    }

    /* Keeps hue/saturation and moves lightness the smallest amount
       (either direction) that reaches `target` against `background`.
       Returns a hex string, or the better of black/white when the
       target is unreachable (e.g. AAA against a mid-tone). */
    function nearestPassingColor(foreground, background, target) {
        var fg = toRgb(foreground), bg = toRgb(background);
        if (!fg || !bg) return null;
        var goal = Number(target) || 4.5;
        if (contrastRatio(fg, bg) >= goal) return toHex(fg);
        var hsl = rgbToHsl(fg);
        var best = null;
        for (var step = 1; step <= 1000; step += 1) {
            var delta = step / 1000;
            var candidates = [];
            if (hsl.l - delta >= 0) candidates.push(hslToRgb(hsl.h, hsl.s, hsl.l - delta));
            if (hsl.l + delta <= 1) candidates.push(hslToRgb(hsl.h, hsl.s, hsl.l + delta));
            for (var i = 0; i < candidates.length; i += 1) {
                if (contrastRatio(candidates[i], bg) >= goal) {
                    best = candidates[i];
                    break;
                }
            }
            if (best) break;
        }
        if (best) return toHex(best);
        var blackRatio = contrastRatio('#000000', bg);
        var whiteRatio = contrastRatio('#ffffff', bg);
        return blackRatio >= whiteRatio ? '#000000' : '#ffffff';
    }

    function readableTextColor(input) {
        var rgb = toRgb(input);
        if (!rgb) return '#ffffff';
        var luminance = relativeLuminance(rgb);
        var onBlack = (luminance + 0.05) / 0.05;
        var onWhite = 1.05 / (luminance + 0.05);
        return onBlack >= onWhite ? '#111318' : '#ffffff';
    }

    function mixRgb(a, b, amount) {
        var first = toRgb(a), second = toRgb(b);
        if (!first || !second) return null;
        var t = clamp(Number(amount) || 0, 0, 1);
        return {
            r: clamp255(first.r + (second.r - first.r) * t),
            g: clamp255(first.g + (second.g - first.g) * t),
            b: clamp255(first.b + (second.b - first.b) * t)
        };
    }

    var SCALE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];

    /* Design-system scale: step 500 is the base colour exactly,
       lower steps mix toward white, higher steps toward black,
       by |500-step|/500. */
    function colorScale(input) {
        var rgb = toRgb(input);
        if (!rgb) return [];
        return SCALE_STEPS.map(function (step) {
            var hex;
            if (step === 500) hex = toHex(rgb);
            else if (step < 500) hex = toHex(mixRgb(rgb, '#ffffff', (500 - step) / 500));
            else hex = toHex(mixRgb(rgb, '#000000', (step - 500) / 500));
            return { step: step, hex: hex };
        });
    }

    function shiftHue(input, offset) {
        var rgb = toRgb(input);
        if (!rgb) return null;
        var hsl = rgbToHsl(rgb);
        return toHex(hslToRgb(hsl.h + offset, hsl.s, hsl.l));
    }

    function harmonies(input) {
        var rgb = toRgb(input);
        if (!rgb) return { complementary: [], analogous: [], triadic: [] };
        var base = toHex(rgb);
        return {
            complementary: [base, shiftHue(rgb, 180)],
            analogous: [shiftHue(rgb, -30), base, shiftHue(rgb, 30)],
            triadic: [base, shiftHue(rgb, 120), shiftHue(rgb, 240)]
        };
    }

    /* Machado et al. (2009) simulation matrices at severity 1.0,
       applied in linear RGB so greys stay grey. */
    var COLOR_BLINDNESS_MATRICES = {
        protanopia: [
            [0.567, 0.433, 0],
            [0.558, 0.442, 0],
            [0, 0.242, 0.758]
        ],
        deuteranopia: [
            [0.625, 0.375, 0],
            [0.7, 0.3, 0],
            [0, 0.3, 0.7]
        ],
        tritanopia: [
            [0.95, 0.05, 0],
            [0, 0.433, 0.567],
            [0, 0.475, 0.525]
        ]
    };

    function simulationMatrix(type) {
        return COLOR_BLINDNESS_MATRICES[String(type || '').toLowerCase()] || null;
    }

    function simulateRgb(input, type) {
        var rgb = toRgb(input);
        var matrix = simulationMatrix(type);
        if (!rgb || !matrix) return rgb;
        var linear = [
            srgbToLinear(rgb.r / 255),
            srgbToLinear(rgb.g / 255),
            srgbToLinear(rgb.b / 255)
        ];
        var simulated = matrix.map(function (row) {
            return linearToSrgb(clamp(
                row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2], 0, 1)) * 255;
        });
        return rgbObject(simulated[0], simulated[1], simulated[2]);
    }

    function simulateColor(input, type) {
        var rgb = toRgb(input);
        if (!rgb) return null;
        if (!simulationMatrix(type)) return toHex(rgb);
        return toHex(simulateRgb(rgb, type));
    }

    function simulatePalette(colors, type) {
        if (!Array.isArray(colors)) return [];
        return colors.map(function (color) { return simulateColor(color, type); })
            .filter(function (color) { return Boolean(color); });
    }

    function normalizePixel(pixel) {
        var r, g, b, a = 255;
        if (Array.isArray(pixel)) {
            r = pixel[0]; g = pixel[1]; b = pixel[2];
            if (pixel.length > 3) a = pixel[3];
        } else if (pixel && typeof pixel === 'object') {
            r = pixel.r; g = pixel.g; b = pixel.b;
            if (pixel.a !== undefined) a = pixel.a;
        } else return null;
        if (![r, g, b].every(function (v) { return Number.isFinite(Number(v)); })) return null;
        return { r: clamp255(r), g: clamp255(g), b: clamp255(b), a: clamp255(a) };
    }

    /* Dominant-colour extraction over [r,g,b(,a)] pixels or {r,g,b}
       objects: pixels are tallied into a 16-per-channel histogram and
       the most populated bins seed clusters, so solid areas come back
       verbatim instead of blended. Transparent pixels (a < 128) are
       skipped when any opaque pixel exists. Returns hex colours
       sorted by population, largest first. */
    function extractPalette(pixels, count) {
        if (!Array.isArray(pixels) || !pixels.length) return [];
        var limit = clamp(Math.round(Number(count) || 5), 1, 10);
        var normalized = pixels.map(normalizePixel).filter(Boolean);
        var opaque = normalized.filter(function (p) { return p.a >= 128; });
        var usable = opaque.length ? opaque : normalized;
        if (!usable.length) return [];

        var bins = new Map();
        usable.forEach(function (pixel) {
            var key = ((pixel.r >> 4) << 8) | ((pixel.g >> 4) << 4) | (pixel.b >> 4);
            var bin = bins.get(key);
            if (!bin) {
                bin = { sums: [0, 0, 0], count: 0 };
                bins.set(key, bin);
            }
            bin.sums[0] += pixel.r; bin.sums[1] += pixel.g; bin.sums[2] += pixel.b;
            bin.count += 1;
        });
        var orderedBins = Array.from(bins.entries()).map(function (entry) {
            return {
                key: entry[0],
                sums: entry[1].sums,
                count: entry[1].count,
                avg: entry[1].sums.map(function (sum) { return sum / entry[1].count; })
            };
        }).sort(function (a, b) {
            return b.count - a.count || a.key - b.key;
        });

        var clusters = [];
        function nearestCluster(avg) {
            var best = null, bestDistance = Infinity;
            clusters.forEach(function (cluster) {
                var center = cluster.sums.map(function (sum, i) { return sum / cluster.count; });
                var distance = Math.sqrt(
                    Math.pow(avg[0] - center[0], 2) +
                    Math.pow(avg[1] - center[1], 2) +
                    Math.pow(avg[2] - center[2], 2));
                if (distance < bestDistance) { bestDistance = distance; best = cluster; }
            });
            return { cluster: best, distance: bestDistance };
        }

        orderedBins.forEach(function (bin) {
            var nearest = nearestCluster(bin.avg);
            var target = null;
            if (nearest.cluster && (nearest.distance <= 48 || clusters.length >= limit)) {
                target = nearest.cluster;
            } else {
                target = { sums: [0, 0, 0], count: 0 };
                clusters.push(target);
            }
            target.sums[0] += bin.sums[0]; target.sums[1] += bin.sums[1]; target.sums[2] += bin.sums[2];
            target.count += bin.count;
        });

        return clusters.map(function (cluster) {
            return {
                hex: toHex(cluster.sums[0] / cluster.count, cluster.sums[1] / cluster.count, cluster.sums[2] / cluster.count),
                count: cluster.count
            };
        }).sort(function (a, b) {
            return b.count - a.count || (a.hex < b.hex ? -1 : a.hex > b.hex ? 1 : 0);
        }).map(function (entry) { return entry.hex; });
    }

    function slugifyColorName(name) {
        var slug = String(name == null ? '' : name).toLowerCase().trim()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        return slug || 'color';
    }

    function cssVariablesForColor(input, name) {
        var rgb = toRgb(input);
        if (!rgb) return '';
        var slug = slugifyColorName(name);
        var hsl = rgbToHsl(rgb);
        return ':root {\n' +
            '  --' + slug + ': ' + toHex(rgb) + ';\n' +
            '  --' + slug + '-rgb: ' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ';\n' +
            '  --' + slug + '-hsl: ' + Math.round(hsl.h) + ', ' + Math.round(hsl.s * 100) + '%, ' +
                Math.round(hsl.l * 100) + '%;\n' +
            '  --' + slug + '-oklch: ' + formatOklch(rgb).slice('oklch('.length, -1) + ';\n' +
            '}';
    }

    function cssVariablesForScale(scale, name) {
        if (!Array.isArray(scale) || !scale.length) return '';
        var slug = slugifyColorName(name);
        var lines = scale.map(function (entry) {
            return '  --' + slug + '-' + entry.step + ': ' + entry.hex + ';';
        });
        return ':root {\n' + lines.join('\n') + '\n}';
    }

    function tailwindForScale(scale, name) {
        if (!Array.isArray(scale) || !scale.length) return '';
        var slug = slugifyColorName(name);
        var key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(slug) ? slug : JSON.stringify(slug);
        var lines = scale.map(function (entry) {
            return '        ' + entry.step + ": '" + entry.hex + "'";
        });
        return 'colors: {\n    ' + key + ': {\n' + lines.join(',\n') + '\n    }\n  }';
    }

    function rgbaString(input, alpha) {
        var rgb = toRgb(input);
        if (!rgb) return 'rgba(0, 0, 0, 0)';
        return 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + clamp(Number(alpha) || 0, 0, 1) + ')';
    }

    function normalizeStops(stops) {
        var list = Array.isArray(stops) ? stops : [];
        var normalized = list.map(function (stop) {
            var rgb = toRgb(stop && stop.color);
            return {
                color: rgb ? toHex(rgb) : '#000000',
                pos: clamp(Number(stop && stop.pos) || 0, 0, 100)
            };
        });
        normalized.sort(function (a, b) { return a.pos - b.pos; });
        return normalized.length ? normalized : [{ color: '#000000', pos: 0 }, { color: '#ffffff', pos: 100 }];
    }

    function gradientCss(config) {
        var cfg = config || {};
        if (cfg.type === 'mesh') {
            var baseRgb = toRgb(cfg.base);
            var base = baseRgb ? toHex(baseRgb) : '#000000';
            var blobs = Array.isArray(cfg.blobs) ? cfg.blobs : [];
            var layers = blobs.map(function (blob) {
                var rgb = toRgb(blob && blob.color);
                var color = rgb ? toHex(rgb) : '#000000';
                var x = clamp(Number(blob && blob.x) || 0, 0, 100);
                var y = clamp(Number(blob && blob.y) || 0, 0, 100);
                return 'radial-gradient(circle at ' + x + '% ' + y + '%, ' +
                    rgbaString(color, 1) + ' 0%, ' + rgbaString(color, 0) + ' 55%)';
            });
            return layers.length ? layers.join(', ') + ', ' + base : base;
        }
        var stops = normalizeStops(cfg.stops)
            .map(function (stop) { return stop.color + ' ' + Math.round(stop.pos) + '%'; })
            .join(', ');
        if (cfg.type === 'radial') {
            var shape = cfg.shape === 'ellipse' ? 'ellipse' : 'circle';
            var cx = clamp(Number(cfg.centerX == null ? 50 : cfg.centerX) || 0, 0, 100);
            var cy = clamp(Number(cfg.centerY == null ? 50 : cfg.centerY) || 0, 0, 100);
            return 'radial-gradient(' + shape + ' at ' + cx + '% ' + cy + '%, ' + stops + ')';
        }
        var angle = Math.round(normalizeHue(cfg.angle == null ? 135 : cfg.angle));
        return 'linear-gradient(' + angle + 'deg, ' + stops + ')';
    }

    var GRADIENT_PRESETS = [
        {
            name: 'Sunset', type: 'linear', angle: 135,
            stops: [{ color: '#ff6a00', pos: 0 }, { color: '#ee0979', pos: 100 }]
        },
        {
            name: 'Ocean', type: 'linear', angle: 120,
            stops: [{ color: '#00c9ff', pos: 0 }, { color: '#92fe9d', pos: 100 }]
        },
        {
            name: 'Ultra Violet', type: 'linear', angle: 115,
            stops: [{ color: '#654ea3', pos: 0 }, { color: '#eaafc8', pos: 100 }]
        },
        {
            name: 'Citrus', type: 'linear', angle: 45,
            stops: [{ color: '#f83600', pos: 0 }, { color: '#f9d423', pos: 100 }]
        },
        {
            name: 'Bubble Gum', type: 'radial', shape: 'circle', centerX: 30, centerY: 30,
            stops: [{ color: '#ffffff', pos: 0 }, { color: '#ff9a9e', pos: 55 }, { color: '#fecfef', pos: 100 }]
        },
        {
            name: 'Deep Sea', type: 'radial', shape: 'ellipse', centerX: 50, centerY: 35,
            stops: [{ color: '#43cea2', pos: 0 }, { color: '#185a9d', pos: 100 }]
        },
        {
            name: 'Aurora', type: 'mesh', base: '#141e30',
            blobs: [
                { color: '#7c3aed', x: 20, y: 25 },
                { color: '#0ea5e9', x: 80, y: 20 },
                { color: '#ec4899', x: 65, y: 85 },
                { color: '#22c55e', x: 25, y: 80 }
            ]
        },
        {
            name: 'Peach Sorbet', type: 'mesh', base: '#fff1e6',
            blobs: [
                { color: '#ffb199', x: 15, y: 20 },
                { color: '#ffd3b6', x: 85, y: 30 },
                { color: '#ff8fab', x: 50, y: 85 }
            ]
        },
        {
            name: 'Midnight', type: 'mesh', base: '#050816',
            blobs: [
                { color: '#312e81', x: 25, y: 30 },
                { color: '#0f766e', x: 75, y: 70 },
                { color: '#1d4ed8', x: 80, y: 25 }
            ]
        }
    ];

    function randomHex(rng) {
        var random = typeof rng === 'function' ? rng : Math.random;
        return toHex(Math.floor(random() * 256), Math.floor(random() * 256), Math.floor(random() * 256));
    }

    /* ══════════════════════════════════════════════════════════
       REACT PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'palette', label: 'Palette' },
        { id: 'contrast', label: 'Contrast' },
        { id: 'converter', label: 'Converter' },
        { id: 'image', label: 'From image' },
        { id: 'simulator', label: 'Vision simulator' },
        { id: 'gradients', label: 'Gradients' }
    ];

    var SIM_TYPES = [
        { id: 'protanopia', label: 'Protanopia', hint: 'Red-blind' },
        { id: 'deuteranopia', label: 'Deuteranopia', hint: 'Green-blind' },
        { id: 'tritanopia', label: 'Tritanopia', hint: 'Blue-blind' }
    ];

    function ColorField(props) {
        var useState = React.useState;
        var useEffect = React.useEffect;
        var pair = useState(props.value);
        var text = pair[0], setText = pair[1];
        useEffect(function () { setText(props.value); }, [props.value]);

        function onText(event) {
            setText(event.target.value);
            var parsed = parseColor(event.target.value);
            if (parsed) props.onChange(toHex(parsed));
        }

        return h('div', { className: 'ct-field' },
            h('input', {
                type: 'color', className: 'ct-picker', value: props.value,
                onChange: function (event) { props.onChange(event.target.value); },
                'aria-label': (props.label || 'Color') + ' picker'
            }),
            h('div', { className: 'ct-field-text' },
                props.label && h('label', { className: 'ct-label' }, props.label),
                h('input', {
                    className: 'finput ct-hex', value: text, onChange: onText,
                    onBlur: function () { setText(props.value); },
                    'aria-label': props.label || 'Colour value', spellCheck: false,
                    'aria-invalid': !parseColor(text)
                })
            ),
            props.children || null
        );
    }

    function Segmented(props) {
        return h('div', {
            className: 'ct-seg', role: 'group', 'aria-label': props.label || ''
        }, props.options.map(function (option) {
            var active = props.value === option.id;
            return h('button', {
                key: option.id, type: 'button', className: 'ct-seg-btn' + (active ? ' active' : ''),
                'aria-pressed': active, title: option.hint || option.label,
                onClick: function () { props.onChange(option.id); }
            }, option.label);
        }));
    }

    function SliderRow(props) {
        return h('div', { className: 'ct-slider-row' },
            h('span', { className: 'ct-slider-label' }, props.label),
            h('input', {
                type: 'range', className: 'ct-range', min: props.min, max: props.max,
                step: props.step || 1, value: props.value,
                onChange: function (event) { props.onChange(Number(event.target.value)); },
                'aria-label': props.label
            }),
            h('span', { className: 'ct-slider-value' },
                props.format ? props.format(props.value) : String(Math.round(props.value)))
        );
    }

    function SwatchButton(props) {
        return h('button', {
            type: 'button', className: 'ct-swatch' + (props.small ? ' ct-swatch-small' : ''),
            style: { background: props.hex, color: readableTextColor(props.hex) },
            title: (props.label || '') + ' ' + props.hex + ' — click to copy',
            'aria-label': 'Copy ' + props.hex,
            onClick: function () { if (props.onClick) props.onClick(props.hex); }
        },
            props.label && h('span', { className: 'ct-swatch-label' }, props.label),
            h('span', { className: 'ct-swatch-hex' }, props.hex)
        );
    }

    function ColorTools(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;

        function readStoredBase() {
            try {
                var stored = parseColor(localStorage.getItem('daily_color_base') || '');
                return stored ? toHex(stored) : '#4f8ef7';
            } catch (e) { return '#4f8ef7'; }
        }

        var tabPair = useState('palette'); var tab = tabPair[0], setTab = tabPair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'color') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var basePair = useState(readStoredBase); var baseHex = basePair[0], setBaseHex = basePair[1];
        var converterPair = useState(baseHex); var converterText = converterPair[0], setConverterText = converterPair[1];
        var namePair = useState('brand'); var exportName = namePair[0], setExportName = namePair[1];
        var fgPair = useState('#1f2937'); var fgHex = fgPair[0], setFgHex = fgPair[1];
        var bgPair = useState('#ffffff'); var bgHex = bgPair[0], setBgHex = bgPair[1];
        var imagePair = useState(null); var imageUrl = imagePair[0], setImageUrl = imagePair[1];
        var palettePair = useState([]); var extracted = palettePair[0], setExtracted = palettePair[1];
        var countPair = useState(5); var extractCount = countPair[0], setExtractCount = countPair[1];
        var dragPair = useState(false); var dragOver = dragPair[0], setDragOver = dragPair[1];
        var simPair = useState('protanopia'); var simType = simPair[0], setSimType = simPair[1];
        var simSourcePair = useState('harmonies'); var simSource = simSourcePair[0], setSimSource = simSourcePair[1];
        var toastPair = useState(''); var toast = toastPair[0], setToast = toastPair[1];

        var gTypePair = useState('linear'); var gType = gTypePair[0], setGType = gTypePair[1];
        var anglePair = useState(135); var gAngle = anglePair[0], setGAngle = anglePair[1];
        var shapePair = useState('circle'); var gShape = shapePair[0], setGShape = shapePair[1];
        var centerPair = useState({ x: 50, y: 50 }); var gCenter = centerPair[0], setGCenter = centerPair[1];
        var stopsPair = useState([
            { color: '#4f8ef7', pos: 0 }, { color: '#a78bfa', pos: 100 }
        ]); var gStops = stopsPair[0], setGStops = stopsPair[1];
        var gBasePair = useState('#141e30'); var gBase = gBasePair[0], setGBase = gBasePair[1];
        var blobsPair = useState([
            { color: '#7c3aed', x: 20, y: 25 },
            { color: '#0ea5e9', x: 80, y: 20 },
            { color: '#ec4899', x: 65, y: 85 }
        ]); var gBlobs = blobsPair[0], setGBlobs = blobsPair[1];

        var fileRef = useRef(null);
        var pixelRef = useRef(null);
        var imageUrlRef = useRef(null);
        var toastTimer = useRef(null);

        useEffect(function () {
            try { localStorage.setItem('daily_color_base', baseHex); } catch (e) { /* private mode */ }
        }, [baseHex]);

        useEffect(function () {
            return function () {
                if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
                if (toastTimer.current) clearTimeout(toastTimer.current);
            };
        }, []);

        useEffect(function () {
            if (pixelRef.current && pixelRef.current.length) {
                setExtracted(extractPalette(pixelRef.current, extractCount));
            }
        }, [extractCount]);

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

        function setBase(hex) {
            var parsed = parseColor(hex);
            if (!parsed) return;
            var normalized = toHex(parsed);
            setBaseHex(normalized);
            setConverterText(normalized);
        }

        function copySwatch(hex) { copyText(hex, hex); }

        var baseHarmonies = harmonies(baseHex);
        var baseScale = colorScale(baseHex);
        var converterValid = parseColor(converterText);

        function handleImageFile(file) {
            if (!file) return;
            if (!String(file.type || '').startsWith('image/')) {
                notify('Please choose an image file');
                return;
            }
            if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
            var url = URL.createObjectURL(file);
            imageUrlRef.current = url;
            setImageUrl(url);
            setExtracted([]);
            pixelRef.current = null;
            var img = new Image();
            img.onload = function () {
                try {
                    var maxSize = 200;
                    var scale = Math.min(1, maxSize / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
                    var width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
                    var height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
                    var canvas = document.createElement('canvas');
                    canvas.width = width; canvas.height = height;
                    var ctx = canvas.getContext('2d', { willReadFrequently: true });
                    ctx.drawImage(img, 0, 0, width, height);
                    var data = ctx.getImageData(0, 0, width, height).data;
                    var total = width * height;
                    var stride = Math.max(1, Math.floor(total / 8000));
                    var pixels = [];
                    for (var i = 0; i < total; i += stride) {
                        pixels.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]]);
                    }
                    pixelRef.current = pixels;
                    var palette = extractPalette(pixels, extractCount);
                    setExtracted(palette);
                    notify(palette.length ? 'Palette extracted ✓' : 'No colours found in that image');
                } catch (e) {
                    notify('Could not read that image');
                }
            };
            img.onerror = function () { notify('Could not load that image'); };
            img.src = url;
        }

        /* ── Palette tab ── */
        function renderPaletteTab() {
            var sections = [
                ['Complementary', baseHarmonies.complementary],
                ['Analogous', baseHarmonies.analogous],
                ['Triadic', baseHarmonies.triadic]
            ];
            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Palette generator'),
                h('p', { className: 'ct-hint' },
                    'Pick one base colour and get its harmonies plus a 50–900 design-system scale. Click any swatch to copy it.'),
                h(ColorField, { label: 'Base colour', value: baseHex, onChange: setBase },
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { setBase(randomHex()); },
                        title: 'Random colour'
                    }, h(Icon, { name: 'Shuffle', size: 14 }), ' Random')
                ),
                sections.map(function (section) {
                    return h('div', { key: section[0] },
                        h('div', { className: 'ct-section-label' }, section[0]),
                        h('div', {
                            className: 'ct-swatch-grid',
                            style: { gridTemplateColumns: 'repeat(' + section[1].length + ', minmax(0, 1fr))' }
                        }, section[1].map(function (hex, index) {
                            return h(SwatchButton, {
                                key: hex + '-' + index, hex: hex, onClick: copySwatch,
                                label: index === 0 && section[0] !== 'Analogous' ? 'Base' : null
                            });
                        }))
                    );
                }),
                h('div', null,
                    h('div', { className: 'ct-section-label' }, 'Design-system scale · 50–900'),
                    h('div', { className: 'ct-swatch-grid ct-scale-grid' },
                        baseScale.map(function (entry) {
                            return h(SwatchButton, {
                                key: entry.step, hex: entry.hex, small: true,
                                label: String(entry.step), onClick: copySwatch
                            });
                        }))
                ),
                h('div', { className: 'ct-row ct-export-row' },
                    h('label', { className: 'ct-label', htmlFor: 'ct-export-name' }, 'Scale name'),
                    h('input', {
                        id: 'ct-export-name', className: 'finput ct-name-input', value: exportName,
                        onChange: function (e) { setExportName(e.target.value); },
                        'aria-label': 'Colour scale name', spellCheck: false
                    }),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { copyText(cssVariablesForScale(baseScale, exportName), 'CSS variables'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' CSS variables'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { copyText(tailwindForScale(baseScale, exportName), 'Tailwind config'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Tailwind')
                )
            );
        }

        /* ── Contrast tab ── */
        function renderContrastTab() {
            var results = wcagResults(fgHex, bgHex);
            var ratioText = results.ratio.toFixed(2) + ':1';
            var checks = [
                ['AA · Normal text', '4.5:1', results.aaNormal],
                ['AA · Large text', '3:1', results.aaLarge],
                ['AAA · Normal text', '7:1', results.aaaNormal],
                ['AAA · Large text', '4.5:1', results.aaaLarge]
            ];

            function suggestionRow(target, label) {
                var suggested = nearestPassingColor(fgHex, bgHex, target);
                if (!suggested) return null;
                var suggestedRatio = contrastRatio(suggested, bgHex).toFixed(2);
                var already = suggested === toHex(parseColor(fgHex));
                return h('div', { className: 'ct-suggest' },
                    h(SwatchButton, { hex: suggested, small: true, onClick: copySwatch }),
                    h('div', { className: 'ct-suggest-text' },
                        h('div', null, label),
                        h('div', { className: 'ct-hint' },
                            suggested + ' · ' + suggestedRatio + ':1 against ' + bgHex +
                            (already ? '' : ' — nearest passing shade of your text colour'))
                    ),
                    !already && h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { setFgHex(suggested); notify('Text colour updated ✓'); }
                    }, 'Use suggested')
                );
            }

            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Contrast checker'),
                h('p', { className: 'ct-hint' },
                    'WCAG 2.1 results for a text/background pair. When a pair fails, the nearest passing shade is suggested.'),
                h('div', { className: 'ct-two-col' },
                    h(ColorField, { label: 'Text', value: fgHex, onChange: setFgHex }),
                    h(ColorField, { label: 'Background', value: bgHex, onChange: setBgHex })
                ),
                h('div', { className: 'ct-row' },
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () {
                            var oldFg = fgHex; setFgHex(bgHex); setBgHex(oldFg);
                        }
                    }, h(Icon, { name: 'ArrowLeftRight', size: 14 }), ' Swap colours'),
                    h('span', { className: 'ct-hint' }, 'Try: '),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { setFgHex('#000000'); setBgHex('#ffffff'); }
                    }, 'Black on white'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { setFgHex('#ffffff'); setBgHex('#000000'); }
                    }, 'White on black')
                ),
                h('div', { className: 'ct-ratio-row' },
                    h('div', { className: 'ct-ratio' }, ratioText),
                    h('div', { className: 'ct-chips' }, checks.map(function (check) {
                        return h('span', {
                            key: check[0],
                            className: 'ct-chip ' + (check[2] ? 'ct-chip-pass' : 'ct-chip-fail')
                        },
                            h(Icon, { name: check[2] ? 'Check' : 'X', size: 12 }),
                            ' ' + check[0] + ' (' + check[1] + ') ' + (check[2] ? 'Pass' : 'Fail')
                        );
                    }))
                ),
                h('div', {
                    className: 'ct-preview', style: { background: bgHex, color: fgHex },
                    'aria-label': 'Text preview in the chosen colours'
                },
                    h('div', { style: { fontSize: 22, fontWeight: 700 } }, 'Large heading sample'),
                    h('p', { style: { fontSize: 14, lineHeight: 1.5, marginTop: 6 } },
                        'Normal text sample — the quick brown fox jumps over the lazy dog at 14px.'),
                    h('span', {
                        style: {
                            display: 'inline-block', marginTop: 8, padding: '6px 14px',
                            borderRadius: 7, background: fgHex, color: bgHex, fontSize: 13, fontWeight: 600
                        }
                    }, 'Button label')
                ),
                !results.aaNormal
                    ? suggestionRow(4.5, 'Suggested text colour for AA normal text')
                    : (!results.aaaNormal
                        ? suggestionRow(7, 'Passes AA — nearest colour for AAA normal text')
                        : h('p', { className: 'ct-hint' }, 'Passes AAA for normal and large text. Nothing to fix.'))
            );
        }

        /* ── Converter tab ── */
        function onConverterText(event) {
            var value = event.target.value;
            setConverterText(value);
            var parsed = parseColor(value);
            if (parsed) setBaseHex(toHex(parsed));
        }

        function renderConverterTab() {
            var formats = formatsForColor(baseHex);
            var rgb = parseColor(baseHex);
            var hsl = rgbToHsl(rgb);
            var current = formats || { hex: '', rgb: '', hsl: '', oklch: '', cmyk: '' };
            var rows = [
                ['HEX', current.hex], ['RGB', current.rgb], ['HSL', current.hsl],
                ['OKLCH', current.oklch], ['CMYK', current.cmyk]
            ];

            function slider(label, value, min, max, onChange, format) {
                return h(SliderRow, {
                    label: label, value: value, min: min, max: max,
                    onChange: onChange, format: format
                });
            }

            function applyRgb(next) {
                var hex = toHex(next);
                setBaseHex(hex); setConverterText(hex);
            }

            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Color converter'),
                h('div', {
                    className: 'ct-converter-preview',
                    style: { background: baseHex, color: readableTextColor(baseHex) }
                }, current.hex),
                h('div', { className: 'ct-field' },
                    h('input', {
                        type: 'color', className: 'ct-picker', value: baseHex,
                        onChange: function (e) { setBase(e.target.value); },
                        'aria-label': 'Colour picker'
                    }),
                    h('div', { className: 'ct-field-text' },
                        h('label', { className: 'ct-label', htmlFor: 'ct-converter-input' }, 'Any format'),
                        h('input', {
                            id: 'ct-converter-input', className: 'finput', value: converterText,
                            onChange: onConverterText, spellCheck: false,
                            placeholder: '#4f8ef7, rgb(79, 142, 247), hsl(217 89% 64%), oklch(62.8% 0.158 256)',
                            'aria-label': 'Colour in any supported format',
                            'aria-invalid': !converterValid
                        })
                    )
                ),
                converterText && !converterValid &&
                    h('p', { className: 'ct-hint', role: 'alert' },
                        'Could not parse that colour — try #rrggbb, rgb(), hsl(), oklch() or cmyk().'),
                h('div', null, rows.map(function (row) {
                    return h('div', { key: row[0], className: 'ct-format-row' },
                        h('span', { className: 'ct-format-label' }, row[0]),
                        h('code', { className: 'ct-format-value' }, row[1]),
                        h('button', {
                            type: 'button', className: 'ibtn ct-copy-btn',
                            'aria-label': 'Copy ' + row[0] + ' value', title: 'Copy ' + row[0],
                            onClick: function () { copyText(row[1], row[0]); }
                        }, h(Icon, { name: 'Copy', size: 14 }))
                    );
                })),
                h('div', { className: 'ct-two-col' },
                    h('div', null,
                        h('div', { className: 'ct-section-label' }, 'RGB'),
                        slider('R', rgb.r, 0, 255, function (v) { applyRgb({ r: v, g: rgb.g, b: rgb.b }); }),
                        slider('G', rgb.g, 0, 255, function (v) { applyRgb({ r: rgb.r, g: v, b: rgb.b }); }),
                        slider('B', rgb.b, 0, 255, function (v) { applyRgb({ r: rgb.r, g: rgb.g, b: v }); })
                    ),
                    h('div', null,
                        h('div', { className: 'ct-section-label' }, 'HSL'),
                        slider('H', Math.round(hsl.h), 0, 360, function (v) {
                            applyRgb(hslToRgb(v, hsl.s, hsl.l));
                        }, function (v) { return Math.round(v) + '°'; }),
                        slider('S', Math.round(hsl.s * 100), 0, 100, function (v) {
                            applyRgb(hslToRgb(hsl.h, v / 100, hsl.l));
                        }, function (v) { return Math.round(v) + '%'; }),
                        slider('L', Math.round(hsl.l * 100), 0, 100, function (v) {
                            applyRgb(hslToRgb(hsl.h, hsl.s, v / 100));
                        }, function (v) { return Math.round(v) + '%'; })
                    )
                ),
                h('div', { className: 'ct-row ct-export-row' },
                    h('label', { className: 'ct-label', htmlFor: 'ct-converter-name' }, 'Name'),
                    h('input', {
                        id: 'ct-converter-name', className: 'finput ct-name-input', value: exportName,
                        onChange: function (e) { setExportName(e.target.value); },
                        'aria-label': 'Colour name for exports', spellCheck: false
                    })
                ),
                h('div', { className: 'ct-two-col' },
                    h('div', null,
                        h('div', { className: 'ct-section-label' }, 'CSS variables'),
                        h('pre', { className: 'ct-code' }, cssVariablesForColor(baseHex, exportName)),
                        h('button', {
                            type: 'button', className: 'btn',
                            onClick: function () { copyText(cssVariablesForColor(baseHex, exportName), 'CSS variables'); }
                        }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS variables')
                    ),
                    h('div', null,
                        h('div', { className: 'ct-section-label' },
                            'Tailwind config (full 50–900 scale of this colour)'),
                        h('pre', { className: 'ct-code' }, tailwindForScale(baseScale, exportName)),
                        h('button', {
                            type: 'button', className: 'btn',
                            onClick: function () { copyText(tailwindForScale(baseScale, exportName), 'Tailwind config'); }
                        }, h(Icon, { name: 'Copy', size: 14 }), ' Copy Tailwind config')
                    )
                )
            );
        }

        /* ── From image tab ── */
        function renderImageTab() {
            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Palette from image'),
                h('p', { className: 'ct-hint' },
                    'Upload a photo or screenshot — dominant colours are extracted locally in your browser. Nothing is uploaded.'),
                h('div', {
                    className: 'ct-dropzone' + (dragOver ? ' ct-drop-active' : ''),
                    tabIndex: 0, role: 'button',
                    'aria-label': 'Upload an image to extract its palette',
                    onClick: function () { if (fileRef.current) fileRef.current.click(); },
                    onKeyDown: function (e) {
                        if ((e.key === 'Enter' || e.key === ' ') && fileRef.current) {
                            e.preventDefault(); fileRef.current.click();
                        }
                    },
                    onDragOver: function (e) { e.preventDefault(); setDragOver(true); },
                    onDragLeave: function (e) {
                        if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
                    },
                    onDrop: function (e) {
                        e.preventDefault(); setDragOver(false);
                        if (e.dataTransfer.files && e.dataTransfer.files[0]) handleImageFile(e.dataTransfer.files[0]);
                    }
                },
                    h(Icon, { name: 'Image', size: 26 }),
                    h('div', null, dragOver ? 'Drop the image to extract its palette' : 'Drop an image here, or click to choose one'),
                    h('div', { className: 'ct-hint' }, 'PNG, JPEG, WebP or GIF')
                ),
                h('input', {
                    ref: fileRef, type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Choose an image',
                    onChange: function (e) {
                        if (e.target.files && e.target.files[0]) handleImageFile(e.target.files[0]);
                        e.target.value = '';
                    }
                }),
                h('div', { className: 'ct-row' },
                    h('label', { className: 'ct-label', htmlFor: 'ct-palette-count' }, 'Colours'),
                    h(PillSelect, {
                        value: extractCount,
                        onChange: function (v) { setExtractCount(Number(v)); },
                        ariaLabel: 'Number of colours to extract',
                        options: [4, 5, 6, 8, 10].map(function (n) { return { value: n, label: String(n) }; })
                    })
                ),
                imageUrl && h('img', {
                    src: imageUrl, alt: 'Uploaded image preview', className: 'ct-image-preview'
                }),
                extracted.length
                    ? h('div', { className: 'ct-swatch-grid' }, extracted.map(function (hex, index) {
                        return h('div', { key: hex + '-' + index, className: 'ct-extract-cell' },
                            h(SwatchButton, { hex: hex, onClick: copySwatch, label: '#' + (index + 1) }),
                            h('button', {
                                type: 'button', className: 'btn ct-set-base',
                                onClick: function () { setBase(hex); notify(hex + ' set as base colour'); }
                            }, 'Use as base')
                        );
                    }))
                    : h('p', { className: 'ct-hint' },
                        imageUrl ? 'Extracting colours…' : 'Your extracted palette will appear here. Click a colour to copy it, or use it as the base colour.')
            );
        }

        /* ── Vision simulator tab ── */
        function renderSimulatorTab() {
            var sourceOptions = [{ id: 'harmonies', label: 'Base harmonies' }];
            if (extracted.length) sourceOptions.push({ id: 'image', label: 'Image palette' });
            var sourceColors = simSource === 'image' && extracted.length
                ? extracted
                : Array.from(new Set([
                    baseHarmonies.analogous[0], baseHex, baseHarmonies.analogous[2],
                    baseHarmonies.complementary[1],
                    baseScale[2].hex, baseScale[7].hex
                ]));
            var simulated = simulatePalette(sourceColors, simType);
            var typeLabel = (SIM_TYPES.find(function (t) { return t.id === simType; }) || {}).label || simType;
            var matrix = simulationMatrix(simType) || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            var filterValues = matrix.map(function (row) {
                return row[0] + ' ' + row[1] + ' ' + row[2] + ' 0 0';
            }).join(' ') + ' 0 0 0 1 0';

            function mockCard(simulate) {
                var colors = simulate ? simulated : sourceColors;
                var bars = [55, 85, 65, 95];
                return h('div', { className: 'ct-mock' },
                    h('div', {
                        className: 'ct-mock-head',
                        style: { background: colors[1] || baseHex, color: readableTextColor(colors[1] || baseHex) }
                    }, simulate ? 'As ' + typeLabel + ' sees it' : 'Normal vision'),
                    h('div', { className: 'ct-chart' }, bars.map(function (height, index) {
                        return h('div', {
                            key: index, className: 'ct-bar',
                            style: { height: height + '%', background: colors[index % colors.length] }
                        });
                    })),
                    h('div', { className: 'ct-mock-line' }),
                    h('div', { className: 'ct-mock-line ct-mock-line-short' })
                );
            }

            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Colour blindness simulator'),
                h('p', { className: 'ct-hint' },
                    'Preview your palette, sample design and uploaded image the way protanopia, deuteranopia or tritanopia would see it. Simulation uses Machado et al. matrices and is approximate.'),
                h(Segmented, {
                    label: 'Colour vision deficiency', options: SIM_TYPES,
                    value: simType, onChange: setSimType
                }),
                h('div', { className: 'ct-row' },
                    h('label', { className: 'ct-label', htmlFor: 'ct-sim-source' }, 'Palette'),
                    h(PillSelect, {
                        value: simSource,
                        onChange: setSimSource,
                        ariaLabel: 'Palette to simulate',
                        options: sourceOptions.map(function (option) { return { value: option.id, label: option.label }; })
                    })
                ),
                h('div', null, sourceColors.map(function (hex, index) {
                    return h('div', { key: hex + '-' + index, className: 'ct-sim-row' },
                        h(SwatchButton, { hex: hex, small: true, onClick: copySwatch }),
                        h(Icon, { name: 'ArrowRight', size: 16 }),
                        h(SwatchButton, {
                            hex: simulated[index], small: true, onClick: copySwatch,
                            label: typeLabel
                        })
                    );
                })),
                h('div', { className: 'ct-two-col' }, mockCard(false), mockCard(true)),
                imageUrl && h('div', null,
                    h('svg', { width: 0, height: 0, 'aria-hidden': true, style: { position: 'absolute' } },
                        h('filter', { id: 'daily-cb-sim' },
                            h('feColorMatrix', { type: 'matrix', values: filterValues }))),
                    h('div', { className: 'ct-section-label' }, 'Uploaded image'),
                    h('div', { className: 'ct-two-col' },
                        h('figure', { className: 'ct-figure' },
                            h('img', { src: imageUrl, alt: 'Uploaded image, normal vision', className: 'ct-image-preview' }),
                            h('figcaption', null, 'Normal vision')),
                        h('figure', { className: 'ct-figure' },
                            h('img', {
                                src: imageUrl, alt: 'Uploaded image simulated as ' + typeLabel,
                                className: 'ct-image-preview', style: { filter: 'url(#daily-cb-sim)' }
                            }),
                            h('figcaption', null, typeLabel))
                    )
                )
            );
        }

        /* ── Gradients tab ── */
        function applyPreset(preset) {
            setGType(preset.type);
            if (preset.angle != null) setGAngle(preset.angle);
            if (preset.shape) setGShape(preset.shape);
            if (preset.centerX != null || preset.centerY != null) {
                setGCenter({ x: preset.centerX == null ? 50 : preset.centerX, y: preset.centerY == null ? 50 : preset.centerY });
            }
            if (preset.stops) setGStops(preset.stops.map(function (s) { return { color: s.color, pos: s.pos }; }));
            if (preset.base) setGBase(preset.base);
            if (preset.blobs) setGBlobs(preset.blobs.map(function (b) { return { color: b.color, x: b.x, y: b.y }; }));
            notify('Preset applied: ' + preset.name);
        }

        function renderGradientsTab() {
            var config = {
                type: gType, angle: gAngle, shape: gShape,
                centerX: gCenter.x, centerY: gCenter.y,
                stops: gStops, base: gBase, blobs: gBlobs
            };
            var css = gradientCss(config);

            function stopRow(stop, index) {
                return h('div', { key: index, className: 'ct-stop-row' },
                    h('input', {
                        type: 'color', className: 'ct-picker ct-picker-small', value: stop.color,
                        onChange: function (e) {
                            setGStops(gStops.map(function (s, i) {
                                return i === index ? { color: e.target.value, pos: s.pos } : s;
                            }));
                        },
                        'aria-label': 'Stop ' + (index + 1) + ' colour'
                    }),
                    h('code', { className: 'ct-stop-hex' }, stop.color),
                    h('input', {
                        type: 'range', className: 'ct-range', min: 0, max: 100, value: stop.pos,
                        onChange: function (e) {
                            var pos = Number(e.target.value);
                            setGStops(gStops.map(function (s, i) {
                                return i === index ? { color: s.color, pos: pos } : s;
                            }));
                        },
                        'aria-label': 'Stop ' + (index + 1) + ' position'
                    }),
                    h('span', { className: 'ct-slider-value' }, Math.round(stop.pos) + '%'),
                    h('button', {
                        type: 'button', className: 'ibtn', disabled: gStops.length <= 2,
                        'aria-label': 'Remove stop ' + (index + 1), title: 'Remove stop',
                        onClick: function () {
                            setGStops(gStops.filter(function (s, i) { return i !== index; }));
                        }
                    }, h(Icon, { name: 'X', size: 14 }))
                );
            }

            function blobRow(blob, index) {
                return h('div', { key: index, className: 'ct-blob-row' },
                    h('div', { className: 'ct-stop-row' },
                        h('input', {
                            type: 'color', className: 'ct-picker ct-picker-small', value: blob.color,
                            onChange: function (e) {
                                setGBlobs(gBlobs.map(function (b, i) {
                                    return i === index ? { color: e.target.value, x: b.x, y: b.y } : b;
                                }));
                            },
                            'aria-label': 'Blob ' + (index + 1) + ' colour'
                        }),
                        h('code', { className: 'ct-stop-hex' }, blob.color),
                        h('button', {
                            type: 'button', className: 'ibtn', disabled: gBlobs.length <= 1,
                            'aria-label': 'Remove blob ' + (index + 1), title: 'Remove blob',
                            onClick: function () {
                                setGBlobs(gBlobs.filter(function (b, i) { return i !== index; }));
                            }
                        }, h(Icon, { name: 'X', size: 14 }))
                    ),
                    h(SliderRow, {
                        label: 'X', value: blob.x, min: 0, max: 100,
                        onChange: function (v) {
                            setGBlobs(gBlobs.map(function (b, i) {
                                return i === index ? { color: b.color, x: v, y: b.y } : b;
                            }));
                        },
                        format: function (v) { return Math.round(v) + '%'; }
                    }),
                    h(SliderRow, {
                        label: 'Y', value: blob.y, min: 0, max: 100,
                        onChange: function (v) {
                            setGBlobs(gBlobs.map(function (b, i) {
                                return i === index ? { color: b.color, x: b.x, y: v } : b;
                            }));
                        },
                        format: function (v) { return Math.round(v) + '%'; }
                    })
                );
            }

            return h('div', { className: 'ct-pad' },
                h('div', { className: 'ct-title' }, 'Gradient builder'),
                h(Segmented, {
                    label: 'Gradient type',
                    options: [
                        { id: 'linear', label: 'Linear' },
                        { id: 'radial', label: 'Radial' },
                        { id: 'mesh', label: 'Mesh' }
                    ],
                    value: gType, onChange: setGType
                }),
                h('div', {
                    className: 'ct-gradient-preview', style: { background: css },
                    'aria-label': 'Gradient preview', role: 'img'
                }),
                h('pre', { className: 'ct-code' }, 'background: ' + css + ';'),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText('background: ' + css + ';', 'Gradient CSS'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS'),
                gType === 'linear' && h(SliderRow, {
                    label: 'Angle', value: gAngle, min: 0, max: 360,
                    onChange: setGAngle, format: function (v) { return Math.round(v) + '°'; }
                }),
                gType === 'radial' && h('div', null,
                    h('div', { className: 'ct-row' },
                        h('label', { className: 'ct-label', htmlFor: 'ct-radial-shape' }, 'Shape'),
                        h(PillSelect, {
                            value: gShape,
                            onChange: setGShape,
                            ariaLabel: 'Radial gradient shape',
                            options: [{ value: 'circle', label: 'Circle' }, { value: 'ellipse', label: 'Ellipse' }]
                        })
                    ),
                    h(SliderRow, {
                        label: 'Centre X', value: gCenter.x, min: 0, max: 100,
                        onChange: function (v) { setGCenter({ x: v, y: gCenter.y }); },
                        format: function (v) { return Math.round(v) + '%'; }
                    }),
                    h(SliderRow, {
                        label: 'Centre Y', value: gCenter.y, min: 0, max: 100,
                        onChange: function (v) { setGCenter({ x: gCenter.x, y: v }); },
                        format: function (v) { return Math.round(v) + '%'; }
                    })
                ),
                gType === 'mesh'
                    ? h('div', null,
                        h(ColorField, { label: 'Base colour', value: gBase, onChange: setGBase }),
                        h('div', { className: 'ct-section-label' }, 'Blobs'),
                        gBlobs.map(blobRow),
                        h('button', {
                            type: 'button', className: 'btn', disabled: gBlobs.length >= 6,
                            onClick: function () {
                                setGBlobs(gBlobs.concat([{ color: baseHex, x: 50, y: 50 }]));
                            }
                        }, h(Icon, { name: 'Plus', size: 14 }), ' Add blob')
                    )
                    : h('div', null,
                        h('div', { className: 'ct-section-label' }, 'Colour stops'),
                        gStops.map(stopRow),
                        h('button', {
                            type: 'button', className: 'btn', disabled: gStops.length >= 6,
                            onClick: function () {
                                var last = gStops[gStops.length - 1];
                                var color = last.color === baseHex ? '#ffffff' : baseHex;
                                setGStops(gStops.concat([{ color: color, pos: 100 }]));
                            }
                        }, h(Icon, { name: 'Plus', size: 14 }), ' Add stop')
                    ),
                h('div', null,
                    h('div', { className: 'ct-section-label' }, 'Presets'),
                    h('div', { className: 'ct-preset-grid' }, GRADIENT_PRESETS.map(function (preset) {
                        return h('button', {
                            key: preset.name, type: 'button', className: 'ct-preset',
                            onClick: function () { applyPreset(preset); },
                            title: 'Apply ' + preset.name + ' preset',
                            'aria-label': 'Apply ' + preset.name + ' gradient preset'
                        },
                            h('span', {
                                className: 'ct-preset-thumb',
                                style: { background: gradientCss(preset) }
                            }),
                            h('span', { className: 'ct-preset-name' },
                                preset.name + ' · ' + preset.type)
                        );
                    }))
                )
            );
        }

        var activeTab = TAB_OPTIONS_FALLBACK(tab);

        return h(Panel, {
            title: 'Color Tools', icon: 'Palette', onClose: onClose,
            initW: 1060, initH: 720, storageKey: 'colortools', className: 'color-tools-window'
        },
            h('div', { className: 'ct-root' },
                h('div', {
                    role: 'tablist', 'aria-label': 'Colour tool',
                    className: 'ct-tabs'
                }, TABS.map(function (item) {
                    var active = item.id === tab;
                    return h('button', {
                        key: item.id, type: 'button', role: 'tab', id: 'color-tab-' + item.id,
                        'aria-selected': active, className: 'ct-tab' + (active ? ' active' : ''),
                        onClick: function () { setTab(item.id); }
                    }, item.label);
                })),
                h('div', {
                    role: 'tabpanel', id: 'color-content',
                    'aria-labelledby': 'color-tab-' + tab, className: 'ct-scroll'
                },
                    activeTab === 'palette' ? renderPaletteTab()
                        : activeTab === 'contrast' ? renderContrastTab()
                        : activeTab === 'converter' ? renderConverterTab()
                        : activeTab === 'image' ? renderImageTab()
                        : activeTab === 'simulator' ? renderSimulatorTab()
                        : renderGradientsTab()
                ),
                toast && h('div', { role: 'status', className: 'ct-toast' }, toast)
            )
        );
    }

    function TAB_OPTIONS_FALLBACK(current) {
        return TABS.some(function (item) { return item.id === current; }) ? current : 'palette';
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyColorTools = {
        ColorTools: ColorTools,
        helpers: {
            clamp: clamp,
            clamp255: clamp255,
            normalizeHue: normalizeHue,
            parseColor: parseColor,
            toRgb: toRgb,
            toHex: toHex,
            rgbToHsl: rgbToHsl,
            hslToRgb: hslToRgb,
            rgbToOklch: rgbToOklch,
            oklchToRgb: oklchToRgb,
            rgbToCmyk: rgbToCmyk,
            cmykToRgb: cmykToRgb,
            formatRgb: formatRgb,
            formatHsl: formatHsl,
            formatOklch: formatOklch,
            formatCmyk: formatCmyk,
            formatsForColor: formatsForColor,
            relativeLuminance: relativeLuminance,
            contrastRatio: contrastRatio,
            wcagResults: wcagResults,
            nearestPassingColor: nearestPassingColor,
            readableTextColor: readableTextColor,
            mixRgb: mixRgb,
            SCALE_STEPS: SCALE_STEPS,
            colorScale: colorScale,
            shiftHue: shiftHue,
            harmonies: harmonies,
            COLOR_BLINDNESS_MATRICES: COLOR_BLINDNESS_MATRICES,
            simulationMatrix: simulationMatrix,
            simulateColor: simulateColor,
            simulatePalette: simulatePalette,
            extractPalette: extractPalette,
            slugifyColorName: slugifyColorName,
            cssVariablesForColor: cssVariablesForColor,
            cssVariablesForScale: cssVariablesForScale,
            tailwindForScale: tailwindForScale,
            rgbaString: rgbaString,
            gradientCss: gradientCss,
            GRADIENT_PRESETS: GRADIENT_PRESETS,
            randomHex: randomHex
        }
    };
})();
