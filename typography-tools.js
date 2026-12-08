/*
 * Daily. — Typography Tools
 * ------------------------------------------------------------------
 * Font pairing finder (Google Fonts, with your own preview text) ·
 * type scale generator (base × ratio → px/rem + line-height guide) ·
 * fluid type calculator (CSS clamp() between two viewports) ·
 * font tester (several fonts × weights × sizes, side by side).
 *
 * The module is a plain script loaded before React boots and exposes
 * `window.DailyTypographyTools`. All maths and catalogue logic lives
 * in `helpers` as small pure functions so it can be unit tested in
 * Node (see typography-tools.test.js). Google Fonts are fetched
 * lazily in the browser — and only for fonts actually previewed —
 * so previews fall back to system fonts while offline.
 */
(function () {
    'use strict';

    var h = function (type, props) {
        return window.React.createElement.apply(window.React, arguments);
    };

    /* ══════════════════════════════════════════════════════════
       PURE TYPOGRAPHY HELPERS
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

    /* ── Font catalogue (all free Google Fonts) ── */

    var FONT_CATALOG = [
        { family: 'Inter', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800, 900] },
        { family: 'DM Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'Open Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
        { family: 'Work Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
        { family: 'Manrope', category: 'sans-serif', weights: [400, 500, 600, 700, 800] },
        { family: 'Plus Jakarta Sans', category: 'sans-serif', weights: [400, 500, 600, 700, 800] },
        { family: 'Outfit', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'Sora', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800] },
        { family: 'Space Grotesk', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'Poppins', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'Montserrat', category: 'sans-serif', weights: [300, 400, 500, 600, 700, 800, 900] },
        { family: 'Oswald', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'IBM Plex Sans', category: 'sans-serif', weights: [300, 400, 500, 600, 700] },
        { family: 'Playfair Display', category: 'serif', weights: [400, 500, 600, 700, 800, 900] },
        { family: 'Fraunces', category: 'serif', weights: [400, 500, 600, 700, 900] },
        { family: 'Lora', category: 'serif', weights: [400, 500, 600, 700] },
        { family: 'Merriweather', category: 'serif', weights: [300, 400, 700, 900] },
        { family: 'Libre Baskerville', category: 'serif', weights: [400, 700] },
        { family: 'DM Serif Display', category: 'serif', weights: [400] },
        { family: 'PT Serif', category: 'serif', weights: [400, 700] },
        { family: 'Source Serif 4', category: 'serif', weights: [400, 600, 700] },
        { family: 'EB Garamond', category: 'serif', weights: [400, 500, 600, 700, 800] },
        { family: 'Instrument Serif', category: 'serif', weights: [400] },
        { family: 'IBM Plex Serif', category: 'serif', weights: [400, 500, 600, 700] },
        { family: 'IBM Plex Mono', category: 'monospace', weights: [400, 500, 600, 700] },
        { family: 'JetBrains Mono', category: 'monospace', weights: [300, 400, 500, 600, 700, 800] },
        { family: 'Roboto Mono', category: 'monospace', weights: [300, 400, 500, 600, 700] },
        { family: 'DM Mono', category: 'monospace', weights: [400, 500] },
        { family: 'Bebas Neue', category: 'display', weights: [400] },
        { family: 'Caveat', category: 'handwriting', weights: [400, 500, 600, 700] }
    ];

    var CATEGORY_LABELS = {
        'sans-serif': 'Sans-serif',
        'serif': 'Serif',
        'monospace': 'Monospace',
        'display': 'Display',
        'handwriting': 'Handwriting'
    };

    var CATEGORY_FALLBACKS = {
        'sans-serif': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        'serif': 'Georgia, "Times New Roman", serif',
        'monospace': 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
        'display': '"Arial Narrow", system-ui, sans-serif',
        'handwriting': '"Segoe Script", cursive'
    };

    function getFont(family) {
        var wanted = String(family == null ? '' : family).trim().toLowerCase();
        for (var i = 0; i < FONT_CATALOG.length; i += 1) {
            if (FONT_CATALOG[i].family.toLowerCase() === wanted) return FONT_CATALOG[i];
        }
        return null;
    }

    function fontStack(family) {
        var font = getFont(family);
        var name = font ? font.family : String(family == null ? '' : family).trim();
        if (!name) return CATEGORY_FALLBACKS['sans-serif'];
        var fallback = font ? CATEGORY_FALLBACKS[font.category] : CATEGORY_FALLBACKS['sans-serif'];
        return '"' + name + '", ' + fallback;
    }

    function bestWeight(font, preferred) {
        var wanted = Number(preferred) || 400;
        if (!font || !font.weights || !font.weights.length) return wanted;
        if (font.weights.indexOf(wanted) >= 0) return wanted;
        var best = font.weights[0];
        font.weights.forEach(function (weight) {
            if (Math.abs(weight - wanted) < Math.abs(best - wanted)) best = weight;
        });
        return best;
    }

    /* Pure URL builder — also used by the browser loader below. */
    function googleFontsUrl(requests) {
        var byFamily = new Map();
        (Array.isArray(requests) ? requests : []).forEach(function (request) {
            var family = typeof request === 'string'
                ? request : String((request && request.family) || '').trim();
            if (!family) return;
            var weights = !request || typeof request === 'string'
                ? [] : (Array.isArray(request.weights) ? request.weights : []);
            var existing = byFamily.get(family) || [];
            weights.forEach(function (weight) {
                var value = Math.round(Number(weight));
                if (Number.isFinite(value) && value >= 100 && value <= 900 &&
                    existing.indexOf(value) < 0) existing.push(value);
            });
            byFamily.set(family, existing);
        });
        var families = Array.from(byFamily.keys()).sort();
        var base = 'https://fonts.googleapis.com/css2';
        if (!families.length) return base + '?display=swap';
        var params = families.map(function (family) {
            var weights = byFamily.get(family).slice().sort(function (a, b) { return a - b; });
            var encoded = family.trim().replace(/\s+/g, '+');
            return 'family=' + encoded + (weights.length ? ':wght@' + weights.join(';') : '');
        });
        return base + '?' + params.join('&') + '&display=swap';
    }

    function googleFontsImportCss(requests) {
        var url = googleFontsUrl(requests);
        return "@import url('" + url + "');";
    }

    /* ── Curated pairings ── */

    var FONT_PAIRINGS = [
        { id: 'playfair-inter', name: 'Elegant Editorial', heading: 'Playfair Display', body: 'Inter', tags: ['editorial', 'elegant'], description: 'High-contrast serif headlines over a neutral grotesque.' },
        { id: 'dm-serif-dm-sans', name: 'Modern Minimal', heading: 'DM Serif Display', body: 'DM Sans', tags: ['minimal', 'modern'], description: 'One superfamily, two voices: character up top, calm below.' },
        { id: 'lora-manrope', name: 'Soft Bookish', heading: 'Lora', body: 'Manrope', tags: ['editorial', 'friendly'], description: 'Warm book serif with a friendly, rounded sans.' },
        { id: 'space-grotesk-inter', name: 'Technical Modern', heading: 'Space Grotesk', tags: ['technical', 'modern'], body: 'Inter', description: 'Quirky technical headlines, impeccably neutral body text.' },
        { id: 'inter-inter', name: 'Single Family Minimal', heading: 'Inter', body: 'Inter', tags: ['minimal', 'modern'], description: 'Weight and size contrast inside one family.' },
        { id: 'poppins-poppins', name: 'Geometric Clean', heading: 'Poppins', body: 'Poppins', tags: ['geometric', 'minimal'], description: 'Geometric circles throughout; differentiate with weight.' },
        { id: 'montserrat-open-sans', name: 'Corporate Friendly', heading: 'Montserrat', body: 'Open Sans', tags: ['modern', 'friendly'], description: 'Confident geometric headings, highly legible body copy.' },
        { id: 'oswald-inter', name: 'Bold Condensed', heading: 'Oswald', body: 'Inter', tags: ['bold', 'modern'], description: 'Tall condensed headlines that leave room for content.' },
        { id: 'bebas-work-sans', name: 'Poster Bold', heading: 'Bebas Neue', body: 'Work Sans', tags: ['bold', 'display'], description: 'All-caps poster type over a workhorse sans.' },
        { id: 'libre-baskerville-inter', name: 'Classic Editorial', heading: 'Libre Baskerville', body: 'Inter', tags: ['classic', 'editorial'], description: 'Traditional book serif, contemporary sans body.' },
        { id: 'plex-serif-plex-sans', name: 'Technical Corporate', heading: 'IBM Plex Serif', body: 'IBM Plex Sans', tags: ['technical', 'classic'], description: 'A matched engineering-grade serif/sans pair.' },
        { id: 'instrument-dm-sans', name: 'Trendy Elegant', heading: 'Instrument Serif', body: 'DM Sans', tags: ['elegant', 'modern'], description: 'Delicate high-contrast serif with airy sans body.' },
        { id: 'garamond-inter', name: 'Classic Book', heading: 'EB Garamond', body: 'Inter', tags: ['classic', 'editorial'], description: 'Old-style book face for long-form reading.' },
        { id: 'caveat-manrope', name: 'Handwritten Friendly', heading: 'Caveat', body: 'Manrope', tags: ['friendly'], description: 'Handwritten headlines, clear sans underneath.' },
        { id: 'jetbrains-inter', name: 'Developer Docs', heading: 'JetBrains Mono', body: 'Inter', tags: ['technical'], description: 'Monospace headlines signal code and tooling docs.' },
        { id: 'sora-inter', name: 'Modern Geometric', heading: 'Sora', body: 'Inter', tags: ['modern', 'geometric'], description: 'Futuristic geometric headings, neutral body.' },
        { id: 'pt-serif-work-sans', name: 'Journalistic', heading: 'PT Serif', body: 'Work Sans', tags: ['editorial', 'classic'], description: 'Newspaper serif with a sturdy sans for captions.' },
        { id: 'fraunces-dm-sans', name: 'Warm Display', heading: 'Fraunces', body: 'DM Sans', tags: ['elegant', 'editorial'], description: 'Soft, wonky display serif over a calm grotesque.' }
    ];

    var PAIRING_MOODS = ['editorial', 'modern', 'minimal', 'elegant', 'bold', 'technical', 'friendly', 'classic', 'geometric'];

    function filterPairings(pairings, options) {
        var list = Array.isArray(pairings) ? pairings : FONT_PAIRINGS;
        var opts = options || {};
        var mood = String(opts.mood || 'all').toLowerCase();
        var query = String(opts.query || '').trim().toLowerCase();
        return list.filter(function (pairing) {
            if (mood !== 'all' && (pairing.tags || []).indexOf(mood) < 0) return false;
            if (!query) return true;
            var haystack = [pairing.name, pairing.heading, pairing.body,
                (pairing.tags || []).join(' '), pairing.description || ''].join(' ').toLowerCase();
            return haystack.indexOf(query) >= 0;
        });
    }

    function generatePairing(rng) {
        var random = typeof rng === 'function' ? rng : Math.random;
        function pick(pool) {
            if (!pool.length) return null;
            return pool[Math.floor(random() * pool.length) % pool.length];
        }
        var headingPool = FONT_CATALOG.filter(function (font) {
            return ['display', 'serif', 'sans-serif'].indexOf(font.category) >= 0;
        });
        var heading = pick(headingPool);
        if (!heading) return null;
        var bodyPool;
        if (heading.category === 'sans-serif') {
            bodyPool = (random() < 0.5
                ? FONT_CATALOG.filter(function (f) { return f.category === 'serif'; })
                : FONT_CATALOG.filter(function (f) { return f.category === 'sans-serif'; }));
        } else {
            bodyPool = FONT_CATALOG.filter(function (f) { return f.category === 'sans-serif'; });
        }
        bodyPool = bodyPool.filter(function (font) { return font.family !== heading.family; });
        var body = pick(bodyPool);
        if (!body) return null;
        return {
            id: 'shuffle-pick',
            name: 'Shuffle Pick',
            heading: heading.family,
            body: body.family,
            tags: ['shuffle'],
            description: CATEGORY_LABELS[heading.category] + ' headlines (' + heading.family +
                ') with ' + CATEGORY_LABELS[body.category].toLowerCase() + ' body text (' + body.family + ').'
        };
    }

    function pairingCss(pairing) {
        if (!pairing) return '';
        return '.font-heading {\n  font-family: ' + fontStack(pairing.heading) + ';\n}\n' +
            '.font-body {\n  font-family: ' + fontStack(pairing.body) + ';\n}';
    }

    /* ── Type scale ── */

    var RATIO_PRESETS = [
        { name: 'Major second', value: 1.125 },
        { name: 'Minor third', value: 1.2 },
        { name: 'Major third', value: 1.25 },
        { name: 'Perfect fourth', value: 1.333 },
        { name: 'Augmented fourth', value: 1.414 },
        { name: 'Perfect fifth', value: 1.5 },
        { name: 'Golden section', value: 1.618 }
    ];

    var TYPE_STEP_DEFS = [
        { name: 'xs', exponent: -2 },
        { name: 'sm', exponent: -1 },
        { name: 'base', exponent: 0 },
        { name: 'lg', exponent: 1 },
        { name: 'xl', exponent: 2 },
        { name: '2xl', exponent: 3 },
        { name: '3xl', exponent: 4 },
        { name: '4xl', exponent: 5 },
        { name: '5xl', exponent: 6 },
        { name: '6xl', exponent: 7 },
        { name: '7xl', exponent: 8 },
        { name: '8xl', exponent: 9 }
    ];

    /* Line-height shrinks as type grows: airy for text, tight for display. */
    function lineHeightRecommendation(sizePx) {
        var size = finiteOr(sizePx, 16);
        if (size <= 16) return 1.6;
        if (size <= 20) return 1.5;
        if (size <= 26) return 1.42;
        if (size <= 34) return 1.32;
        if (size <= 44) return 1.24;
        if (size <= 60) return 1.16;
        if (size <= 84) return 1.1;
        return 1.05;
    }

    function generateTypeScale(baseSizePx, ratio, rootSizePx) {
        var base = clamp(finiteOr(baseSizePx, 16), 1, 500);
        var stepRatio = clamp(finiteOr(ratio, 1.25), 1.01, 3);
        var root = clamp(finiteOr(rootSizePx, 16), 1, 500);
        return TYPE_STEP_DEFS.map(function (step) {
            var sizePx = roundTo(base * Math.pow(stepRatio, step.exponent), 2);
            return {
                name: step.name,
                exponent: step.exponent,
                sizePx: sizePx,
                sizeRem: roundTo(sizePx / root, 4),
                lineHeight: lineHeightRecommendation(sizePx)
            };
        });
    }

    function cssForScale(scale) {
        if (!Array.isArray(scale) || !scale.length) return '';
        var variables = scale.map(function (entry) {
            return '  --font-size-' + entry.name + ': ' + formatNumber(entry.sizeRem) + 'rem;';
        }).join('\n');
        var classes = scale.map(function (entry) {
            return '.text-' + entry.name + ' {\n  font-size: ' + formatNumber(entry.sizeRem) +
                'rem;\n  line-height: ' + entry.lineHeight + ';\n}';
        }).join('\n');
        return ':root {\n' + variables + '\n}\n\n' + classes;
    }

    function cssRuleForScaleEntry(entry) {
        if (!entry) return '';
        return '.text-' + entry.name + ' {\n  font-size: ' + formatNumber(entry.sizeRem) +
            'rem;\n  line-height: ' + entry.lineHeight + ';\n}';
    }

    /* ── Fluid type ── */

    var FLUID_PRESETS = [
        { name: 'Body text', minSizePx: 16, maxSizePx: 20 },
        { name: 'Subheading', minSizePx: 20, maxSizePx: 28 },
        { name: 'Heading', minSizePx: 28, maxSizePx: 44 },
        { name: 'Display', minSizePx: 40, maxSizePx: 88 }
    ];

    function formatFluidPreferred(interceptRem, slopeVw) {
        var intercept = roundTo(interceptRem, 4);
        var slope = roundTo(slopeVw, 4);
        if (slope === 0) return formatNumber(intercept) + 'rem';
        if (intercept === 0) return formatNumber(slope) + 'vw';
        if (intercept > 0 && slope > 0) return formatNumber(intercept) + 'rem + ' + formatNumber(slope) + 'vw';
        if (intercept > 0 && slope < 0) return formatNumber(intercept) + 'rem - ' + formatNumber(-slope) + 'vw';
        if (intercept < 0 && slope > 0) return formatNumber(slope) + 'vw - ' + formatNumber(-intercept) + 'rem';
        return formatNumber(slope) + 'vw - ' + formatNumber(-intercept) + 'rem';
    }

    function fluidType(config) {
        var cfg = config || {};
        var minSizePx = finiteOr(cfg.minSizePx, 16);
        var maxSizePx = finiteOr(cfg.maxSizePx, 24);
        var minViewportPx = finiteOr(cfg.minViewportPx, 360);
        var maxViewportPx = finiteOr(cfg.maxViewportPx, 1280);
        var rootSizePx = finiteOr(cfg.rootSizePx, 16);
        var valid = rootSizePx > 0 && maxViewportPx > minViewportPx &&
            [minSizePx, maxSizePx, minViewportPx, maxViewportPx].every(function (v) { return Number.isFinite(v); });
        if (!valid) {
            return {
                valid: false, clamp: '', preferred: '',
                minSizePx: minSizePx, maxSizePx: maxSizePx,
                minViewportPx: minViewportPx, maxViewportPx: maxViewportPx, rootSizePx: rootSizePx,
                minRem: 0, maxRem: 0, slopeVw: 0, interceptRem: 0, interceptPx: minSizePx, slopePxPerPx: 0
            };
        }
        var slopePxPerPx = (maxSizePx - minSizePx) / (maxViewportPx - minViewportPx);
        var interceptPx = minSizePx - slopePxPerPx * minViewportPx;
        var slopeVw = roundTo(slopePxPerPx * 100, 4);
        var interceptRem = roundTo(interceptPx / rootSizePx, 4);
        var minRem = roundTo(minSizePx / rootSizePx, 4);
        var maxRem = roundTo(maxSizePx / rootSizePx, 4);
        var preferred = formatFluidPreferred(interceptRem, slopeVw);
        return {
            valid: true,
            minSizePx: minSizePx, maxSizePx: maxSizePx,
            minViewportPx: minViewportPx, maxViewportPx: maxViewportPx, rootSizePx: rootSizePx,
            minRem: minRem, maxRem: maxRem,
            slopeVw: slopeVw, interceptRem: interceptRem,
            interceptPx: interceptPx, slopePxPerPx: slopePxPerPx,
            preferred: preferred,
            clamp: 'clamp(' + formatNumber(minRem) + 'rem, ' + preferred + ', ' + formatNumber(maxRem) + 'rem)'
        };
    }

    function fluidSizeAtViewport(config, viewportPx) {
        var cfg = config || {};
        var fluid = fluidType(cfg);
        if (!fluid.valid) return clamp(finiteOr(cfg.minSizePx, 16), 0, 10000);
        var viewport = finiteOr(viewportPx, fluid.minViewportPx);
        var lo = Math.min(fluid.minSizePx, fluid.maxSizePx);
        var hi = Math.max(fluid.minSizePx, fluid.maxSizePx);
        return roundTo(clamp(fluid.interceptPx + fluid.slopePxPerPx * viewport, lo, hi), 2);
    }

    function fluidCssText(fluid) {
        if (!fluid || !fluid.valid || !fluid.clamp) return '';
        return '.fluid-text {\n  font-size: ' + fluid.clamp + ';\n}';
    }

    /* ══════════════════════════════════════════════════════════
       GOOGLE FONTS LOADER (browser only; failures fall back to
       the system stacks from fontStack())
       ══════════════════════════════════════════════════════════ */

    var googleFontLoads = new Map();

    function loadGoogleFontFamily(family, weights) {
        var specs = [
            googleFontsUrl([{ family: family, weights: weights }]),
            googleFontsUrl([{ family: family }])
        ];
        var lastError = null;
        function attempt(index) {
            if (index >= specs.length) {
                return Promise.reject(lastError || new Error('Could not load ' + family));
            }
            var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
            return fetch(specs[index], controller ? { signal: controller.signal } : undefined)
                .then(function (response) {
                    if (timer) clearTimeout(timer);
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    return response.text();
                })
                .then(function (css) {
                    if (!/@font-face/.test(css)) throw new Error('No font data returned');
                    var style = document.createElement('style');
                    style.setAttribute('data-daily-font', family);
                    style.textContent = css;
                    document.head.appendChild(style);
                    if (document.fonts && document.fonts.load) {
                        return Promise.all(weights.map(function (weight) {
                            return document.fonts.load(weight + ' 64px "' + family + '"').catch(function () { return null; });
                        }));
                    }
                    return null;
                })
                .catch(function (error) {
                    if (timer) clearTimeout(timer);
                    lastError = error;
                    return attempt(index + 1);
                });
        }
        return attempt(0);
    }

    function ensureGoogleFonts(requests) {
        if (typeof document === 'undefined' || typeof fetch !== 'function') return;
        (Array.isArray(requests) ? requests : []).forEach(function (request) {
            var family = typeof request === 'string'
                ? request : String((request && request.family) || '').trim();
            if (!family || googleFontLoads.has(family)) return;
            var weights = !request || typeof request === 'string'
                ? [400] : (Array.isArray(request.weights) && request.weights.length ? request.weights : [400]);
            var promise = loadGoogleFontFamily(family, weights).catch(function () {
                googleFontLoads.delete(family);
            });
            googleFontLoads.set(family, promise);
        });
    }

    /* ══════════════════════════════════════════════════════════
       REACT PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'pairings', label: 'Pairings' },
        { id: 'scale', label: 'Type scale' },
        { id: 'fluid', label: 'Fluid type' },
        { id: 'tester', label: 'Font tester' }
    ];

    function Segmented(props) {
        return h('div', {
            className: 'tt-seg', role: 'group', 'aria-label': props.label || ''
        }, props.options.map(function (option) {
            var active = props.value === option.id;
            return h('button', {
                key: option.id, type: 'button', className: 'tt-seg-btn' + (active ? ' active' : ''),
                'aria-pressed': active, title: option.hint || option.label,
                onClick: function () { props.onChange(option.id); }
            }, option.label);
        }));
    }

    function SliderRow(props) {
        return h('div', { className: 'tt-slider-row' },
            h('span', { className: 'tt-slider-label' }, props.label),
            h('input', {
                type: 'range', className: 'tt-range', min: props.min, max: props.max,
                step: props.step || 1, value: props.value,
                onChange: function (event) { props.onChange(Number(event.target.value)); },
                'aria-label': props.label
            }),
            h('span', { className: 'tt-slider-value' },
                props.format ? props.format(props.value) : String(Math.round(props.value)))
        );
    }

    function LabeledInput(props) {
        return h('div', { className: 'tt-field' },
            h('label', { className: 'tt-label', htmlFor: props.id }, props.label),
            h('input', {
                id: props.id, className: 'finput', value: props.value,
                onChange: function (event) { props.onChange(event.target.value); },
                placeholder: props.placeholder || '', spellCheck: false,
                'aria-label': props.label
            })
        );
    }

    function TypographyTools(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;

        var tabPair = useState('pairings'); var tab = tabPair[0], setTab = tabPair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'typo') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var headingPair = useState('Designing beautiful interfaces'); var headingText = headingPair[0], setHeadingText = headingPair[1];
        var bodyPair = useState('Good typography is invisible. Pair a characterful heading with a calm, legible body face and your words do the talking — try your own copy here.');
        var bodyText = bodyPair[0], setBodyText = bodyPair[1];
        var moodPair = useState('all'); var mood = moodPair[0], setMood = moodPair[1];
        var searchPair = useState(''); var pairingSearch = searchPair[0], setPairingSearch = searchPair[1];
        var featuredPair = useState(null); var featuredPairing = featuredPair[0], setFeaturedPairing = featuredPair[1];
        var testerTextPair = useState('The quick brown fox jumps over the lazy dog');
        var testerText = testerTextPair[0], setTesterText = testerTextPair[1];
        var testerSizePair = useState(28); var testerSize = testerSizePair[0], setTesterSize = testerSizePair[1];
        var testerFontsPair = useState(['Inter', 'Playfair Display', 'Space Grotesk']);
        var testerFonts = testerFontsPair[0], setTesterFonts = testerFontsPair[1];
        var testerSearchPair = useState(''); var testerSearch = testerSearchPair[0], setTesterSearch = testerSearchPair[1];
        var basePair = useState(16); var scaleBase = basePair[0], setScaleBase = basePair[1];
        var ratioPair = useState(1.25); var scaleRatio = ratioPair[0], setScaleRatio = ratioPair[1];
        var rootPair = useState(16); var rootSize = rootPair[0], setRootSize = rootPair[1];
        var fluidMinPair = useState(16); var fluidMinSize = fluidMinPair[0], setFluidMinSize = fluidMinPair[1];
        var fluidMaxPair = useState(24); var fluidMaxSize = fluidMaxPair[0], setFluidMaxSize = fluidMaxPair[1];
        var fluidMinVpPair = useState(360); var fluidMinVp = fluidMinVpPair[0], setFluidMinVp = fluidMinVpPair[1];
        var fluidMaxVpPair = useState(1280); var fluidMaxVp = fluidMaxVpPair[0], setFluidMaxVp = fluidMaxVpPair[1];
        var fluidVpPair = useState(800); var fluidVp = fluidVpPair[0], setFluidVp = fluidVpPair[1];
        var toastPair = useState(''); var toast = toastPair[0], setToast = toastPair[1];
        var toastTimer = useRef(null);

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

        var filteredPairings = filterPairings(FONT_PAIRINGS, { mood: mood, query: pairingSearch });
        var scale = generateTypeScale(scaleBase, scaleRatio, rootSize);
        var fluidConfig = {
            minSizePx: fluidMinSize, maxSizePx: fluidMaxSize,
            minViewportPx: fluidMinVp, maxViewportPx: fluidMaxVp, rootSizePx: rootSize
        };
        var fluid = fluidType(fluidConfig);
        var fluidCurrentPx = fluidSizeAtViewport(fluidConfig, fluidVp);

        function pairingFontRequests(pairing) {
            var headingFont = getFont(pairing.heading);
            var bodyFont = getFont(pairing.body);
            return [
                { family: pairing.heading, weights: [bestWeight(headingFont, 700), 400] },
                { family: pairing.body, weights: [400, 500] }
            ];
        }

        var pairingLoadKey = filteredPairings.map(function (p) { return p.id; }).join(',') +
            '|' + (featuredPairing ? featuredPairing.heading + '+' + featuredPairing.body : '');
        useEffect(function () {
            var requests = [];
            filteredPairings.forEach(function (pairing) {
                requests = requests.concat(pairingFontRequests(pairing));
            });
            if (featuredPairing) requests = requests.concat(pairingFontRequests(featuredPairing));
            ensureGoogleFonts(requests);
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [pairingLoadKey]);

        var testerFontsKey = testerFonts.join(',');
        useEffect(function () {
            ensureGoogleFonts(testerFonts.map(function (family) {
                var font = getFont(family);
                return { family: family, weights: font ? font.weights : [400] };
            }));
        }, [testerFontsKey]);

        useEffect(function () {
            return function () { if (toastTimer.current) clearTimeout(toastTimer.current); };
        }, []);

        /* ── Pairings tab ── */
        function renderPairingCard(pairing) {
            var headingFont = getFont(pairing.heading);
            var bodyFont = getFont(pairing.body);
            var headingWeight = bestWeight(headingFont, 700);
            var bodyWeights = [400, 500].filter(function (w) {
                return !bodyFont || bodyFont.weights.indexOf(w) >= 0;
            });
            if (!bodyWeights.length) bodyWeights = [bestWeight(bodyFont, 400)];
            return h('div', { key: pairing.id + pairing.heading + pairing.body, className: 'tt-card' },
                h('div', { className: 'tt-card-head' },
                    h('span', { className: 'tt-card-name' }, pairing.name),
                    h('span', { className: 'tt-tags' }, (pairing.tags || []).map(function (tag) {
                        return h('span', { key: tag, className: 'tt-tag' }, tag);
                    }))
                ),
                h('div', {
                    className: 'tt-sample-heading',
                    style: { fontFamily: fontStack(pairing.heading), fontWeight: headingWeight }
                }, headingText.trim() || 'Heading preview'),
                h('p', {
                    className: 'tt-sample-body',
                    style: { fontFamily: fontStack(pairing.body) }
                }, bodyText.trim() || 'Body preview text goes here.'),
                h('div', { className: 'tt-hint' },
                    pairing.heading + ' · ' + (CATEGORY_LABELS[headingFont ? headingFont.category : 'sans-serif']) +
                    '  →  ' + pairing.body + ' · ' + (CATEGORY_LABELS[bodyFont ? bodyFont.category : 'sans-serif'])),
                pairing.description && h('p', { className: 'tt-hint' }, pairing.description),
                h('div', { className: 'tt-row' },
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () {
                            copyText(googleFontsImportCss([
                                { family: pairing.heading, weights: [headingWeight] },
                                { family: pairing.body, weights: bodyWeights }
                            ]), 'Google Fonts import');
                        }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy import'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { copyText(pairingCss(pairing), 'Font-family CSS'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () {
                            setTesterFonts(Array.from(new Set([pairing.heading, pairing.body])));
                            setTab('tester');
                            notify('Loaded in Font tester ✓');
                        }
                    }, 'Test fonts')
                )
            );
        }

        function renderPairingsTab() {
            var moodOptions = [{ id: 'all', label: 'All' }].concat(
                PAIRING_MOODS.map(function (m) { return { id: m, label: m[0].toUpperCase() + m.slice(1) }; }));
            return h('div', { className: 'tt-pad' },
                h('div', { className: 'tt-title' }, 'Font pairing finder'),
                h('p', { className: 'tt-hint' },
                    'Curated heading + body combinations from free Google Fonts. Type your own text to preview every pairing live. Fonts load from Google Fonts when online; offline they fall back to system fonts.'),
                h('div', { className: 'tt-two-col' },
                    h(LabeledInput, {
                        id: 'tt-heading-text', label: 'Heading preview text',
                        value: headingText, onChange: setHeadingText,
                        placeholder: 'Your heading text'
                    }),
                    h(LabeledInput, {
                        id: 'tt-body-text', label: 'Body preview text',
                        value: bodyText, onChange: setBodyText,
                        placeholder: 'Your body text'
                    })
                ),
                h('div', { className: 'tt-row' },
                    h(Segmented, { label: 'Pairing mood', options: moodOptions, value: mood, onChange: setMood }),
                    h('input', {
                        className: 'finput tt-search-input', value: pairingSearch,
                        onChange: function (e) { setPairingSearch(e.target.value); },
                        placeholder: 'Search fonts or pairings…', spellCheck: false,
                        'aria-label': 'Search pairings'
                    }),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () {
                            var generated = generatePairing();
                            if (generated) {
                                setFeaturedPairing(generated);
                                notify('Shuffle pick: ' + generated.heading + ' + ' + generated.body);
                            }
                        }
                    }, h(Icon, { name: 'Shuffle', size: 14 }), ' Shuffle a pairing')
                ),
                featuredPairing && h('div', null,
                    h('div', { className: 'tt-section-label' }, 'Your shuffle pick'),
                    renderPairingCard(featuredPairing)
                ),
                filteredPairings.length
                    ? h('div', { className: 'tt-pairing-grid' }, filteredPairings.map(renderPairingCard))
                    : h('p', { className: 'tt-hint' }, 'No pairings match that mood and search. Try a font name like “Lora”.')
            );
        }

        /* ── Type scale tab ── */
        function renderScaleTab() {
            var activePreset = null;
            RATIO_PRESETS.forEach(function (preset) {
                if (Math.abs(preset.value - scaleRatio) < 1e-9) activePreset = preset;
            });
            return h('div', { className: 'tt-pad' },
                h('div', { className: 'tt-title' }, 'Type scale generator'),
                h('p', { className: 'tt-hint' },
                    'Pick a base size and a musical ratio — every step is base × ratioⁿ. Sizes are shown in px and rem, with a recommended line-height per step.'),
                h('div', { className: 'tt-controls-grid' },
                    h('div', null,
                        h('div', { className: 'tt-section-label' }, 'Base size'),
                        h(SliderRow, {
                            label: 'Base', value: scaleBase, min: 12, max: 24, step: 0.5,
                            onChange: setScaleBase, format: function (v) { return formatNumber(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Root', value: rootSize, min: 12, max: 20, step: 1,
                            onChange: setRootSize, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h('p', { className: 'tt-hint' }, 'Root size converts px → rem (browser default is 16px).')
                    ),
                    h('div', null,
                        h('div', { className: 'tt-section-label' }, 'Ratio'),
                        h(Segmented, {
                            label: 'Scale ratio',
                            options: RATIO_PRESETS.map(function (preset) {
                                return {
                                    id: String(preset.value),
                                    label: formatNumber(preset.value) + ' ' + preset.name,
                                    hint: preset.name
                                };
                            }),
                            value: activePreset ? String(activePreset.value) : '',
                            onChange: function (id) { setScaleRatio(parseFloat(id)); }
                        }),
                        h(SliderRow, {
                            label: 'Custom', value: scaleRatio, min: 1.05, max: 1.8, step: 0.005,
                            onChange: setScaleRatio, format: function (v) { return formatNumber(v); }
                        })
                    )
                ),
                h('div', null, scale.map(function (entry) {
                    return h('div', { key: entry.name, className: 'tt-scale-row' },
                        h('div', { className: 'tt-scale-meta' },
                            h('span', { className: 'tt-scale-name' }, entry.name),
                            h('code', { className: 'tt-scale-nums' },
                                formatNumber(entry.sizePx) + 'px · ' + formatNumber(entry.sizeRem) +
                                'rem · lh ' + entry.lineHeight)
                        ),
                        h('span', {
                            className: 'tt-scale-sample',
                            style: {
                                fontSize: Math.min(entry.sizePx, 64),
                                lineHeight: entry.lineHeight
                            }
                        }, 'Ag'),
                        h('button', {
                            type: 'button', className: 'ibtn', title: 'Copy .text-' + entry.name + ' CSS',
                            'aria-label': 'Copy CSS for ' + entry.name + ' size',
                            onClick: function () { copyText(cssRuleForScaleEntry(entry), '.text-' + entry.name); }
                        }, h(Icon, { name: 'Copy', size: 14 }))
                    );
                })),
                h('div', { className: 'tt-row' },
                    h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { copyText(cssForScale(scale), 'Type scale CSS'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy full scale CSS'),
                    h('span', { className: 'tt-hint' },
                        'Line-height guide: body copy ≈ 1.5–1.6, subheadings ≈ 1.3, large display ≈ 1.05–1.15. The scale recommends per size above.')
                )
            );
        }

        /* ── Fluid type tab ── */
        function renderFluidTab() {
            var currentRem = roundTo(fluidCurrentPx / rootSize, 4);
            return h('div', { className: 'tt-pad' },
                h('div', { className: 'tt-title' }, 'Fluid type calculator'),
                h('p', { className: 'tt-hint' },
                    'Generates a CSS clamp() so text grows smoothly between your smallest and largest sizes as the viewport widens.'),
                h('div', { className: 'tt-row' },
                    h('span', { className: 'tt-label-inline' }, 'Presets:'),
                    FLUID_PRESETS.map(function (preset) {
                        return h('button', {
                            key: preset.name, type: 'button', className: 'btn',
                            onClick: function () {
                                setFluidMinSize(preset.minSizePx);
                                setFluidMaxSize(preset.maxSizePx);
                            }
                        }, preset.name + ' ' + preset.minSizePx + '→' + preset.maxSizePx);
                    })
                ),
                h('div', { className: 'tt-controls-grid' },
                    h('div', null,
                        h('div', { className: 'tt-section-label' }, 'Sizes (px)'),
                        h(SliderRow, {
                            label: 'Min size', value: fluidMinSize, min: 10, max: 48,
                            onChange: setFluidMinSize, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Max size', value: fluidMaxSize, min: 12, max: 120,
                            onChange: setFluidMaxSize, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Root', value: rootSize, min: 12, max: 20,
                            onChange: setRootSize, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    ),
                    h('div', null,
                        h('div', { className: 'tt-section-label' }, 'Viewports (px)'),
                        h(SliderRow, {
                            label: 'Min viewport', value: fluidMinVp, min: 240, max: 900, step: 10,
                            onChange: setFluidMinVp, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Max viewport', value: fluidMaxVp, min: 700, max: 1920, step: 10,
                            onChange: setFluidMaxVp, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    )
                ),
                !fluid.valid
                    ? h('p', { className: 'tt-hint', role: 'alert' },
                        'The max viewport must be wider than the min viewport.')
                    : h('div', null,
                        h('pre', { className: 'tt-code' }, fluidCssText(fluid)),
                        h('div', { className: 'tt-row' },
                            h('button', {
                                type: 'button', className: 'btn primary',
                                onClick: function () { copyText(fluidCssText(fluid), 'Fluid CSS'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS'),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { copyText(fluid.clamp, 'clamp() value'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy clamp() only'),
                            h('span', { className: 'tt-hint' },
                                'Slope ' + formatNumber(fluid.slopeVw) + 'vw + ' +
                                formatNumber(fluid.interceptRem) + 'rem between ' +
                                Math.round(fluid.minViewportPx) + 'px and ' + Math.round(fluid.maxViewportPx) + 'px.')
                        )
                    ),
                h('div', null,
                    h('div', { className: 'tt-section-label' }, 'Viewport simulator'),
                    h(SliderRow, {
                        label: 'Viewport', value: fluidVp, min: 320, max: 1600, step: 10,
                        onChange: setFluidVp, format: function (v) { return Math.round(v) + 'px'; }
                    }),
                    h('div', { className: 'tt-fluid-preview-wrap' },
                        h('div', {
                            className: 'tt-fluid-preview',
                            style: { fontSize: Math.min(fluidCurrentPx, 96) }
                        }, 'Fluid typography scales smoothly'))
                    ,
                    h('p', { className: 'tt-hint' },
                        'At ' + Math.round(fluidVp) + 'px wide the text is ' + formatNumber(fluidCurrentPx) +
                        'px (' + formatNumber(currentRem) + 'rem).')
                )
            );
        }

        /* ── Font tester tab ── */
        function toggleTesterFont(family) {
            if (testerFonts.indexOf(family) >= 0) {
                setTesterFonts(testerFonts.filter(function (f) { return f !== family; }));
            } else if (testerFonts.length >= 6) {
                notify('Compare up to 6 fonts at a time');
            } else {
                setTesterFonts(testerFonts.concat([family]));
            }
        }

        function renderTesterTab() {
            var query = testerSearch.trim().toLowerCase();
            var catalogForPicker = FONT_CATALOG.filter(function (font) {
                if (!query) return true;
                return (font.family + ' ' + font.category).toLowerCase().indexOf(query) >= 0;
            });
            var sample = testerText.trim() || 'The quick brown fox jumps over the lazy dog';
            return h('div', { className: 'tt-pad' },
                h('div', { className: 'tt-title' }, 'Font tester'),
                h('p', { className: 'tt-hint' },
                    'Type anything, pick up to six Google Fonts, and compare them side by side across weights and sizes.'),
                h(LabeledInput, {
                    id: 'tt-tester-text', label: 'Preview text',
                    value: testerText, onChange: setTesterText,
                    placeholder: 'Type to compare fonts…'
                }),
                h(SliderRow, {
                    label: 'Size', value: testerSize, min: 14, max: 72,
                    onChange: setTesterSize, format: function (v) { return Math.round(v) + 'px'; }
                }),
                h('div', null,
                    h('div', { className: 'tt-section-label' },
                        'Fonts — ' + testerFonts.length + ' selected (max 6)'),
                    h('input', {
                        className: 'finput tt-search-input', value: testerSearch,
                        onChange: function (e) { setTesterSearch(e.target.value); },
                        placeholder: 'Search fonts…', spellCheck: false,
                        'aria-label': 'Search fonts to compare'
                    }),
                    h('div', { className: 'tt-chips-wrap' }, catalogForPicker.map(function (font) {
                        var selected = testerFonts.indexOf(font.family) >= 0;
                        return h('button', {
                            key: font.family, type: 'button',
                            className: 'tt-chip' + (selected ? ' active' : ''),
                            'aria-pressed': selected,
                            style: { fontFamily: fontStack(font.family) },
                            title: font.family + ' · ' + CATEGORY_LABELS[font.category],
                            onClick: function () { toggleTesterFont(font.family); }
                        }, font.family);
                    }))
                ),
                testerFonts.length
                    ? h('div', null, testerFonts.map(function (family) {
                        var font = getFont(family);
                        var weights = font ? font.weights : [400];
                        return h('div', { key: family, className: 'tt-card' },
                            h('div', { className: 'tt-card-head' },
                                h('span', {
                                    className: 'tt-card-name',
                                    style: { fontFamily: fontStack(family), fontSize: 19 }
                                }, family),
                                h('span', { className: 'tt-hint' },
                                    font ? CATEGORY_LABELS[font.category] : ''),
                                h('button', {
                                    type: 'button', className: 'ibtn',
                                    title: 'Copy font-family CSS',
                                    'aria-label': 'Copy font-family CSS for ' + family,
                                    onClick: function () {
                                        copyText('font-family: ' + fontStack(family) + ';', family);
                                    }
                                }, h(Icon, { name: 'Copy', size: 13 })),
                                h('button', {
                                    type: 'button', className: 'ibtn',
                                    title: 'Remove ' + family,
                                    'aria-label': 'Remove ' + family + ' from comparison',
                                    onClick: function () { toggleTesterFont(family); }
                                }, h(Icon, { name: 'X', size: 13 }))
                            ),
                            weights.map(function (weight) {
                                return h('div', { key: weight, className: 'tt-test-row' },
                                    h('span', { className: 'tt-weight-label' }, String(weight)),
                                    h('span', {
                                        className: 'tt-test-line',
                                        style: {
                                            fontFamily: fontStack(family),
                                            fontWeight: weight,
                                            fontSize: testerSize
                                        }
                                    }, sample)
                                );
                            }),
                            h('div', { className: 'tt-size-strip' },
                                h('span', { className: 'tt-hint' }, 'Sizes:'),
                                [16, 24, 40, 64].map(function (size) {
                                    return h('span', { key: size, className: 'tt-size-item' },
                                        h('span', {
                                            style: { fontFamily: fontStack(family), fontSize: size, lineHeight: 1 }
                                        }, 'Ag'),
                                        h('span', { className: 'tt-hint' }, size + 'px')
                                    );
                                })
                            )
                        );
                    }))
                    : h('div', null,
                        h('p', { className: 'tt-hint' }, 'No fonts selected yet — pick up to six above.'),
                        h('button', {
                            type: 'button', className: 'btn',
                            onClick: function () { setTesterFonts(['Inter', 'Playfair Display', 'Space Grotesk']); }
                        }, 'Reset to Inter, Playfair Display & Space Grotesk')
                    )
            );
        }

        function renderActiveTab() {
            if (tab === 'scale') return renderScaleTab();
            if (tab === 'fluid') return renderFluidTab();
            if (tab === 'tester') return renderTesterTab();
            return renderPairingsTab();
        }

        return h(Panel, {
            title: 'Typography Tools', icon: 'Type', onClose: onClose,
            initW: 1060, initH: 720, storageKey: 'typographytools', className: 'typography-tools-window'
        },
            h('div', { className: 'tt-root' },
                h('div', { role: 'tablist', 'aria-label': 'Typography tool', className: 'tt-tabs' },
                    TABS.map(function (item) {
                        var active = item.id === tab;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab', id: 'typography-tab-' + item.id,
                            'aria-selected': active, className: 'tt-tab' + (active ? ' active' : ''),
                            onClick: function () { setTab(item.id); }
                        }, item.label);
                    })),
                h('div', {
                    role: 'tabpanel', id: 'typography-content',
                    'aria-labelledby': 'typography-tab-' + tab, className: 'tt-scroll'
                }, renderActiveTab()),
                toast && h('div', { role: 'status', className: 'tt-toast' }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyTypographyTools = {
        TypographyTools: TypographyTools,
        helpers: {
            clamp: clamp,
            roundTo: roundTo,
            formatNumber: formatNumber,
            getFont: getFont,
            fontStack: fontStack,
            bestWeight: bestWeight,
            googleFontsUrl: googleFontsUrl,
            googleFontsImportCss: googleFontsImportCss,
            FONT_CATALOG: FONT_CATALOG,
            FONT_PAIRINGS: FONT_PAIRINGS,
            PAIRING_MOODS: PAIRING_MOODS,
            filterPairings: filterPairings,
            generatePairing: generatePairing,
            pairingCss: pairingCss,
            RATIO_PRESETS: RATIO_PRESETS,
            TYPE_STEP_DEFS: TYPE_STEP_DEFS,
            lineHeightRecommendation: lineHeightRecommendation,
            generateTypeScale: generateTypeScale,
            cssForScale: cssForScale,
            cssRuleForScaleEntry: cssRuleForScaleEntry,
            FLUID_PRESETS: FLUID_PRESETS,
            fluidType: fluidType,
            fluidSizeAtViewport: fluidSizeAtViewport,
            fluidCssText: fluidCssText,
            formatFluidPreferred: formatFluidPreferred
        }
    };
})();
