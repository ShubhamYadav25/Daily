/*
 * Daily. — Layout & Spacing Tools
 * ------------------------------------------------------------------
 * Grid & flexbox playground (visual controls → clean CSS) ·
 * spacing / 8-point system generator (base unit → full scale) ·
 * aspect-ratio & screen-size reference (devices, social sizes,
 * ratios — one searchable list) · responsive previewer (a sample
 * design or any URL at phone, tablet and desktop widths at once).
 *
 * The module is a plain script loaded before React boots and
 * exposes `window.DailyLayoutTools`. All layout maths, reference
 * data and CSS generation live in `helpers` as small pure
 * functions so they can be unit tested in Node (see
 * layout-tools.test.js). The React panel at the bottom is the
 * only part that touches the DOM, via React.createElement.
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
       PURE LAYOUT HELPERS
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

    /* ── Grid & flexbox CSS ── */

    var GRID_JUSTIFY_ITEMS = ['stretch', 'start', 'center', 'end'];
    var GRID_ALIGN_ITEMS = ['stretch', 'start', 'center', 'end', 'baseline'];
    var FLEX_DIRECTIONS = ['row', 'row-reverse', 'column', 'column-reverse'];
    var FLEX_WRAPS = ['nowrap', 'wrap', 'wrap-reverse'];
    var FLEX_JUSTIFY = ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'];
    var FLEX_ALIGN_ITEMS = ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'];
    var FLEX_ALIGN_CONTENT = ['stretch', 'flex-start', 'center', 'flex-end', 'space-between', 'space-around'];

    function gridColumnsCss(config) {
        var cfg = config || {};
        if (cfg.mode === 'auto-fit') {
            var minTrackPx = intInRange(cfg.minTrackPx, 160, 40, 800);
            return 'repeat(auto-fit, minmax(' + minTrackPx + 'px, 1fr))';
        }
        return 'repeat(' + intInRange(cfg.columns, 3, 1, 24) + ', 1fr)';
    }

    function buildGridCss(config) {
        var cfg = config || {};
        var lines = [
            '.layout-grid {',
            '  display: grid;',
            '  grid-template-columns: ' + gridColumnsCss(cfg) + ';',
            '  grid-template-rows: repeat(' + intInRange(cfg.rows, 2, 1, 24) + ', 1fr);',
            '  gap: ' + formatNumber(clamp(finiteOr(cfg.gapPx, 16), 0, 999)) + 'px;',
            '  justify-items: ' + pickWhitelisted(cfg.justifyItems, GRID_JUSTIFY_ITEMS, 'stretch') + ';',
            '  align-items: ' + pickWhitelisted(cfg.alignItems, GRID_ALIGN_ITEMS, 'stretch') + ';',
            '}'
        ];
        return lines.join('\n');
    }

    function buildFlexCss(config) {
        var cfg = config || {};
        var basisPx = intInRange(cfg.itemBasisPx, 120, 0, 1000);
        var grow = cfg.itemGrow ? '1' : '0';
        var lines = [
            '.layout-flex {',
            '  display: flex;',
            '  flex-direction: ' + pickWhitelisted(cfg.direction, FLEX_DIRECTIONS, 'row') + ';',
            '  flex-wrap: ' + pickWhitelisted(cfg.wrap, FLEX_WRAPS, 'wrap') + ';',
            '  justify-content: ' + pickWhitelisted(cfg.justifyContent, FLEX_JUSTIFY, 'center') + ';',
            '  align-items: ' + pickWhitelisted(cfg.alignItems, FLEX_ALIGN_ITEMS, 'center') + ';',
            '  align-content: ' + pickWhitelisted(cfg.alignContent, FLEX_ALIGN_CONTENT, 'stretch') + ';',
            '  gap: ' + formatNumber(clamp(finiteOr(cfg.gapPx, 12), 0, 999)) + 'px;',
            '}',
            '',
            '.layout-flex > * {',
            '  flex: ' + grow + ' 1 ' + basisPx + 'px;',
            '}'
        ];
        return lines.join('\n');
    }

    /* ── Spacing scale ── */

    var SPACING_STEPS = [
        { token: 'none', multiplier: 0 },
        { token: 'xxs', multiplier: 0.25 },
        { token: 'xs', multiplier: 0.5 },
        { token: 'sm', multiplier: 1 },
        { token: 'md', multiplier: 1.5 },
        { token: 'lg', multiplier: 2 },
        { token: 'xl', multiplier: 3 },
        { token: '2xl', multiplier: 4 },
        { token: '3xl', multiplier: 5 },
        { token: '4xl', multiplier: 6 },
        { token: '5xl', multiplier: 8 },
        { token: '6xl', multiplier: 10 },
        { token: '7xl', multiplier: 12 },
        { token: '8xl', multiplier: 16 }
    ];

    function generateSpacingScale(baseUnitPx, rootSizePx) {
        var base = clamp(finiteOr(baseUnitPx, 8), 0.5, 100);
        var root = clamp(finiteOr(rootSizePx, 16), 1, 100);
        return SPACING_STEPS.map(function (step) {
            var px = roundTo(base * step.multiplier, 2);
            return {
                token: step.token,
                multiplier: step.multiplier,
                px: px,
                rem: roundTo(px / root, 4)
            };
        });
    }

    function spacingTokenValue(entry) {
        return entry.px === 0 ? '0px' : formatNumber(entry.rem) + 'rem';
    }

    function cssVariablesForSpacing(scale) {
        if (!Array.isArray(scale) || !scale.length) return '';
        var lines = scale.map(function (entry) {
            return '  --space-' + entry.token + ': ' + spacingTokenValue(entry) + ';';
        });
        return ':root {\n' + lines.join('\n') + '\n}';
    }

    function tailwindSpacing(scale) {
        if (!Array.isArray(scale) || !scale.length) return '';
        var keys = scale.map(function (entry) {
            var key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(entry.token) ? entry.token : JSON.stringify(entry.token);
            return '    ' + key + ": '" + spacingTokenValue(entry) + "'";
        });
        return 'spacing: {\n' + keys.join(',\n') + '\n  }';
    }

    /* ── Reference data: devices, social sizes, ratios ── */

    /* CSS viewport sizes (points/pixels as reported by browsers). */
    var SCREEN_SIZES = [
        { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', category: 'Phone', width: 440, height: 956, dpr: 3 },
        { id: 'iphone-15-pro', name: 'iPhone 15 Pro', category: 'Phone', width: 393, height: 852, dpr: 3 },
        { id: 'iphone-se', name: 'iPhone SE', category: 'Phone', width: 375, height: 667, dpr: 2 },
        { id: 'galaxy-s24', name: 'Samsung Galaxy S24', category: 'Phone', width: 360, height: 780, dpr: 3 },
        { id: 'pixel-8', name: 'Google Pixel 8', category: 'Phone', width: 412, height: 915, dpr: 2.625 },
        { id: 'ipad-10', name: 'iPad (10th gen)', category: 'Tablet', width: 820, height: 1180, dpr: 2 },
        { id: 'ipad-air', name: 'iPad Air', category: 'Tablet', width: 768, height: 1024, dpr: 2 },
        { id: 'ipad-pro-11', name: 'iPad Pro 11"', category: 'Tablet', width: 834, height: 1194, dpr: 2 },
        { id: 'ipad-pro-129', name: 'iPad Pro 12.9"', category: 'Tablet', width: 1024, height: 1366, dpr: 2 },
        { id: 'macbook-air-13', name: 'MacBook Air 13"', category: 'Laptop', width: 1440, height: 900, dpr: 2 },
        { id: 'macbook-pro-14', name: 'MacBook Pro 14"', category: 'Laptop', width: 1512, height: 982, dpr: 2 },
        { id: 'desktop-fhd', name: 'Desktop Full HD', category: 'Desktop', width: 1920, height: 1080, dpr: 1 },
        { id: 'desktop-qhd', name: 'Desktop QHD', category: 'Desktop', width: 2560, height: 1440, dpr: 1 },
        { id: 'ultrawide', name: 'Ultrawide', category: 'Desktop', width: 3440, height: 1440, dpr: 1 }
    ];

    var SOCIAL_SIZES = [
        { platform: 'Instagram', usage: 'Square post', width: 1080, height: 1080 },
        { platform: 'Instagram', usage: 'Portrait post', width: 1080, height: 1350 },
        { platform: 'Instagram', usage: 'Story & Reel', width: 1080, height: 1920 },
        { platform: 'Facebook', usage: 'Post / link image', width: 1200, height: 630 },
        { platform: 'Facebook', usage: 'Profile cover', width: 851, height: 315 },
        { platform: 'X (Twitter)', usage: 'Image post', width: 1600, height: 900 },
        { platform: 'X (Twitter)', usage: 'Profile header', width: 1500, height: 500 },
        { platform: 'LinkedIn', usage: 'Link post', width: 1200, height: 627 },
        { platform: 'LinkedIn', usage: 'Personal cover', width: 1584, height: 396 },
        { platform: 'YouTube', usage: 'Video thumbnail', width: 1280, height: 720 },
        { platform: 'YouTube', usage: 'Channel banner', width: 2048, height: 1152 },
        { platform: 'TikTok', usage: 'Vertical video', width: 1080, height: 1920 },
        { platform: 'Pinterest', usage: 'Standard pin', width: 1000, height: 1500 },
        { platform: 'Twitch', usage: 'Profile banner', width: 1200, height: 480 }
    ];

    var ASPECT_RATIOS = [
        { name: 'Square', width: 1, height: 1 },
        { name: 'Portrait', width: 4, height: 5 },
        { name: 'Portrait photo', width: 3, height: 4 },
        { name: 'Tall photo', width: 2, height: 3 },
        { name: 'Photo', width: 3, height: 2 },
        { name: 'Photo landscape', width: 5, height: 4 },
        { name: 'Standard', width: 4, height: 3 },
        { name: 'Widescreen', width: 16, height: 9 },
        { name: 'Vertical video', width: 9, height: 16 },
        { name: 'Ultrawide', width: 21, height: 9 },
        { name: 'Half panoramic', width: 2, height: 1 },
        { name: 'Half vertical', width: 1, height: 2 }
    ];

    function gcd(a, b) {
        var x = Math.abs(Math.round(Number(a) || 0));
        var y = Math.abs(Math.round(Number(b) || 0));
        while (y) { var t = x % y; x = y; y = t; }
        return x;
    }

    function aspectRatioLabel(width, height) {
        var w = Math.round(Number(width) || 0);
        var h = Math.round(Number(height) || 0);
        if (w <= 0 || h <= 0) return '—';
        var divisor = gcd(w, h) || 1;
        return (w / divisor) + ':' + (h / divisor);
    }

    function orientationOf(width, height) {
        var w = Number(width) || 0;
        var h = Number(height) || 0;
        if (w > h) return 'Landscape';
        if (h > w) return 'Portrait';
        return 'Square';
    }

    /* Reduced fraction for tidy ratios (16:9), decimal otherwise
       (1512×982 would reduce to the unreadable 756:491). */
    function ratioDisplay(width, height) {
        var label = aspectRatioLabel(width, height);
        var parts = label.split(':');
        if (parts.length === 2 && Number(parts[0]) <= 99 && Number(parts[1]) <= 99) return label;
        var h = Number(height) || 0;
        return h > 0 ? formatNumber((Number(width) || 0) / h) : label;
    }

    function ratioDecimal(width, height) {
        var h = Number(height) || 0;
        return h > 0 ? roundTo((Number(width) || 0) / h, 2) : 0;
    }

    function ratioPercent(width, height) {
        var w = Number(width) || 0;
        return w > 0 ? roundTo(((Number(height) || 0) / w) * 100, 2) : 0;
    }

    function searchReference(query, category) {
        var q = String(query == null ? '' : query).trim().toLowerCase();
        var cat = String(category == null ? 'all' : category).toLowerCase();

        function matches(haystack) {
            return !q || haystack.toLowerCase().indexOf(q) >= 0;
        }

        var devices = cat === 'all' || cat === 'devices'
            ? SCREEN_SIZES.filter(function (d) {
                return matches([d.name, d.category, d.width + 'x' + d.height,
                    aspectRatioLabel(d.width, d.height), orientationOf(d.width, d.height)].join(' '));
            }) : [];
        var social = cat === 'all' || cat === 'social'
            ? SOCIAL_SIZES.filter(function (s) {
                return matches([s.platform, s.usage, s.width + 'x' + s.height,
                    aspectRatioLabel(s.width, s.height)].join(' '));
            }) : [];
        var ratios = cat === 'all' || cat === 'ratios'
            ? ASPECT_RATIOS.filter(function (r) {
                return matches([r.name, aspectRatioLabel(r.width, r.height),
                    r.width + ':' + r.height, r.width + 'x' + r.height,
                    String(ratioDecimal(r.width, r.height))].join(' '));
            }) : [];
        return { devices: devices, social: social, ratios: ratios };
    }

    /* ── Responsive previewer ── */

    function normalizeUrl(input) {
        var text = String(input == null ? '' : input).trim();
        if (!text || /\s/.test(text)) return '';
        if (/^https?:\/\//i.test(text)) return text;
        if (/^localhost(:\d+)?(\/|$)/i.test(text)) return 'http://' + text;
        if (/^[^\s]+\.[^\s]+/.test(text)) return 'https://' + text;
        return '';
    }

    function frameDimensions(entry, orientation) {
        if (!entry) return { width: 390, height: 844 };
        if (String(orientation).toLowerCase() === 'landscape') {
            return { width: entry.height, height: entry.width };
        }
        return { width: entry.width, height: entry.height };
    }

    function mockDesignHtml() {
        return [
            '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width, initial-scale=1">',
            '<title>Sample responsive design</title><style>',
            '*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#17202b;background:#f6f8fb}',
            '.nav{display:flex;justify-content:space-between;align-items:center;padding:14px 22px;background:#141e30;color:#fff}',
            '.nav b{font-size:18px}.nav span{font-size:13px;opacity:.75}',
            '.hero{padding:38px 22px 10px}.hero h1{font-size:32px;line-height:1.15;margin:0 0 10px;letter-spacing:-.02em}',
            '.hero p{font-size:15px;line-height:1.55;color:#52606d;margin:0 0 18px;max-width:560px}',
            '.cta{display:inline-block;background:#4f8ef7;color:#fff;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px}',
            '.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;padding:22px}',
            '.card{background:#fff;border:1px solid #dfe6ee;border-radius:12px;padding:16px}',
            '.card .dot{width:34px;height:34px;border-radius:9px;margin-bottom:10px}',
            '.card h3{margin:0 0 6px;font-size:15px}.card p{margin:0;font-size:13px;line-height:1.5;color:#52606d}',
            '@media (max-width:640px){.cards{grid-template-columns:1fr}.hero h1{font-size:25px}.nav span{display:none}}',
            '@media (min-width:641px) and (max-width:900px){.cards{grid-template-columns:repeat(2,1fr)}}',
            '</style></head><body>',
            '<div class="nav"><b>Acme</b><span>Product&nbsp;&nbsp;Pricing&nbsp;&nbsp;Docs</span></div>',
            '<div class="hero"><h1>Resize me — watch the layout adapt</h1>',
            '<p>This sample design is rendered live at each device width. Cards collapse from three columns to two to one, and the nav simplifies on small screens.</p>',
            '<span class="cta">Get started</span></div>',
            '<div class="cards">',
            '<div class="card"><div class="dot" style="background:#4f8ef7"></div><h3>Fast</h3><p>Fluid layouts that honour every viewport.</p></div>',
            '<div class="card"><div class="dot" style="background:#3ecf8e"></div><h3>Accessible</h3><p>Readable type and generous touch targets.</p></div>',
            '<div class="card"><div class="dot" style="background:#f7c35a"></div><h3>Flexible</h3><p>Grid areas reflow without hiding content.</p></div>',
            '</div></body></html>'
        ].join('\n');
    }

    /* ══════════════════════════════════════════════════════════
       REACT PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'playground', label: 'Grid & Flexbox' },
        { id: 'spacing', label: 'Spacing scale' },
        { id: 'reference', label: 'Size reference' },
        { id: 'previewer', label: 'Responsive preview' }
    ];

    var CELL_COLORS = ['#4f8ef7', '#a78bfa', '#3ecf8e', '#f7c35a', '#f76f6f', '#fb923c'];

    function Segmented(props) {
        return h('div', {
            className: 'lt-seg', role: 'group', 'aria-label': props.label || ''
        }, props.options.map(function (option) {
            var active = props.value === option.id;
            return h('button', {
                key: option.id, type: 'button', className: 'lt-seg-btn' + (active ? ' active' : ''),
                'aria-pressed': active, title: option.hint || option.label,
                disabled: !!option.disabled,
                onClick: function () { props.onChange(option.id); }
            }, option.label);
        }));
    }

    function SliderRow(props) {
        return h('div', { className: 'lt-slider-row' },
            h('span', { className: 'lt-slider-label' }, props.label),
            h('input', {
                type: 'range', className: 'lt-range', min: props.min, max: props.max,
                step: props.step || 1, value: props.value,
                disabled: !!props.disabled,
                onChange: function (event) { props.onChange(Number(event.target.value)); },
                'aria-label': props.label
            }),
            h('span', { className: 'lt-slider-value' },
                props.format ? props.format(props.value) : String(Math.round(props.value)))
        );
    }

    function SelectField(props) {
        return h('div', { className: 'lt-select-field' },
            h('label', { className: 'lt-label', htmlFor: props.id }, props.label),
            h(PillSelect, {
                value: props.value, ariaLabel: props.label, style: { width: '100%' },
                options: props.options,
                onChange: function (value) { props.onChange(value); }
            })
        );
    }

    function LayoutTools(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef;

        var tabPair = useState('playground'); var tab = tabPair[0], setTab = tabPair[1];
        var modePair = useState('grid'); var playgroundMode = modePair[0], setPlaygroundMode = modePair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'layout') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
                if (detail.mode === 'grid' || detail.mode === 'flex') setPlaygroundMode(detail.mode);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var gColsPair = useState(3); var gCols = gColsPair[0], setGCols = gColsPair[1];
        var gRowsPair = useState(2); var gRows = gRowsPair[0], setGRows = gRowsPair[1];
        var gGapPair = useState(16); var gGap = gGapPair[0], setGGap = gGapPair[1];
        var gJustifyPair = useState('stretch'); var gJustify = gJustifyPair[0], setGJustify = gJustifyPair[1];
        var gAlignPair = useState('stretch'); var gAlign = gAlignPair[0], setGAlign = gAlignPair[1];
        var gModePair = useState('fixed'); var gMode = gModePair[0], setGMode = gModePair[1];
        var gMinTrackPair = useState(160); var gMinTrack = gMinTrackPair[0], setGMinTrack = gMinTrackPair[1];
        var fDirPair = useState('row'); var fDirection = fDirPair[0], setFDirection = fDirPair[1];
        var fWrapPair = useState('wrap'); var fWrap = fWrapPair[0], setFWrap = fWrapPair[1];
        var fJustifyPair = useState('center'); var fJustify = fJustifyPair[0], setFJustify = fJustifyPair[1];
        var fAlignPair = useState('center'); var fAlign = fAlignPair[0], setFAlign = fAlignPair[1];
        var fAlignContentPair = useState('stretch'); var fAlignContent = fAlignContentPair[0], setFAlignContent = fAlignContentPair[1];
        var fGapPair = useState(12); var fGap = fGapPair[0], setFGap = fGapPair[1];
        var fCountPair = useState(5); var fCount = fCountPair[0], setFCount = fCountPair[1];
        var fBasisPair = useState(110); var fBasis = fBasisPair[0], setFBasis = fBasisPair[1];
        var fGrowPair = useState(false); var fGrow = fGrowPair[0], setFGrow = fGrowPair[1];
        var spBasePair = useState(8); var spBase = spBasePair[0], setSpBase = spBasePair[1];
        var spRootPair = useState(16); var spRoot = spRootPair[0], setSpRoot = spRootPair[1];
        var refQueryPair = useState(''); var refQuery = refQueryPair[0], setRefQuery = refQueryPair[1];
        var refCatPair = useState('all'); var refCategory = refCatPair[0], setRefCategory = refCatPair[1];
        var pvModePair = useState('design'); var previewMode = pvModePair[0], setPreviewMode = pvModePair[1];
        var pvUrlPair = useState('https://example.com'); var previewUrl = pvUrlPair[0], setPreviewUrl = pvUrlPair[1];
        var pvOrientPair = useState('portrait'); var previewOrientation = pvOrientPair[0], setPreviewOrientation = pvOrientPair[1];
        var phonePair = useState('iphone-15-pro'); var phoneId = phonePair[0], setPhoneId = phonePair[1];
        var tabletPair = useState('ipad-10'); var tabletId = tabletPair[0], setTabletId = tabletPair[1];
        var desktopPair = useState('desktop-fhd'); var desktopId = desktopPair[0], setDesktopId = desktopPair[1];
        var wrapWidthPair = useState(960); var wrapWidth = wrapWidthPair[0], setWrapWidth = wrapWidthPair[1];
        var narrowPair = useState(false); var narrow = narrowPair[0], setNarrow = narrowPair[1];
        var toastPair = useState(''); var toast = toastPair[0], setToast = toastPair[1];
        var toastTimer = useRef(null);
        var wrapRef = useRef(null);

        useEffect(function () {
            return function () { if (toastTimer.current) clearTimeout(toastTimer.current); };
        }, []);

        useEffect(function () {
            function update() {
                if (wrapRef.current) {
                    var width = wrapRef.current.getBoundingClientRect().width;
                    if (width > 0) setWrapWidth(Math.round(width));
                }
                setNarrow(window.innerWidth <= 640);
            }
            update();
            window.addEventListener('resize', update);
            var observer = null;
            if (wrapRef.current && typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(update);
                observer.observe(wrapRef.current);
            }
            return function () {
                window.removeEventListener('resize', update);
                if (observer) observer.disconnect();
            };
        }, [tab]);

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

        var gridConfig = {
            columns: gCols, rows: gRows, gapPx: gGap,
            justifyItems: gJustify, alignItems: gAlign,
            mode: gMode, minTrackPx: gMinTrack
        };
        var flexConfig = {
            direction: fDirection, wrap: fWrap, justifyContent: fJustify,
            alignItems: fAlign, alignContent: fAlignContent, gapPx: fGap,
            itemCount: fCount, itemBasisPx: fBasis, itemGrow: fGrow
        };
        var spacingScale = generateSpacingScale(spBase, spRoot);
        var reference = searchReference(refQuery, refCategory);
        var normalizedPreviewUrl = normalizeUrl(previewUrl);

        function cellColor(index) {
            return CELL_COLORS[index % CELL_COLORS.length];
        }

        /* ── Playground tab ── */
        function renderGridControls() {
            var cellCount = Math.max(1, Math.min(48, gCols * gRows));
            var cells = [];
            for (var i = 0; i < cellCount; i += 1) cells.push(i + 1);
            return h('div', null,
                h('div', { className: 'lt-controls-grid' },
                    h('div', null,
                        h(SliderRow, {
                            label: 'Columns', value: gCols, min: 1, max: 8,
                            onChange: setGCols, disabled: gMode === 'auto-fit'
                        }),
                        h(SliderRow, { label: 'Rows', value: gRows, min: 1, max: 6, onChange: setGRows }),
                        h(SliderRow, {
                            label: 'Gap', value: gGap, min: 0, max: 48,
                            onChange: setGGap, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    ),
                    h('div', null,
                        h(SelectField, {
                            id: 'lt-grid-justify', label: 'justify-items', value: gJustify, onChange: setGJustify,
                            options: GRID_JUSTIFY_ITEMS.map(function (v) { return { value: v, label: v }; })
                        }),
                        h(SelectField, {
                            id: 'lt-grid-align', label: 'align-items', value: gAlign, onChange: setGAlign,
                            options: GRID_ALIGN_ITEMS.map(function (v) { return { value: v, label: v }; })
                        }),
                        gMode === 'auto-fit' && h(SliderRow, {
                            label: 'Min track', value: gMinTrack, min: 80, max: 320, step: 10,
                            onChange: setGMinTrack, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    )
                ),
                h('div', {
                    className: 'lt-playground-preview',
                    style: {
                        display: 'grid',
                        gridTemplateColumns: gridColumnsCss(gridConfig),
                        gridTemplateRows: 'repeat(' + gRows + ', 1fr)',
                        gap: gGap + 'px',
                        justifyItems: gJustify,
                        alignItems: gAlign
                    },
                    role: 'img', 'aria-label': 'Grid preview'
                }, cells.map(function (n) {
                    return h('div', {
                        key: n, className: 'lt-cell',
                        style: {
                            background: cellColor(n - 1),
                            color: (n - 1) % CELL_COLORS.length === 2 || (n - 1) % CELL_COLORS.length === 3 ? '#17202b' : '#ffffff'
                        }
                    }, String(n));
                })),
                h('pre', { className: 'lt-code' }, buildGridCss(gridConfig)),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(buildGridCss(gridConfig), 'Grid CSS'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS'),
                gMode === 'auto-fit' && h('p', { className: 'lt-hint' },
                    'Auto-fit collapses empty tracks, so the real column count follows the container width — resize the panel to see it.')
            );
        }

        function renderFlexControls() {
            var items = [];
            for (var i = 0; i < fCount; i += 1) items.push(i + 1);
            return h('div', null,
                h('div', { className: 'lt-controls-grid' },
                    h('div', null,
                        h(SelectField, {
                            id: 'lt-flex-justify', label: 'justify-content', value: fJustify, onChange: setFJustify,
                            options: FLEX_JUSTIFY.map(function (v) { return { value: v, label: v }; })
                        }),
                        h(SelectField, {
                            id: 'lt-flex-align', label: 'align-items', value: fAlign, onChange: setFAlign,
                            options: FLEX_ALIGN_ITEMS.map(function (v) { return { value: v, label: v }; })
                        }),
                        h(SelectField, {
                            id: 'lt-flex-content', label: 'align-content', value: fAlignContent, onChange: setFAlignContent,
                            options: FLEX_ALIGN_CONTENT.map(function (v) { return { value: v, label: v }; })
                        })
                    ),
                    h('div', null,
                        h(SliderRow, { label: 'Items', value: fCount, min: 1, max: 12, onChange: setFCount }),
                        h(SliderRow, {
                            label: 'Item basis', value: fBasis, min: 60, max: 260, step: 10,
                            onChange: setFBasis, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        h(SliderRow, {
                            label: 'Gap', value: fGap, min: 0, max: 48,
                            onChange: setFGap, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    )
                ),
                h('div', {
                    className: 'lt-playground-preview lt-flex-preview',
                    style: {
                        display: 'flex',
                        flexDirection: fDirection,
                        flexWrap: fWrap,
                        justifyContent: fJustify,
                        alignItems: fAlign,
                        alignContent: fAlignContent,
                        gap: fGap + 'px'
                    },
                    role: 'img', 'aria-label': 'Flexbox preview'
                }, items.map(function (n) {
                    return h('div', {
                        key: n, className: 'lt-cell lt-flex-cell',
                        style: {
                            background: cellColor(n - 1),
                            color: (n - 1) % CELL_COLORS.length === 2 || (n - 1) % CELL_COLORS.length === 3 ? '#17202b' : '#ffffff',
                            flex: (fGrow ? '1' : '0') + ' 1 ' + fBasis + 'px'
                        }
                    }, String(n));
                })),
                h('pre', { className: 'lt-code' }, buildFlexCss(flexConfig)),
                h('button', {
                    type: 'button', className: 'btn primary',
                    onClick: function () { copyText(buildFlexCss(flexConfig), 'Flexbox CSS'); }
                }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS')
            );
        }

        function renderPlaygroundTab() {
            return h('div', { className: 'lt-pad' },
                h('div', { className: 'lt-title' }, 'Grid & flexbox playground'),
                h('p', { className: 'lt-hint' },
                    'Tune the controls and copy clean, production-ready CSS. The preview uses the same layout properties as the output.'),
                h(Segmented, {
                    label: 'Layout mode',
                    options: [
                        { id: 'grid', label: 'CSS Grid', hint: 'Two-dimensional layout' },
                        { id: 'flex', label: 'Flexbox', hint: 'One-dimensional layout' }
                    ],
                    value: playgroundMode, onChange: setPlaygroundMode
                }),
                playgroundMode === 'grid' && h('div', { className: 'lt-row' },
                    h(Segmented, {
                        label: 'Grid tracks',
                        options: [
                            { id: 'fixed', label: 'Fixed tracks', hint: 'repeat(n, 1fr)' },
                            { id: 'auto-fit', label: 'Auto-fit minmax', hint: 'repeat(auto-fit, minmax(…, 1fr))' }
                        ],
                        value: gMode, onChange: setGMode
                    })
                ),
                playgroundMode === 'flex' && h('div', { className: 'lt-two-col' },
                    h('div', null,
                        h('div', { className: 'lt-section-label' }, 'Direction'),
                        h(Segmented, {
                            label: 'Flex direction',
                            options: FLEX_DIRECTIONS.map(function (v) { return { id: v, label: v }; }),
                            value: fDirection, onChange: setFDirection
                        })
                    ),
                    h('div', null,
                        h('div', { className: 'lt-section-label' }, 'Wrap / grow'),
                        h('div', { className: 'lt-row' },
                            h(Segmented, {
                                label: 'Flex wrap',
                                options: FLEX_WRAPS.map(function (v) { return { id: v, label: v }; }),
                                value: fWrap, onChange: setFWrap
                            }),
                            h(Segmented, {
                                label: 'Items grow',
                                options: [
                                    { id: 'no', label: 'Don’t grow' },
                                    { id: 'yes', label: 'Grow (flex: 1)' }
                                ],
                                value: fGrow ? 'yes' : 'no',
                                onChange: function (id) { setFGrow(id === 'yes'); }
                            })
                        )
                    )
                ),
                playgroundMode === 'grid' ? renderGridControls() : renderFlexControls()
            );
        }

        /* ── Spacing tab ── */
        function renderSpacingTab() {
            return h('div', { className: 'lt-pad' },
                h('div', { className: 'lt-title' }, 'Spacing / 8-pt system generator'),
                h('p', { className: 'lt-hint' },
                    'Define one base unit and every margin, padding and gap becomes a multiple of it — no arbitrary values.'),
                h('div', { className: 'lt-row' },
                    [4, 8, 10].map(function (preset) {
                        return h('button', {
                            key: preset, type: 'button',
                            className: 'lt-seg-btn' + (spBase === preset ? ' active' : ''),
                            'aria-pressed': spBase === preset,
                            onClick: function () { setSpBase(preset); }
                        }, preset + 'px base' + (preset === 8 ? ' (8-pt)' : ''));
                    })
                ),
                h('div', { className: 'lt-controls-grid' },
                    h(SliderRow, {
                        label: 'Base unit', value: spBase, min: 2, max: 16, step: 0.5,
                        onChange: setSpBase, format: function (v) { return formatNumber(v) + 'px'; }
                    }),
                    h(SliderRow, {
                        label: 'Root size', value: spRoot, min: 12, max: 20,
                        onChange: setSpRoot, format: function (v) { return Math.round(v) + 'px'; }
                    })
                ),
                h('div', null, spacingScale.map(function (entry) {
                    return h('div', { key: entry.token, className: 'lt-spacing-row' },
                        h('span', { className: 'lt-spacing-token' }, '--space-' + entry.token),
                        h('code', { className: 'lt-spacing-nums' },
                            formatNumber(entry.px) + 'px · ' + formatNumber(entry.rem) + 'rem'),
                        h('div', { className: 'lt-spacing-track' },
                            entry.px > 0 && h('div', {
                                className: 'lt-spacing-bar',
                                style: { width: Math.min(entry.px, 280) + 'px' }
                            })
                        ),
                        h('button', {
                            type: 'button', className: 'ibtn',
                            title: 'Copy --space-' + entry.token,
                            'aria-label': 'Copy spacing token ' + entry.token,
                            onClick: function () {
                                copyText('--space-' + entry.token + ': ' + spacingTokenValue(entry) + ';', '--space-' + entry.token);
                            }
                        }, h(Icon, { name: 'Copy', size: 13 }))
                    );
                })),
                h('div', { className: 'lt-row' },
                    h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { copyText(cssVariablesForSpacing(spacingScale), 'CSS variables'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy CSS variables'),
                    h('button', {
                        type: 'button', className: 'btn',
                        onClick: function () { copyText(tailwindSpacing(spacingScale), 'Tailwind spacing'); }
                    }, h(Icon, { name: 'Copy', size: 14 }), ' Copy Tailwind spacing')
                ),
                h('p', { className: 'lt-hint' },
                    'Every value = ' + formatNumber(spBase) + 'px × its multiplier, converted to rem at a ' +
                    Math.round(spRoot) + 'px root. Use the tokens for padding, margins and gaps alike.')
            );
        }

        /* ── Reference tab ── */
        function dimsText(entry) {
            return entry.width + ' × ' + entry.height;
        }

        function renderReferenceTab() {
            var total = reference.devices.length + reference.social.length + reference.ratios.length;
            var sections = [];

            if (reference.devices.length) {
                sections.push(h('div', { key: 'devices' },
                    h('div', { className: 'lt-section-label' },
                        'Devices & screens — ' + reference.devices.length),
                    reference.devices.map(function (device) {
                        return h('div', { key: device.id, className: 'lt-ref-row' },
                            h('span', { className: 'lt-ref-name' }, device.name),
                            h('span', { className: 'lt-ref-cat' }, device.category),
                            h('code', { className: 'lt-ref-dims' }, dimsText(device)),
                            h('span', { className: 'lt-ref-meta' },
                                ratioDisplay(device.width, device.height) + ' · ' +
                                orientationOf(device.width, device.height) +
                                (device.dpr ? ' · ×' + device.dpr + ' DPR' : '')),
                            h('button', {
                                type: 'button', className: 'ibtn', title: 'Copy dimensions',
                                'aria-label': 'Copy dimensions for ' + device.name,
                                onClick: function () { copyText(device.width + 'x' + device.height, device.name); }
                            }, h(Icon, { name: 'Copy', size: 13 }))
                        );
                    })
                ));
            }
            if (reference.social.length) {
                sections.push(h('div', { key: 'social' },
                    h('div', { className: 'lt-section-label' },
                        'Social media sizes — ' + reference.social.length),
                    reference.social.map(function (entry, index) {
                        return h('div', { key: entry.platform + entry.usage + index, className: 'lt-ref-row' },
                            h('span', { className: 'lt-ref-name' }, entry.platform),
                            h('span', { className: 'lt-ref-cat' }, entry.usage),
                            h('code', { className: 'lt-ref-dims' }, dimsText(entry)),
                            h('span', { className: 'lt-ref-meta' },
                                ratioDisplay(entry.width, entry.height) + ' · ' +
                                orientationOf(entry.width, entry.height)),
                            h('button', {
                                type: 'button', className: 'ibtn', title: 'Copy dimensions',
                                'aria-label': 'Copy dimensions for ' + entry.platform + ' ' + entry.usage,
                                onClick: function () { copyText(entry.width + 'x' + entry.height, entry.platform + ' ' + entry.usage); }
                            }, h(Icon, { name: 'Copy', size: 13 }))
                        );
                    })
                ));
            }
            if (reference.ratios.length) {
                sections.push(h('div', { key: 'ratios' },
                    h('div', { className: 'lt-section-label' },
                        'Aspect ratios — ' + reference.ratios.length),
                    h('div', { className: 'lt-ratio-grid' }, reference.ratios.map(function (ratio) {
                        var label = ratio.width + ':' + ratio.height;
                        return h('div', { key: ratio.name + label, className: 'lt-ratio-card' },
                            h('div', { className: 'lt-ratio-sample' },
                                h('div', {
                                    className: 'lt-ratio-box',
                                    style: { aspectRatio: ratio.width + ' / ' + ratio.height }
                                }, h('span', null, label))),
                            h('div', { className: 'lt-ratio-name' }, ratio.name),
                            h('div', { className: 'lt-hint' },
                                label + ' · ' + formatNumber(ratioDecimal(ratio.width, ratio.height)) +
                                ' · padding-top ' + formatNumber(ratioPercent(ratio.width, ratio.height)) + '%'),
                            h('button', {
                                type: 'button', className: 'btn lt-ratio-copy',
                                onClick: function () {
                                    copyText('aspect-ratio: ' + ratio.width + ' / ' + ratio.height + ';', label + ' CSS');
                                }
                            }, h(Icon, { name: 'Copy', size: 13 }), ' CSS')
                        );
                    }))
                ));
            }

            return h('div', { className: 'lt-pad' },
                h('div', { className: 'lt-title' }, 'Aspect ratio & screen size reference'),
                h('p', { className: 'lt-hint' },
                    'Common device viewport sizes, social media image sizes and aspect ratios in one searchable list. Device sizes are CSS viewports (points/pixels as browsers report them).'),
                h('div', { className: 'lt-row' },
                    h('input', {
                        className: 'finput lt-search-input', value: refQuery,
                        onChange: function (e) { setRefQuery(e.target.value); },
                        placeholder: 'Search devices, platforms, ratios…', spellCheck: false,
                        'aria-label': 'Search the size reference'
                    }),
                    h(Segmented, {
                        label: 'Reference category',
                        options: [
                            { id: 'all', label: 'All' },
                            { id: 'devices', label: 'Devices' },
                            { id: 'social', label: 'Social' },
                            { id: 'ratios', label: 'Ratios' }
                        ],
                        value: refCategory, onChange: setRefCategory
                    })
                ),
                total ? sections : h('p', { className: 'lt-hint' },
                    'No matches — try “iphone”, “instagram”, “16” or a platform name.')
            );
        }

        /* ── Responsive previewer tab ── */
        function deviceById(id, fallbackId) {
            var found = SCREEN_SIZES.find(function (d) { return d.id === id; });
            if (found) return found;
            return SCREEN_SIZES.find(function (d) { return d.id === fallbackId; }) || SCREEN_SIZES[0];
        }

        function renderDeviceFrame(entry, dims, scale) {
            var scaledHeight = Math.round(dims.height * scale);
            var inner = previewMode === 'design'
                ? h('iframe', {
                    title: entry.name + ' sample design preview',
                    style: { width: dims.width + 'px', height: dims.height + 'px', border: '0', display: 'block' },
                    srcDoc: mockDesignHtml(),
                    sandbox: 'allow-scripts'
                })
                : h('iframe', {
                    title: entry.name + ' website preview',
                    style: { width: dims.width + 'px', height: dims.height + 'px', border: '0', display: 'block', background: '#fff' },
                    src: normalizedPreviewUrl || 'about:blank',
                    sandbox: 'allow-scripts allow-same-origin allow-forms',
                    loading: 'lazy'
                });
            return h('div', { key: entry.id + dims.width + 'x' + dims.height },
                h('div', { className: 'lt-frame-label' },
                    h('span', { className: 'lt-frame-name' }, entry.name),
                    h('code', { className: 'lt-ref-dims' }, dims.width + ' × ' + dims.height)
                ),
                h('div', {
                    className: 'lt-frame',
                    style: { height: scaledHeight + 'px' },
                    role: 'img',
                    'aria-label': entry.name + ' preview at ' + dims.width + ' by ' + dims.height
                },
                    h('div', {
                        className: 'lt-frame-inner',
                        style: {
                            width: dims.width + 'px',
                            height: dims.height + 'px',
                            transform: 'scale(' + scale + ')'
                        }
                    }, inner)
                )
            );
        }

        function renderPreviewerTab() {
            var phone = deviceById(phoneId, 'iphone-15-pro');
            var tablet = deviceById(tabletId, 'ipad-10');
            var desktop = deviceById(desktopId, 'desktop-fhd');
            var phoneDims = frameDimensions(phone, previewOrientation);
            var tabletDims = frameDimensions(tablet, previewOrientation);
            var desktopDims = { width: desktop.width, height: desktop.height };
            var columns = narrow ? 1 : 3;
            var columnWidth = Math.max(160, (wrapWidth - (columns - 1) * 12) / columns);
            var frames = [
                { entry: phone, dims: phoneDims },
                { entry: tablet, dims: tabletDims },
                { entry: desktop, dims: desktopDims }
            ];

            function deviceOptions(categories) {
                return SCREEN_SIZES.filter(function (d) {
                    return categories.indexOf(d.category) >= 0;
                }).map(function (d) {
                    return { value: d.id, label: d.name + ' (' + d.width + '×' + d.height + ')' };
                });
            }

            return h('div', { className: 'lt-pad' },
                h('div', { className: 'lt-title' }, 'Responsive previewer'),
                h('p', { className: 'lt-hint' },
                    'See a design at phone, tablet and desktop widths side by side. Each frame renders at the real device width and scales to fit.'),
                h(Segmented, {
                    label: 'Preview source',
                    options: [
                        { id: 'design', label: 'Sample design' },
                        { id: 'url', label: 'Website URL' }
                    ],
                    value: previewMode, onChange: setPreviewMode
                }),
                previewMode === 'url' && h('div', { className: 'lt-row' },
                    h('input', {
                        className: 'finput lt-url-input', value: previewUrl,
                        onChange: function (e) { setPreviewUrl(e.target.value); },
                        placeholder: 'example.com or https://…', spellCheck: false,
                        inputMode: 'url', 'aria-label': 'Website URL to preview'
                    }),
                    normalizedPreviewUrl
                        ? h('a', {
                            className: 'btn', href: normalizedPreviewUrl,
                            target: '_blank', rel: 'noopener noreferrer'
                        }, h(Icon, { name: 'ExternalLink', size: 14 }), ' Open')
                        : h('span', { className: 'lt-hint' }, 'Enter a valid site address')
                ),
                h('div', { className: 'lt-device-selects' },
                    h(SelectField, {
                        id: 'lt-phone-device', label: 'Phone', value: phone.id, onChange: setPhoneId,
                        options: deviceOptions(['Phone'])
                    }),
                    h(SelectField, {
                        id: 'lt-tablet-device', label: 'Tablet', value: tablet.id, onChange: setTabletId,
                        options: deviceOptions(['Tablet'])
                    }),
                    h(SelectField, {
                        id: 'lt-desktop-device', label: 'Desktop', value: desktop.id, onChange: setDesktopId,
                        options: deviceOptions(['Desktop', 'Laptop'])
                    }),
                    h('div', { className: 'lt-select-field' },
                        h('label', { className: 'lt-label' }, 'Orientation'),
                        h(Segmented, {
                            label: 'Orientation',
                            options: [
                                { id: 'portrait', label: 'Portrait' },
                                { id: 'landscape', label: 'Landscape' }
                            ],
                            value: previewOrientation, onChange: setPreviewOrientation
                        })
                    )
                ),
                h('div', { className: 'lt-device-grid', ref: wrapRef },
                    frames.map(function (frame) {
                        var scale = Math.min(1, columnWidth / frame.dims.width);
                        return renderDeviceFrame(frame.entry, frame.dims, scale);
                    })
                ),
                previewMode === 'url' && h('p', { className: 'lt-hint' },
                    'Some sites refuse to be embedded (X-Frame-Options / CSP) and will appear blank — that is the site’s policy, not a preview bug. Try a site you control, or the sample design.')
            );
        }

        function renderActiveTab() {
            if (tab === 'spacing') return renderSpacingTab();
            if (tab === 'reference') return renderReferenceTab();
            if (tab === 'previewer') return renderPreviewerTab();
            return renderPlaygroundTab();
        }

        return h(Panel, {
            title: 'Layout & Spacing', icon: 'LayoutGrid', onClose: onClose,
            initW: 1060, initH: 720, storageKey: 'layouttools', className: 'layout-tools-window'
        },
            h('div', { className: 'lt-root' },
                h('div', { role: 'tablist', 'aria-label': 'Layout tool', className: 'lt-tabs' },
                    TABS.map(function (item) {
                        var active = item.id === tab;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab', id: 'layout-tab-' + item.id,
                            'aria-selected': active, className: 'lt-tab' + (active ? ' active' : ''),
                            onClick: function () { setTab(item.id); }
                        }, item.label);
                    })),
                h('div', {
                    role: 'tabpanel', id: 'layout-content',
                    'aria-labelledby': 'layout-tab-' + tab, className: 'lt-scroll'
                }, renderActiveTab()),
                toast && h('div', { role: 'status', className: 'lt-toast' }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyLayoutTools = {
        LayoutTools: LayoutTools,
        helpers: {
            clamp: clamp,
            roundTo: roundTo,
            formatNumber: formatNumber,
            gridColumnsCss: gridColumnsCss,
            buildGridCss: buildGridCss,
            buildFlexCss: buildFlexCss,
            GRID_JUSTIFY_ITEMS: GRID_JUSTIFY_ITEMS,
            GRID_ALIGN_ITEMS: GRID_ALIGN_ITEMS,
            FLEX_DIRECTIONS: FLEX_DIRECTIONS,
            FLEX_WRAPS: FLEX_WRAPS,
            SPACING_STEPS: SPACING_STEPS,
            generateSpacingScale: generateSpacingScale,
            spacingTokenValue: spacingTokenValue,
            cssVariablesForSpacing: cssVariablesForSpacing,
            tailwindSpacing: tailwindSpacing,
            SCREEN_SIZES: SCREEN_SIZES,
            SOCIAL_SIZES: SOCIAL_SIZES,
            ASPECT_RATIOS: ASPECT_RATIOS,
            gcd: gcd,
            aspectRatioLabel: aspectRatioLabel,
            orientationOf: orientationOf,
            ratioDecimal: ratioDecimal,
            ratioPercent: ratioPercent,
            ratioDisplay: ratioDisplay,
            searchReference: searchReference,
            normalizeUrl: normalizeUrl,
            frameDimensions: frameDimensions,
            mockDesignHtml: mockDesignHtml
        }
    };
})();
