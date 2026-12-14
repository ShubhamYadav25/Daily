/*
 * Daily. — Design System Studio
 * ------------------------------------------------------------------
 * One place to decide a whole look-and-feel: pick a base colour and
 * harmony, a heading/body font pairing, a spacing base, a radius
 * style and a shadow depth — then preview landing page, dashboard
 * and mobile screens (light + dark) built from those tokens, check
 * WCAG contrast, and export production tokens (CSS variables,
 * Tailwind, SCSS, W3C design-tokens JSON). Brand kits are saved on
 * this device only.
 *
 * The module is a plain script loaded before React boots and exposes
 * `window.DailyDesignSystem`. All token maths lives in `helpers` as
 * small pure functions so it can be unit tested in Node (see
 * design-system.test.js). The React panel at the bottom is the only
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
       PURE HELPERS
       ══════════════════════════════════════════════════════════ */

    function clamp(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }

    function parseHex(input) {
        if (typeof input !== 'string') return null;
        var t = input.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{3}$/.test(t)) t = t.split('').map(function (c) { return c + c; }).join('');
        if (!/^[0-9a-fA-F]{6}$/.test(t)) return null;
        return {
            r: parseInt(t.slice(0, 2), 16),
            g: parseInt(t.slice(2, 4), 16),
            b: parseInt(t.slice(4, 6), 16)
        };
    }

    function toHex(color) {
        var rgb = typeof color === 'string' ? parseHex(color) : color;
        if (!rgb) return '#000000';
        function part(v) {
            var text = clamp(Math.round(Number(v) || 0), 0, 255).toString(16);
            return text.length < 2 ? '0' + text : text;
        }
        return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b);
    }

    function rgbToHsl(color) {
        var rgb = typeof color === 'string' ? parseHex(color) : color;
        if (!rgb) return { h: 0, s: 0, l: 0 };
        var r = clamp(Number(rgb.r) || 0, 0, 255) / 255;
        var g = clamp(Number(rgb.g) || 0, 0, 255) / 255;
        var b = clamp(Number(rgb.b) || 0, 0, 255) / 255;
        var max = Math.max(r, g, b);
        var min = Math.min(r, g, b);
        var l = (max + min) / 2;
        if (max === min) return { h: 0, s: 0, l: l };
        var d = max - min;
        var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        var hue;
        if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (max === g) hue = ((b - r) / d + 2) * 60;
        else hue = ((r - g) / d + 4) * 60;
        return { h: hue, s: s, l: l };
    }

    function hslToRgb(h, s, l) {
        var hue = ((Number(h) || 0) % 360 + 360) % 360;
        var sat = clamp(Number(s) || 0, 0, 1);
        var lig = clamp(Number(l) || 0, 0, 1);
        var c = (1 - Math.abs(2 * lig - 1)) * sat;
        var x = c * (1 - Math.abs((hue / 60) % 2 - 1));
        var m = lig - c / 2;
        var rp = 0, gp = 0, bp = 0;
        if (hue < 60) { rp = c; gp = x; }
        else if (hue < 120) { rp = x; gp = c; }
        else if (hue < 180) { gp = c; bp = x; }
        else if (hue < 240) { gp = x; bp = c; }
        else if (hue < 300) { rp = x; bp = c; }
        else { rp = c; bp = x; }
        return {
            r: Math.round((rp + m) * 255),
            g: Math.round((gp + m) * 255),
            b: Math.round((bp + m) * 255)
        };
    }

    var HARMONY_OFFSETS = {
        mono: [0],
        complementary: [0, 180],
        analogous: [-30, 0, 30],
        split: [0, 150, 210],
        triadic: [0, 120, 240],
        tetradic: [0, 90, 180, 270]
    };
    var HARMONY_IDS = Object.keys(HARMONY_OFFSETS);

    function harmonyColors(hex, harmonyId) {
        var base = parseHex(hex);
        if (!base) return null;
        var offsets = HARMONY_OFFSETS[harmonyId] || HARMONY_OFFSETS.triadic;
        var hsl = rgbToHsl(base);
        return offsets.map(function (off) {
            return toHex(hslToRgb(hsl.h + off, hsl.s, hsl.l));
        });
    }

    var SCALE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
    var SCALE_LIGHTNESS = { 50: 0.96, 100: 0.90, 200: 0.82, 300: 0.72, 400: 0.60, 500: null, 600: 0.42, 700: 0.34, 800: 0.26, 900: 0.18 };

    function colorScale(hex) {
        var base = parseHex(hex);
        var normalized = base ? toHex(base) : '#4f8ef7';
        var hsl = rgbToHsl(normalized);
        var scale = {};
        SCALE_STEPS.forEach(function (step) {
            if (step === 500) { scale[String(step)] = normalized; return; }
            var satFactor = step < 200 ? 0.55 : step < 400 ? 0.8 : step > 600 ? 0.9 : 1;
            scale[String(step)] = toHex(hslToRgb(hsl.h, hsl.s * satFactor, SCALE_LIGHTNESS[step]));
        });
        return scale;
    }

    function neutralRamp(hex) {
        var base = parseHex(hex);
        var hsl = rgbToHsl(base ? toHex(base) : '#4f8ef7');
        var sat = hsl.s < 0.02 ? 0.03 : Math.min(hsl.s * 0.16, 0.10);
        var ramp = {};
        SCALE_STEPS.forEach(function (step) {
            var l = step === 500 ? 0.52 : SCALE_LIGHTNESS[step];
            if (step === 50) l = 0.97;
            if (step === 100) l = 0.94;
            ramp[String(step)] = toHex(hslToRgb(hsl.h, sat, l));
        });
        return ramp;
    }

    function relativeLuminance(color) {
        var rgb = typeof color === 'string' ? parseHex(color) : color;
        if (!rgb) return 0;
        function lin(v) {
            var c = clamp(Number(v) || 0, 0, 255) / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
    }

    function contrastRatio(a, b) {
        var l1 = relativeLuminance(a);
        var l2 = relativeLuminance(b);
        var hi = Math.max(l1, l2);
        var lo = Math.min(l1, l2);
        return (hi + 0.05) / (lo + 0.05);
    }

    function readableTextOn(hex) {
        return contrastRatio(hex, '#ffffff') >= contrastRatio(hex, '#111827') ? '#ffffff' : '#111827';
    }

    function radiusFor(style) {
        var table = {
            sharp: { sm: '2px', md: '4px', lg: '8px', xl: '12px', full: '9999px' },
            soft: { sm: '6px', md: '12px', lg: '20px', xl: '28px', full: '9999px' },
            round: { sm: '12px', md: '20px', lg: '32px', xl: '44px', full: '9999px' },
            pill: { sm: '9999px', md: '9999px', lg: '9999px', xl: '9999px', full: '9999px' }
        };
        return table[style] || table.soft;
    }

    function shadowFor(depth) {
        var table = {
            flat: { card: 'none', raised: 'none' },
            soft: {
                card: '0 1px 2px rgba(16,24,40,0.06), 0 8px 24px rgba(16,24,40,0.08)',
                raised: '0 2px 4px rgba(16,24,40,0.08), 0 16px 40px rgba(16,24,40,0.14)'
            },
            elevation: {
                card: '0 1px 3px rgba(16,24,40,0.10), 0 4px 8px rgba(16,24,40,0.08), 0 16px 32px rgba(16,24,40,0.12)',
                raised: '0 2px 6px rgba(16,24,40,0.12), 0 10px 20px rgba(16,24,40,0.12), 0 28px 56px rgba(16,24,40,0.20)'
            }
        };
        return table[depth] || table.soft;
    }

    function spacingFor(base) {
        var b = clamp(Math.round(Number(base) || 8), 2, 16);
        function px(mult) { return String(Math.round(b * mult)) + 'px'; }
        return {
            none: '0px', xs: px(1), sm: px(2), md: px(3), lg: px(4),
            xl: px(6), '2xl': px(8), '3xl': px(12)
        };
    }

    var FONT_OPTIONS = [
        { family: 'Inter', stack: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'DM Sans', stack: "'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'Manrope', stack: "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'Outfit', stack: "'Outfit', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'Work Sans', stack: "'Work Sans', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'Space Grotesk', stack: "'Space Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif", category: 'sans-serif' },
        { family: 'Playfair Display', stack: "'Playfair Display', Georgia, 'Times New Roman', serif", category: 'serif' },
        { family: 'Fraunces', stack: "'Fraunces', Georgia, 'Times New Roman', serif", category: 'serif' },
        { family: 'DM Serif Display', stack: "'DM Serif Display', Georgia, 'Times New Roman', serif", category: 'serif' },
        { family: 'Lora', stack: "'Lora', Georgia, 'Times New Roman', serif", category: 'serif' }
    ];

    var PAIRING_PRESETS = [
        { name: 'Modern SaaS', heading: 'Space Grotesk', body: 'Inter' },
        { name: 'Clean Product', heading: 'Inter', body: 'Inter' },
        { name: 'Editorial', heading: 'Fraunces', body: 'DM Sans' },
        { name: 'Classic Serif', heading: 'Playfair Display', body: 'Work Sans' },
        { name: 'Friendly', heading: 'Outfit', body: 'DM Sans' }
    ];

    var DEFAULT_FOUNDATIONS = {
        baseColor: '#4f8ef7',
        harmony: 'triadic',
        fontHeading: 'Space Grotesk',
        fontBody: 'Inter',
        spacingBase: 8,
        radiusStyle: 'soft',
        shadowDepth: 'soft'
    };

    function fontByFamily(family) {
        for (var i = 0; i < FONT_OPTIONS.length; i++) {
            if (FONT_OPTIONS[i].family === family) return FONT_OPTIONS[i];
        }
        return null;
    }

    function sanitizeFoundations(input) {
        var f = input && typeof input === 'object' ? input : {};
        var base = parseHex(f.baseColor) ? toHex(parseHex(f.baseColor)) : DEFAULT_FOUNDATIONS.baseColor;
        var heading = fontByFamily(f.fontHeading) ? f.fontHeading : DEFAULT_FOUNDATIONS.fontHeading;
        var body = fontByFamily(f.fontBody) ? f.fontBody : DEFAULT_FOUNDATIONS.fontBody;
        return {
            baseColor: base,
            harmony: HARMONY_IDS.indexOf(f.harmony) !== -1 ? f.harmony : DEFAULT_FOUNDATIONS.harmony,
            fontHeading: heading,
            fontBody: body,
            spacingBase: clamp(Math.round(Number(f.spacingBase) || DEFAULT_FOUNDATIONS.spacingBase), 2, 16),
            radiusStyle: radiusFor(f.radiusStyle) && ['sharp', 'soft', 'round', 'pill'].indexOf(f.radiusStyle) !== -1 ? f.radiusStyle : DEFAULT_FOUNDATIONS.radiusStyle,
            shadowDepth: ['flat', 'soft', 'elevation'].indexOf(f.shadowDepth) !== -1 ? f.shadowDepth : DEFAULT_FOUNDATIONS.shadowDepth
        };
    }

    function buildTokens(foundationsInput) {
        var f = sanitizeFoundations(foundationsInput);
        var harm = harmonyColors(f.baseColor, f.harmony) || [f.baseColor];
        var neutral = neutralRamp(f.baseColor);
        var primaryScale = colorScale(f.baseColor);
        var headingFont = fontByFamily(f.fontHeading);
        var bodyFont = fontByFamily(f.fontBody);
        return {
            foundations: f,
            color: {
                primary: f.baseColor,
                secondary: harm[1] || f.baseColor,
                accent: harm[2] || harm[1] || f.baseColor,
                success: '#178a50',
                warning: '#b7791f',
                danger: '#d92d20',
                info: '#2563eb',
                neutral: neutral,
                primaryScale: primaryScale,
                surface: '#ffffff',
                surfaceAlt: neutral['100'],
                text: neutral['900'],
                textMuted: neutral['600'],
                surfaceDark: neutral['900'],
                surfaceAltDark: neutral['800'],
                textDark: neutral['50'],
                textMutedDark: neutral['300']
            },
            font: {
                heading: headingFont.family,
                body: bodyFont.family,
                headingStack: headingFont.stack,
                bodyStack: bodyFont.stack
            },
            radius: radiusFor(f.radiusStyle),
            shadow: shadowFor(f.shadowDepth),
            space: spacingFor(f.spacingBase)
        };
    }

    function contrastChecksFor(tokens, dark) {
        var c = tokens.color;
        var surf = dark ? c.surfaceDark : c.surface;
        var alt = dark ? c.surfaceAltDark : c.surfaceAlt;
        var text = dark ? c.textDark : c.text;
        var muted = dark ? c.textMutedDark : c.textMuted;
        var pairs = [
            ['Text on surface', text, surf],
            ['Muted text on surface', muted, surf],
            ['Text on alt surface', text, alt],
            ['White on primary', '#ffffff', c.primary],
            ['Primary on surface', c.primary, surf],
            ['Success on surface', c.success, surf]
        ];
        return pairs.map(function (pair) {
            var ratio = contrastRatio(pair[1], pair[2]);
            return {
                name: pair[0], fg: pair[1], bg: pair[2],
                ratio: ratio, passAA: ratio >= 4.5, passLarge: ratio >= 3
            };
        });
    }

    function flatColorEntries(tokens) {
        var c = tokens.color;
        var entries = [
            ['primary', c.primary], ['secondary', c.secondary], ['accent', c.accent],
            ['success', c.success], ['warning', c.warning], ['danger', c.danger], ['info', c.info],
            ['surface', c.surface], ['surface-alt', c.surfaceAlt], ['text', c.text], ['text-muted', c.textMuted],
            ['surface-dark', c.surfaceDark], ['surface-alt-dark', c.surfaceAltDark], ['text-dark', c.textDark], ['text-muted-dark', c.textMutedDark]
        ];
        SCALE_STEPS.forEach(function (step) { entries.push(['primary-' + step, c.primaryScale[String(step)]]); });
        SCALE_STEPS.forEach(function (step) { entries.push(['neutral-' + step, c.neutral[String(step)]]); });
        return entries;
    }

    function tokensToCssVariables(tokens) {
        var lines = [':root {'];
        flatColorEntries(tokens).forEach(function (e) { lines.push('  --color-' + e[0] + ': ' + e[1] + ';'); });
        lines.push('  --font-heading: ' + tokens.font.headingStack + ';');
        lines.push('  --font-body: ' + tokens.font.bodyStack + ';');
        Object.keys(tokens.radius).forEach(function (k) { lines.push('  --radius-' + k + ': ' + tokens.radius[k] + ';'); });
        Object.keys(tokens.space).forEach(function (k) { lines.push('  --space-' + k + ': ' + tokens.space[k] + ';'); });
        Object.keys(tokens.shadow).forEach(function (k) { lines.push('  --shadow-' + k + ': ' + tokens.shadow[k] + ';'); });
        lines.push('}');
        return lines.join('\n');
    }

    function tokensToScss(tokens) {
        var lines = [];
        flatColorEntries(tokens).forEach(function (e) { lines.push('$color-' + e[0].replace(/-/g, '_') + ': ' + e[1] + ';'); });
        lines.push('$font-heading: ' + tokens.font.headingStack + ';');
        lines.push('$font-body: ' + tokens.font.bodyStack + ';');
        Object.keys(tokens.radius).forEach(function (k) { lines.push('$radius-' + k + ': ' + tokens.radius[k] + ';'); });
        Object.keys(tokens.space).forEach(function (k) { lines.push('$space-' + k + ': ' + tokens.space[k] + ';'); });
        Object.keys(tokens.shadow).forEach(function (k) { lines.push('$shadow-' + k + ': ' + tokens.shadow[k] + ';'); });
        return lines.join('\n');
    }

    function tokensToTailwind(tokens) {
        var c = tokens.color;
        function scaleLines(scale) {
            return SCALE_STEPS.map(function (step) { return '          ' + step + ": '" + scale[String(step)] + "'"; }).join(',\n');
        }
        return [
            '/** Generated by Daily. Design System Studio */',
            'module.exports = {',
            '  theme: {',
            '    extend: {',
            '      colors: {',
            "        primary: {",
            "          DEFAULT: '" + c.primary + "',",
            scaleLines(c.primaryScale),
            '        },',
            "        secondary: '" + c.secondary + "',",
            "        accent: '" + c.accent + "',",
            "        success: '" + c.success + "',",
            "        warning: '" + c.warning + "',",
            "        danger: '" + c.danger + "',",
            "        info: '" + c.info + "',",
            '        neutral: {',
            scaleLines(c.neutral),
            '        }',
            '      },',
            '      fontFamily: {',
            '        heading: ' + JSON.stringify(tokens.font.headingStack) + ',',
            '        body: ' + JSON.stringify(tokens.font.bodyStack),
            '      },',
            '      borderRadius: {',
            Object.keys(tokens.radius).map(function (k) { return '        ' + k + ": '" + tokens.radius[k] + "'"; }).join(',\n'),
            '      },',
            '      boxShadow: {',
            Object.keys(tokens.shadow).map(function (k) { return '        ' + k + ': ' + JSON.stringify(tokens.shadow[k]) }).join(',\n'),
            '      },',
            '      spacing: {',
            Object.keys(tokens.space).map(function (k) { return '        ' + k + ": '" + tokens.space[k] + "'"; }).join(',\n'),
            '      }',
            '    }',
            '  }',
            '};'
        ].join('\n');
    }

    function tokensToDesignTokensJson(tokens) {
        function colorEntry(value) { return { $value: value, $type: 'color' }; }
        function dimEntry(value) { return { $value: value, $type: 'dimension' }; }
        var color = {};
        flatColorEntries(tokens).forEach(function (e) {
            var parts = e[0].split('-');
            var group = color;
            for (var i = 0; i < parts.length - 1; i++) {
                if (!group[parts[i]]) group[parts[i]] = {};
                group = group[parts[i]];
            }
            group[parts[parts.length - 1]] = colorEntry(e[1]);
        });
        var radius = {};
        Object.keys(tokens.radius).forEach(function (k) { radius[k] = dimEntry(tokens.radius[k]); });
        var space = {};
        Object.keys(tokens.space).forEach(function (k) { space[k] = dimEntry(tokens.space[k]); });
        var shadow = {};
        Object.keys(tokens.shadow).forEach(function (k) { shadow[k] = { $value: tokens.shadow[k], $type: 'shadow' }; });
        var out = {
            color: color,
            fontFamily: {
                heading: { $value: tokens.font.headingStack.split(',').map(function (s) { return s.trim().replace(/^'|'$/g, ''); }), $type: 'fontFamily' },
                body: { $value: tokens.font.bodyStack.split(',').map(function (s) { return s.trim().replace(/^'|'$/g, ''); }), $type: 'fontFamily' }
            },
            borderRadius: radius,
            spacing: space,
            boxShadow: shadow
        };
        return JSON.stringify(out, null, 2);
    }

    function sanitizeKit(kit) {
        if (!kit || typeof kit !== 'object') return null;
        var name = typeof kit.name === 'string' ? kit.name.trim() : '';
        if (!name) return null;
        return {
            id: typeof kit.id === 'string' && kit.id ? kit.id : 'kit-' + Math.round(Date.now()) + '-' + Math.round(Math.random() * 1e9),
            name: name.slice(0, 60),
            foundations: sanitizeFoundations(kit.foundations),
            createdAt: typeof kit.createdAt === 'number' ? kit.createdAt : Date.now()
        };
    }

    /* ══════════════════════════════════════════════════════════
       PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'studio', label: 'Studio' },
        { id: 'preview', label: 'Live Preview' },
        { id: 'export', label: 'Tokens Export' },
        { id: 'kits', label: 'Brand Kits' }
    ];

    function DesignSystemStudio(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useRef = React.useRef;

        function loadCurrent() {
            try {
                var raw = localStorage.getItem('daily_design_current_v1');
                if (raw) return sanitizeFoundations(JSON.parse(raw));
            } catch (e) { }
            return sanitizeFoundations(DEFAULT_FOUNDATIONS);
        }
        function loadKits() {
            try {
                var arr = JSON.parse(localStorage.getItem('daily_design_kits_v1') || '[]');
                if (!Array.isArray(arr)) return [];
                return arr.map(sanitizeKit).filter(Boolean);
            } catch (e) { return []; }
        }

        var tabPair = useState('studio'); var tab = tabPair[0], setTab = tabPair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'designsystem') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);

        var fPair = useState(loadCurrent); var foundations = fPair[0], setFoundations = fPair[1];
        var modePair = useState('light'); var previewMode = modePair[0], setPreviewMode = modePair[1];
        var fmtPair = useState('css'); var exportFormat = fmtPair[0], setExportFormat = fmtPair[1];
        var kitsPair = useState(loadKits); var kits = kitsPair[0], setKits = kitsPair[1];
        var kitNamePair = useState('My brand kit'); var kitName = kitNamePair[0], setKitName = kitNamePair[1];
        var toastPair = useState(''); var toast = toastPair[0], setToast = toastPair[1];
        var toastTimer = useRef(null);

        var clean = sanitizeFoundations(foundations);
        var tokens = useMemo(function () { return buildTokens(clean); }, [clean.baseColor, clean.harmony, clean.fontHeading, clean.fontBody, clean.spacingBase, clean.radiusStyle, clean.shadowDepth]);
        var checks = useMemo(function () { return contrastChecksFor(tokens, previewMode === 'dark'); }, [tokens, previewMode]);
        var dark = previewMode === 'dark';
        var pv = {
            surf: dark ? tokens.color.surfaceDark : tokens.color.surface,
            alt: dark ? tokens.color.surfaceAltDark : tokens.color.surfaceAlt,
            text: dark ? tokens.color.textDark : tokens.color.text,
            muted: dark ? tokens.color.textMutedDark : tokens.color.textMuted,
            border: tokens.color.neutral[dark ? '700' : '200']
        };

        useEffect(function () {
            try { localStorage.setItem('daily_design_current_v1', JSON.stringify(clean)); } catch (e) { }
        }, [clean.baseColor, clean.harmony, clean.fontHeading, clean.fontBody, clean.spacingBase, clean.radiusStyle, clean.shadowDepth]);

        useEffect(function () {
            try { localStorage.setItem('daily_design_kits_v1', JSON.stringify(kits)); } catch (e) { }
        }, [kits]);

        useEffect(function () {
            try {
                var families = [clean.fontHeading, clean.fontBody].filter(function (v, i, a) { return a.indexOf(v) === i; });
                var href = 'https://fonts.googleapis.com/css2?family=' + families.map(function (fam) {
                    return fam.replace(/\s+/g, '+') + ':wght@400;500;600;700;800';
                }).join('&') + '&display=swap';
                var link = document.getElementById('ds-google-fonts');
                if (!link) {
                    link = document.createElement('link');
                    link.id = 'ds-google-fonts';
                    link.rel = 'stylesheet';
                    document.head.appendChild(link);
                }
                if (link.getAttribute('href') !== href) link.setAttribute('href', href);
            } catch (e) { }
        }, [clean.fontHeading, clean.fontBody]);

        function notify(msg) {
            if (props.addToast) { props.addToast(msg, 'success'); return; }
            setToast(msg);
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(function () { setToast(''); }, 2200);
        }
        function fallbackCopy(text) {
            try {
                var ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                var ok = document.execCommand('copy');
                ta.remove();
                return ok;
            } catch (e) { return false; }
        }
        function copyText(text, label) {
            var done = function () { notify(label + ' copied'); };
            if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done, function () { if (fallbackCopy(text)) done(); else notify(label + ' copy failed'); });
            } else if (fallbackCopy(text)) done();
            else notify(label + ' copy failed');
        }
        function downloadText(text, filename) {
            try {
                var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                var url = URL.createObjectURL(blob);
                var a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(function () { URL.revokeObjectURL(url); }, 500);
                notify('Downloaded ' + filename);
            } catch (e) { notify('Download failed'); }
        }
        function updateFoundations(patch) {
            setFoundations(function (prev) {
                var next = {};
                Object.keys(prev).forEach(function (k) { next[k] = prev[k]; });
                Object.keys(patch).forEach(function (k) { next[k] = patch[k]; });
                return next;
            });
        }

        function field(label, control) {
            return h('div', { className: 'ds-field' },
                h('span', { className: 'ds-label' }, label),
                control
            );
        }
        function seg(label, options, value, onPick) {
            return field(label, h('div', { className: 'ds-seg', role: 'group', 'aria-label': label },
                options.map(function (opt) {
                    var active = String(value) === String(opt.id);
                    return h('button', {
                        key: String(opt.id), type: 'button',
                        className: 'ds-seg-btn' + (active ? ' active' : ''),
                        'aria-pressed': active,
                        onClick: function () { onPick(opt.id); }
                    }, opt.label);
                })
            ));
        }
        function swatch(hex, label, wide) {
            return h('button', {
                type: 'button', key: label + hex,
                className: 'ds-swatch' + (wide ? ' wide' : ''),
                style: { background: hex, color: readableTextOn(hex) },
                title: label + ' ' + hex + ' — click to copy',
                'aria-label': 'Copy ' + label + ' ' + hex,
                onClick: function () { copyText(hex, label); }
            }, h('span', { className: 'ds-swatch-hex' }, hex.toUpperCase()));
        }
        function scaleStrip(title, scale) {
            return h('div', { className: 'ds-card' },
                h('div', { className: 'ds-card-title' }, title),
                h('div', { className: 'ds-scale' },
                    SCALE_STEPS.map(function (step) {
                        var hex = scale[String(step)];
                        return h('button', {
                            type: 'button', key: title + step,
                            className: 'ds-scale-cell',
                            style: { background: hex, color: readableTextOn(hex) },
                            title: step + ' · ' + hex.toUpperCase() + ' — click to copy',
                            'aria-label': 'Copy ' + title + ' ' + step + ' ' + hex,
                            onClick: function () { copyText(hex, title + ' ' + step); }
                        }, String(step));
                    })
                )
            );
        }

        function renderStudio() {
            var c = tokens.color;
            var pairingValue = '';
            PAIRING_PRESETS.forEach(function (p) {
                if (p.heading === clean.fontHeading && p.body === clean.fontBody) pairingValue = p.name;
            });
            return h('div', { className: 'ds-pad' },
                h('div', { className: 'ds-intro' },
                    'Decide the whole look once — colour, type, spacing, radius and shadow — then preview it everywhere and export tokens for code.'
                ),
                h('div', { className: 'ds-grid2' },
                    h('div', { className: 'ds-card' },
                        h('div', { className: 'ds-card-title' }, 'Colour'),
                        field('Base colour', h('div', { className: 'ds-color-row' },
                            h('input', {
                                type: 'color', value: clean.baseColor, className: 'ds-color-input',
                                'aria-label': 'Base colour picker',
                                onChange: function (e) { updateFoundations({ baseColor: e.target.value }); }
                            }),
                            h('input', {
                                type: 'text', value: foundations.baseColor, className: 'ds-input ds-hex-input',
                                'aria-label': 'Base colour hex',
                                placeholder: '#4f8ef7', spellCheck: false,
                                onChange: function (e) { updateFoundations({ baseColor: e.target.value }); }
                            })
                        )),
                        seg('Harmony', HARMONY_IDS.map(function (id) {
                            return { id: id, label: id.charAt(0).toUpperCase() + id.slice(1) };
                        }), clean.harmony, function (id) { updateFoundations({ harmony: id }); }),
                        h('div', { className: 'ds-label', style: { marginTop: 8 } }, 'Palette roles — click to copy'),
                        h('div', { className: 'ds-swatches' },
                            swatch(c.primary, 'Primary', true),
                            swatch(c.secondary, 'Secondary', true),
                            swatch(c.accent, 'Accent', true),
                            swatch(c.success, 'Success'),
                            swatch(c.warning, 'Warning'),
                            swatch(c.danger, 'Danger'),
                            swatch(c.info, 'Info')
                        )
                    ),
                    h('div', { className: 'ds-card' },
                        h('div', { className: 'ds-card-title' }, 'Typography'),
                        field('Pairing preset', h(PillSelect, {
                            value: pairingValue, ariaLabel: 'Font pairing preset',
                            options: [{ value: '', label: 'Custom pairing' },
                                ...PAIRING_PRESETS.map(function (p) { return { value: p.name, label: p.name + ' — ' + p.heading + ' / ' + p.body }; })],
                            onChange: function (value) {
                                var preset = null;
                                PAIRING_PRESETS.forEach(function (p) { if (p.name === value) preset = p; });
                                if (preset) updateFoundations({ fontHeading: preset.heading, fontBody: preset.body });
                            }
                        })),
                        field('Heading font', h(PillSelect, {
                            value: clean.fontHeading, ariaLabel: 'Heading font',
                            options: FONT_OPTIONS.map(function (f) { return { value: f.family, label: f.family + ' (' + f.category + ')' }; }),
                            onChange: function (value) { updateFoundations({ fontHeading: value }); }
                        })),
                        field('Body font', h(PillSelect, {
                            value: clean.fontBody, ariaLabel: 'Body font',
                            options: FONT_OPTIONS.map(function (f) { return { value: f.family, label: f.family + ' (' + f.category + ')' }; }),
                            onChange: function (value) { updateFoundations({ fontBody: value }); }
                        })),
                        h('div', { className: 'ds-type-preview' },
                            h('div', { style: { fontFamily: tokens.font.headingStack, fontSize: 26, fontWeight: 700, lineHeight: 1.2 } }, 'Aa — Design once'),
                            h('p', { style: { fontFamily: tokens.font.bodyStack, fontSize: 13.5, lineHeight: 1.55, margin: '6px 0 0' } }, 'Body text in ' + tokens.font.body + ' at reading size, so the pairing is judged on real copy, not just glyphs.')
                        )
                    )
                ),
                h('div', { className: 'ds-grid2' },
                    h('div', { className: 'ds-card' },
                        h('div', { className: 'ds-card-title' }, 'Spacing, radius & shadow'),
                        seg('Spacing base', [4, 8, 12, 16].map(function (n) { return { id: n, label: n + 'px' }; }), clean.spacingBase, function (id) { updateFoundations({ spacingBase: id }); }),
                        h('div', { className: 'ds-space-bars' },
                            Object.keys(tokens.space).map(function (k) {
                                return h('div', { key: 'space' + k, className: 'ds-space-row' },
                                    h('span', { className: 'ds-space-name' }, k),
                                    h('span', { className: 'ds-space-bar', style: { width: tokens.space[k], background: tokens.color.primary } }),
                                    h('span', { className: 'ds-space-val' }, tokens.space[k])
                                );
                            })
                        ),
                        seg('Radius style', ['sharp', 'soft', 'round', 'pill'].map(function (id) {
                            return { id: id, label: id.charAt(0).toUpperCase() + id.slice(1) };
                        }), clean.radiusStyle, function (id) { updateFoundations({ radiusStyle: id }); }),
                        seg('Shadow depth', ['flat', 'soft', 'elevation'].map(function (id) {
                            return { id: id, label: id.charAt(0).toUpperCase() + id.slice(1) };
                        }), clean.shadowDepth, function (id) { updateFoundations({ shadowDepth: id }); })
                    ),
                    h('div', { className: 'ds-card' },
                        h('div', { className: 'ds-card-title' }, 'Surfaces'),
                        h('div', { className: 'ds-swatches' },
                            swatch(tokens.color.surface, 'Surface'),
                            swatch(tokens.color.surfaceAlt, 'Surface alt'),
                            swatch(tokens.color.text, 'Text'),
                            swatch(tokens.color.textMuted, 'Text muted'),
                            swatch(tokens.color.surfaceDark, 'Surface dark'),
                            swatch(tokens.color.surfaceAltDark, 'Surface alt dark'),
                            swatch(tokens.color.textDark, 'Text dark'),
                            swatch(tokens.color.textMutedDark, 'Muted dark')
                        ),
                        h('div', {
                            className: 'ds-mini-card',
                            style: { background: pv.surf, color: pv.text, borderColor: pv.border, borderRadius: tokens.radius.md, boxShadow: tokens.shadow.card, fontFamily: tokens.font.bodyStack, marginTop: 12 }
                        },
                            h('div', { style: { fontFamily: tokens.font.headingStack, fontWeight: 700, fontSize: 15 } }, 'Mini preview card'),
                            h('p', { style: { color: pv.muted, fontSize: 12.5, lineHeight: 1.5, margin: '4px 0 10px' } }, 'Radius, shadow and type working together at small size.'),
                            h('button', {
                                type: 'button',
                                style: { background: tokens.color.primary, color: '#fff', border: 'none', borderRadius: tokens.radius.full, padding: tokens.space.xs + ' ' + tokens.space.md, font: 'inherit', fontWeight: 600, cursor: 'pointer' }
                            }, 'Primary action')
                        )
                    )
                ),
                scaleStrip('Primary scale', tokens.color.primaryScale),
                scaleStrip('Neutral ramp', tokens.color.neutral)
            );
        }

        function renderPreview() {
            var c = tokens.color;
            var btnBase = {
                fontFamily: tokens.font.bodyStack, borderRadius: tokens.radius.full,
                padding: tokens.space.xs + ' ' + tokens.space.lg, fontSize: 13, fontWeight: 600, cursor: 'pointer'
            };
            function pill(text, bg) {
                return h('span', {
                    style: { background: bg, color: readableTextOn(bg), borderRadius: tokens.radius.full, padding: '2px 9px', fontSize: 11, fontWeight: 600, fontFamily: tokens.font.bodyStack }
                }, text);
            }
            var rows = [
                ['Acme Corp', 'Active', c.success],
                ['Globex', 'Pending', c.warning],
                ['Initech', 'Review', c.accent]
            ];
            var phoneItems = [
                ['AR', c.primary, 'Aisha Rahman', 'Commented on a card'],
                ['JM', c.secondary, 'Jonas Meyer', 'Moved “Homepage hero”'],
                ['TP', c.accent, 'Tara Patel', 'Finished the retro']
            ];
            return h('div', { className: 'ds-pad' },
                seg('Preview theme', [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }], previewMode, function (id) { setPreviewMode(id); }),
                h('div', {
                    className: 'ds-preview-stage',
                    style: { background: pv.alt, borderColor: pv.border }
                },
                    h('div', {
                        className: 'ds-hero',
                        style: { background: pv.surf, color: pv.text, borderColor: pv.border, borderRadius: tokens.radius.xl, boxShadow: tokens.shadow.card, fontFamily: tokens.font.bodyStack }
                    },
                        h('div', {}, pill('NEW · ' + tokens.foundations.harmony.toUpperCase(), c.secondary)),
                        h('h3', { style: { fontFamily: tokens.font.headingStack, fontSize: 30, lineHeight: 1.15, margin: '10px 0 8px' } }, 'Design once, ship everywhere'),
                        h('p', { style: { color: pv.muted, fontSize: 14.5, lineHeight: 1.6, margin: '0 0 16px', maxWidth: 520 } }, 'Every screen below is built from the same tokens — change the base colour or fonts in Studio and this whole board re-themes instantly.'),
                        h('div', { style: { display: 'flex', gap: tokens.space.sm, flexWrap: 'wrap' } },
                            h('button', { type: 'button', style: Object.assign({}, btnBase, { background: c.primary, color: '#fff', border: '1px solid transparent' }) }, 'Get started'),
                            h('button', { type: 'button', style: Object.assign({}, btnBase, { background: 'transparent', color: pv.text, border: '1px solid ' + pv.border }) }, 'View docs')
                        ),
                        h('div', { style: { display: 'flex', gap: tokens.space.sm, flexWrap: 'wrap', marginTop: tokens.space.md, alignItems: 'center' } },
                            pill('Success', c.success), pill('Warning', c.warning), pill('Danger', c.danger), pill('Info', c.info)
                        )
                    ),
                    h('div', { className: 'ds-preview-grid' },
                        h('div', {
                            className: 'ds-dash',
                            style: { background: pv.surf, color: pv.text, borderColor: pv.border, borderRadius: tokens.radius.lg, boxShadow: tokens.shadow.card, fontFamily: tokens.font.bodyStack }
                        },
                            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' } },
                                h('span', { style: { fontFamily: tokens.font.headingStack, fontWeight: 700, fontSize: 16 } }, 'Dashboard'),
                                pill('Live', c.success)
                            ),
                            h('div', { style: { display: 'flex', gap: tokens.space.lg, margin: tokens.space.md + ' 0', flexWrap: 'wrap' } },
                                h('div', {}, h('div', { style: { fontFamily: tokens.font.headingStack, fontSize: 24, fontWeight: 700, color: c.primary } }, '128'),
                                    h('div', { style: { color: pv.muted, fontSize: 12 } }, 'ACTIVE USERS')),
                                h('div', {}, h('div', { style: { fontFamily: tokens.font.headingStack, fontSize: 24, fontWeight: 700, color: c.secondary } }, '96%'),
                                    h('div', { style: { color: pv.muted, fontSize: 12 } }, 'UPTIME')),
                                h('div', {}, h('div', { style: { fontFamily: tokens.font.headingStack, fontSize: 24, fontWeight: 700, color: c.accent } }, '42'),
                                    h('div', { style: { color: pv.muted, fontSize: 12 } }, 'OPEN ISSUES'))
                            ),
                            h('div', { style: { height: 8, borderRadius: tokens.radius.full, background: pv.alt, overflow: 'hidden', marginBottom: tokens.space.md } },
                                h('div', { style: { width: '68%', height: '100%', background: c.primary } })
                            ),
                            rows.map(function (r, i) {
                                return h('div', {
                                    key: 'row' + i,
                                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: tokens.space.xs + ' 0', borderTop: '1px solid ' + pv.border }
                                },
                                    h('span', { style: { fontSize: 13.5, fontWeight: 600 } }, r[0]),
                                    pill(r[1], r[2])
                                );
                            })
                        ),
                        h('div', {
                            className: 'ds-phone',
                            style: { background: pv.surf, color: pv.text, borderColor: pv.border, borderRadius: tokens.radius.xl, boxShadow: tokens.shadow.raised, fontFamily: tokens.font.bodyStack }
                        },
                            h('div', { style: { background: c.primary, color: '#fff', borderRadius: tokens.radius.xl + ' ' + tokens.radius.xl + ' 0 0', padding: tokens.space.md, fontFamily: tokens.font.headingStack } },
                                h('div', { style: { fontSize: 11, opacity: 0.85 } }, 'GOOD MORNING'),
                                h('div', { style: { fontSize: 18, fontWeight: 700 } }, 'Team activity')
                            ),
                            h('div', { style: { padding: tokens.space.sm } },
                                phoneItems.map(function (it, i) {
                                    return h('div', { key: 'phone' + i, style: { display: 'flex', gap: 10, padding: tokens.space.xs + ' 0', alignItems: 'center' } },
                                        h('span', { style: { width: 34, height: 34, borderRadius: '50%', background: it[1], color: readableTextOn(it[1]), display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, flexShrink: 0 } }, it[0]),
                                        h('div', { style: { minWidth: 0 } },
                                            h('div', { style: { fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' } }, it[2]),
                                            h('div', { style: { fontSize: 12, color: pv.muted, overflowWrap: 'anywhere' } }, it[3])
                                        )
                                    );
                                })
                            ),
                            h('div', { style: { display: 'flex', justifyContent: 'space-around', padding: tokens.space.sm + ' ' + tokens.space.xs, borderTop: '1px solid ' + pv.border } },
                                [c.primary, pv.muted, pv.muted, pv.muted].map(function (col, i) {
                                    return h('span', { key: 'nav' + i, style: { width: 10, height: 10, borderRadius: '50%', background: col } });
                                })
                            )
                        )
                    )
                ),
                h('div', { className: 'ds-card' },
                    h('div', { className: 'ds-card-title' }, 'Contrast checks — ' + previewMode),
                    checks.map(function (ch) {
                        return h('div', { key: ch.name, className: 'ds-check-row' },
                            h('span', { className: 'ds-check-swatches' },
                                h('span', { className: 'ds-check-swatch', style: { background: ch.fg } }),
                                h('span', { className: 'ds-check-swatch', style: { background: ch.bg, border: '1px solid var(--border2)' } })
                            ),
                            h('span', { className: 'ds-check-name' }, ch.name),
                            h('span', { className: 'ds-check-ratio' }, ch.ratio.toFixed(2) + ':1'),
                            h('span', { className: 'ds-badge ' + (ch.passAA ? 'ok' : (ch.passLarge ? 'warn' : 'bad')) },
                                ch.passAA ? 'AA pass' : (ch.passLarge ? 'Large text only' : 'AA fail'))
                        );
                    }),
                    h('p', { className: 'ds-note' }, 'AA normal text needs 4.5:1; large text and UI components need 3:1. Adjust the base colour in Studio until your key pairs pass.')
                )
            );
        }

        function renderExport() {
            var formats = {
                css: { label: 'CSS variables', text: tokensToCssVariables(tokens), file: 'design-tokens.css' },
                tailwind: { label: 'Tailwind config', text: tokensToTailwind(tokens), file: 'tailwind.config.js' },
                scss: { label: 'SCSS variables', text: tokensToScss(tokens), file: '_design-tokens.scss' },
                json: { label: 'Design tokens JSON', text: tokensToDesignTokensJson(tokens), file: 'design-tokens.json' }
            };
            var active = formats[exportFormat] || formats.css;
            return h('div', { className: 'ds-pad' },
                seg('Format', [
                    { id: 'css', label: 'CSS variables' },
                    { id: 'tailwind', label: 'Tailwind' },
                    { id: 'scss', label: 'SCSS' },
                    { id: 'json', label: 'Tokens JSON' }
                ], exportFormat, function (id) { setExportFormat(id); }),
                h('div', { className: 'ds-export-actions' },
                    h('button', { type: 'button', className: 'btn primary', onClick: function () { copyText(active.text, active.label); } }, 'Copy ' + active.label),
                    h('button', { type: 'button', className: 'btn', onClick: function () { downloadText(active.text, active.file); } }, 'Download ' + active.file)
                ),
                h('pre', { className: 'ds-export-pre', 'aria-label': active.label + ' output' }, active.text)
            );
        }

        function renderKits() {
            return h('div', { className: 'ds-pad' },
                h('div', { className: 'ds-card' },
                    h('div', { className: 'ds-card-title' }, 'Save current foundations'),
                    h('div', { className: 'ds-kit-save-row' },
                        h('input', {
                            type: 'text', value: kitName, className: 'ds-input', maxLength: 60,
                            placeholder: 'Kit name — e.g. Client rebrand', 'aria-label': 'Brand kit name',
                            onChange: function (e) { setKitName(e.target.value); }
                        }),
                        h('button', {
                            type: 'button', className: 'btn primary', disabled: !kitName.trim(),
                            onClick: function () {
                                var kit = sanitizeKit({ id: 'kit-' + Date.now().toString(36) + '-' + Math.round(Math.random() * 1e9), name: kitName, foundations: clean, createdAt: Date.now() });
                                if (!kit) return;
                                setKits(function (prev) { return [kit].concat(prev); });
                                notify('Saved brand kit “' + kit.name + '”');
                            }
                        }, 'Save brand kit')
                    ),
                    h('p', { className: 'ds-note' }, 'Kits store foundations only (colour, harmony, fonts, spacing, radius, shadow) and stay on this device.')
                ),
                kits.length ? kits.map(function (kit) {
                    var kt = buildTokens(kit.foundations);
                    return h('div', { key: kit.id, className: 'ds-card ds-kit-row' },
                        h('div', { className: 'ds-kit-dots' },
                            [kt.color.primary, kt.color.secondary, kt.color.accent].map(function (hex, i) {
                                return h('span', { key: kit.id + i, className: 'ds-kit-dot', style: { background: hex } });
                            })
                        ),
                        h('div', { className: 'ds-kit-main' },
                            h('div', { className: 'ds-kit-name' }, kit.name),
                            h('div', { className: 'ds-kit-meta' }, kt.foundations.harmony + ' · ' + kt.font.heading + ' / ' + kt.font.body + ' · ' + kt.foundations.spacingBase + 'px spacing · ' + kt.foundations.radiusStyle + ' radius · ' + kt.foundations.shadowDepth + ' shadow')
                        ),
                        h('div', { className: 'ds-kit-actions' },
                            h('button', { type: 'button', className: 'btn primary', onClick: function () { setFoundations(sanitizeFoundations(kit.foundations)); setTab('preview'); notify('Applied kit “' + kit.name + '”'); } }, 'Apply'),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () {
                                    var copy = sanitizeKit({ id: 'kit-' + Date.now().toString(36) + '-' + Math.round(Math.random() * 1e9), name: kit.name + ' copy', foundations: kit.foundations, createdAt: Date.now() });
                                    if (copy) setKits(function (prev) { return [copy].concat(prev); });
                                }
                            }, 'Duplicate'),
                            h('button', { type: 'button', className: 'btn', onClick: function () { setKits(function (prev) { return prev.filter(function (k) { return k.id !== kit.id; }); }); } }, 'Delete')
                        )
                    );
                }) : h('p', { className: 'ds-empty' }, 'No saved brand kits yet. Set up foundations in Studio, then save your first kit here.')
            );
        }

        var activeTab = TABS.some(function (t) { return t.id === tab; }) ? tab : 'studio';

        return h(Panel, {
            title: 'Design System', icon: 'SwatchBook', onClose: onClose,
            initW: 1180, initH: 780, storageKey: 'designsystem', className: 'design-system-window'
        },
            h('div', { className: 'ds-root' },
                h('div', { role: 'tablist', 'aria-label': 'Design System sections', className: 'ds-tabs' },
                    TABS.map(function (item) {
                        var active = item.id === tab;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab', id: 'ds-tab-' + item.id,
                            'aria-selected': active, className: 'ds-tab' + (active ? ' active' : ''),
                            onClick: function () { setTab(item.id); }
                        }, item.label);
                    })
                ),
                h('div', { role: 'tabpanel', id: 'ds-content', 'aria-labelledby': 'ds-tab-' + activeTab, className: 'ds-scroll' },
                    activeTab === 'studio' ? renderStudio()
                        : activeTab === 'preview' ? renderPreview()
                        : activeTab === 'export' ? renderExport()
                        : renderKits()
                ),
                toast && h('div', { role: 'status', className: 'ds-toast' }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyDesignSystem = {
        DesignSystemStudio: DesignSystemStudio,
        helpers: {
            clamp: clamp,
            parseHex: parseHex,
            toHex: toHex,
            rgbToHsl: rgbToHsl,
            hslToRgb: hslToRgb,
            harmonyColors: harmonyColors,
            HARMONY_IDS: HARMONY_IDS,
            SCALE_STEPS: SCALE_STEPS,
            colorScale: colorScale,
            neutralRamp: neutralRamp,
            relativeLuminance: relativeLuminance,
            contrastRatio: contrastRatio,
            readableTextOn: readableTextOn,
            radiusFor: radiusFor,
            shadowFor: shadowFor,
            spacingFor: spacingFor,
            FONT_OPTIONS: FONT_OPTIONS,
            PAIRING_PRESETS: PAIRING_PRESETS,
            DEFAULT_FOUNDATIONS: DEFAULT_FOUNDATIONS,
            sanitizeFoundations: sanitizeFoundations,
            buildTokens: buildTokens,
            contrastChecksFor: contrastChecksFor,
            tokensToCssVariables: tokensToCssVariables,
            tokensToScss: tokensToScss,
            tokensToTailwind: tokensToTailwind,
            tokensToDesignTokensJson: tokensToDesignTokensJson,
            sanitizeKit: sanitizeKit
        }
    };
})();
