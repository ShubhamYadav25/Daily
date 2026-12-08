/*
 * Daily. — Assets & Images
 * ------------------------------------------------------------------
 * SVG optimizer & editor (shrink, strip metadata, recolour) ·
 * image compressor/converter (PNG/JPEG/WebP/AVIF with before/
 * after slider) · background remover (instant edge flood-fill,
 * or in-browser AI subject cutout — nothing is uploaded) ·
 * icon search across Lucide, Heroicons and Phosphor ·
 * favicon & app-icon generator with manifest snippet ·
 * device mockup generator with PNG export.
 *
 * Loaded as a plain script exposing `window.DailyAssetsTools`.
 * Pure helpers (optimiser, recolour, icon search/transforms,
 * favicon/ICO building blocks, background removal maths, mockup
 * SVG) live in `helpers` for Node unit tests; DOM/canvas work
 * stays in the React panel at the bottom.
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

    function byteLength(text) {
        if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(text)).length;
        return unescape(encodeURIComponent(String(text))).length;
    }

    function escapeXmlAttr(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function parseHexColor(input) {
        var match = String(input == null ? '' : input).trim().toLowerCase()
            .match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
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

    function rgbToHexString(rgb) {
        function part(value) {
            var text = clamp(Math.round(Number(value) || 0), 0, 255).toString(16);
            return text.length < 2 ? '0' + text : text;
        }
        return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b);
    }

    function normalizeHex(input, fallback) {
        var parsed = parseHexColor(input);
        return parsed ? rgbToHexString(parsed) : (fallback || '#000000');
    }

    function countMatches(text, regex) {
        var matches = String(text).match(regex);
        return matches ? matches.length : 0;
    }

    /* ── SVG optimiser & recolour ── */

    function optimizeSvg(input, options) {
        var opts = options || {};
        var precision = clamp(Math.round(finiteOr(opts.precision, 2)), 0, 6);
        var text = String(input == null ? '' : input);
        var beforeBytes = byteLength(text);
        var removed = { comments: 0, metadata: 0, editorAttributes: 0 };

        if (opts.removeComments !== false) {
            removed.comments = countMatches(text, /<!--[\s\S]*?-->/g);
            text = text.replace(/<!--[\s\S]*?-->/g, '');
        }
        if (opts.removeMetadata !== false) {
            removed.metadata += countMatches(text, /<\?xml[\s\S]*?\?>/g);
            text = text.replace(/^\s*<\?xml[\s\S]*?\?>\s*/, '');
            removed.metadata += countMatches(text, /<metadata[\s\S]*?<\/metadata>/gi);
            text = text.replace(/<metadata[\s\S]*?<\/metadata>/gi, '');
            removed.metadata += countMatches(text, /<(title|desc)[\s\S]*?<\/\1>/gi);
            text = text.replace(/<(title|desc)[\s\S]*?<\/\1>/gi, '');
        }
        if (opts.removeEditorAttrs !== false) {
            var editorAttr = /\s(?:xmlns:(?:sodipodi|inkscape|sketch|figma|dc|cc|rdf)|(?:sodipodi|inkscape|sketch|figma):[\w-]+|data-(?:name|editor|element-id))="[^"]*"/g;
            removed.editorAttributes = countMatches(text, editorAttr);
            text = text.replace(editorAttr, '');
        }
        /* Round decimal numbers (path data, viewBox, …). Hex colours
           have no decimal point, so they are untouched. */
        text = text.replace(/-?\d+\.\d+/g, function (token) {
            return String(parseFloat(parseFloat(token).toFixed(precision)));
        });
        text = text.replace(/>\s+</g, '><').trim();
        text = text.replace(/\s+\/>/g, '/>');
        var afterBytes = byteLength(text);
        return {
            svg: text,
            beforeBytes: beforeBytes,
            afterBytes: afterBytes,
            savedBytes: beforeBytes - afterBytes,
            savedPercent: beforeBytes > 0 ? roundTo((1 - afterBytes / beforeBytes) * 100, 1) : 0,
            removed: removed
        };
    }

    function extractSvgColors(input) {
        var text = String(input == null ? '' : input);
        var colors = [];
        function add(color) {
            if (colors.indexOf(color) < 0) colors.push(color);
        }
        var hexPattern = /#([0-9a-f]{6}|[0-9a-f]{3})\b/gi;
        var match;
        while ((match = hexPattern.exec(text)) !== null) {
            var digits = match[1].toLowerCase();
            if (digits.length === 3) digits = digits[0] + digits[0] + digits[1] + digits[1] + digits[2] + digits[2];
            add('#' + digits);
        }
        var rgbPattern = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi;
        while ((match = rgbPattern.exec(text)) !== null) {
            add(rgbToHexString({ r: match[1], g: match[2], b: match[3] }));
        }
        if (/currentColor/i.test(text)) add('currentColor');
        return colors;
    }

    function recolorSvg(input, toColor) {
        var target = normalizeHex(toColor, '#000000');
        var text = String(input == null ? '' : input);
        text = text.replace(/rgba?\([^)]*\)/gi, target);
        text = text.replace(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi, target);
        text = text.replace(/currentColor/gi, target);
        return text;
    }

    function svgDataUri(svg) {
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(String(svg));
    }

    function encodeSvgDataUri(svg) {
        return 'url("data:image/svg+xml,' + encodeURIComponent(String(svg)).replace(/'/g, '%27') + '")';
    }

    /* ── Image compression metadata ── */

    function formatBytes(bytes) {
        var value = Math.max(0, Number(bytes) || 0);
        if (value < 1024) return Math.round(value) + ' B';
        if (value < 1024 * 1024) return formatNumber(roundTo(value / 1024, 1)) + ' KB';
        return formatNumber(roundTo(value / (1024 * 1024), 1)) + ' MB';
    }

    function mimeForFormat(format) {
        var map = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
        return map[String(format || '').toLowerCase()] || 'image/png';
    }

    function extensionForFormat(format) {
        var normalized = String(format || 'png').toLowerCase();
        return normalized === 'jpeg' ? 'jpg' : normalized;
    }

    function outputFileName(name, format) {
        var base = String(name == null ? 'image' : name).replace(/\.[^.]+$/, '') || 'image';
        return base + '.' + extensionForFormat(format);
    }

    function savingsPercent(before, after) {
        var b = Number(before) || 0;
        return b > 0 ? roundTo((1 - (Number(after) || 0) / b) * 100, 1) : 0;
    }

    /* ── Background removal (edge flood-fill) ── */

    function sampleEdgeColor(data, width, height) {
        var sums = { r: 0, g: 0, b: 0 };
        var count = 0;
        var patches = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]];
        patches.forEach(function (corner) {
            for (var dy = -2; dy <= 2; dy += 1) {
                for (var dx = -2; dx <= 2; dx += 1) {
                    var x = clamp(corner[0] + dx, 0, width - 1);
                    var y = clamp(corner[1] + dy, 0, height - 1);
                    var index = (y * width + x) * 4;
                    if (data[index + 3] < 128) continue;
                    sums.r += data[index]; sums.g += data[index + 1]; sums.b += data[index + 2];
                    count += 1;
                }
            }
        });
        if (!count) return { r: 255, g: 255, b: 255 };
        return {
            r: Math.round(sums.r / count),
            g: Math.round(sums.g / count),
            b: Math.round(sums.b / count)
        };
    }

    function colorDistance(data, index, color) {
        var dr = data[index] - color.r;
        var dg = data[index + 1] - color.g;
        var db = data[index + 2] - color.b;
        return Math.sqrt(dr * dr + dg * dg + db * db);
    }

    function removeBackground(data, width, height, tolerance) {
        var w = Math.max(0, Math.round(Number(width) || 0));
        var h = Math.max(0, Math.round(Number(height) || 0));
        var output = new Uint8ClampedArray(data);
        if (!w || !h || output.length < w * h * 4) {
            return { data: output, width: w, height: h, background: { r: 255, g: 255, b: 255 } };
        }
        var tol = clamp(finiteOr(tolerance, 42), 0, 441);
        var background = sampleEdgeColor(output, w, h);
        var visited = new Uint8Array(w * h);
        var queue = new Int32Array(w * h);
        var head = 0;
        var tail = 0;
        function seed(x, y) {
            var idx = y * w + x;
            if (visited[idx]) return;
            var byteIndex = idx * 4;
            if (output[byteIndex + 3] >= 128 && colorDistance(output, byteIndex, background) > tol) return;
            visited[idx] = 1;
            if (output[byteIndex + 3] >= 128) output[byteIndex + 3] = 0;
            queue[tail] = idx; tail += 1;
        }
        var x, y;
        for (x = 0; x < w; x += 1) { seed(x, 0); seed(x, h - 1); }
        for (y = 1; y < h - 1; y += 1) { seed(0, y); seed(w - 1, y); }
        var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        while (head < tail) {
            var current = queue[head]; head += 1;
            var cx = current % w;
            var cy = Math.floor(current / w);
            for (var d = 0; d < 4; d += 1) {
                var nx = cx + dirs[d][0];
                var ny = cy + dirs[d][1];
                if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                seed(nx, ny);
            }
        }
        /* Feather: soften pixels adjacent to the cut so edges
           anti-alias instead of showing a colour fringe. */
        var featherRange = Math.max(1, tol * 0.9);
        for (var py = 0; py < h; py += 1) {
            for (var px = 0; px < w; px += 1) {
                var pidx = py * w + px;
                if (visited[pidx]) continue;
                var touches = false;
                for (var dd = 0; dd < 4; dd += 1) {
                    var tx = px + dirs[dd][0];
                    var ty = py + dirs[dd][1];
                    if (tx >= 0 && ty >= 0 && tx < w && ty < h && visited[ty * w + tx]) { touches = true; break; }
                }
                if (!touches) continue;
                var byteIndex = pidx * 4;
                var dist = colorDistance(output, byteIndex, background);
                if (dist < tol * 1.9) {
                    var factor = dist <= tol ? 0 : clamp((dist - tol) / featherRange, 0, 1);
                    output[byteIndex + 3] = Math.round(output[byteIndex + 3] * factor);
                }
            }
        }
        return { data: output, width: w, height: h, background: background };
    }

    /* ── Icons ── */

    var ICON_SET_ORDER = ['lucide', 'heroicons', 'phosphor'];

    function prettyIconLabel(slug) {
        return String(slug == null ? '' : slug)
            .split(/[-_\s]+/).filter(Boolean)
            .map(function (word) { return word.charAt(0).toUpperCase() + word.slice(1); })
            .join(' ');
    }

    function lucideSlug(pascalName) {
        return String(pascalName == null ? '' : pascalName)
            .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
            .replace(/([A-Za-z])([0-9])/g, '$1-$2')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
            .toLowerCase();
    }

    function parseRemoteIconFiles(files, options) {
        var opts = options || {};
        var prefix = String(opts.prefix || '').replace(/^\/+/, '');
        var seen = {};
        var results = [];
        (Array.isArray(files) ? files : []).forEach(function (file) {
            var path = typeof file === 'string' ? file : String((file && file.name) || '');
            var normalized = path.replace(/^\/+/, '');
            if (normalized.indexOf(prefix) !== 0 || !/\.svg$/i.test(normalized)) return;
            var slug = normalized.slice(prefix.length).replace(/\.svg$/i, '');
            if (!slug || slug.indexOf('/') >= 0 || seen[slug]) return;
            seen[slug] = 1;
            results.push({
                set: opts.set || 'remote',
                name: slug,
                label: prettyIconLabel(slug),
                url: String(opts.urlBase || '') + slug + '.svg'
            });
        });
        results.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
        return results;
    }

    function searchIcons(index, query, setFilter) {
        var tokens = String(query == null ? '' : query).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        var wanted = String(setFilter == null ? 'all' : setFilter).toLowerCase();
        return (Array.isArray(index) ? index : [])
            .filter(function (entry) {
                if (!entry) return false;
                if (wanted !== 'all' && String(entry.set).toLowerCase() !== wanted) return false;
                if (!tokens.length) return true;
                var haystack = [entry.name, entry.label, entry.set, entry.keywords || '']
                    .join(' ').toLowerCase();
                return tokens.every(function (token) { return haystack.indexOf(token) >= 0; });
            })
            .slice()
            .sort(function (a, b) {
                var orderDiff = ICON_SET_ORDER.indexOf(a.set) - ICON_SET_ORDER.indexOf(b.set);
                if (orderDiff !== 0) return orderDiff;
                return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
            });
    }

    function escapeAttrValue(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    }

    function svgNodeToString(node) {
        if (!Array.isArray(node) || !node[0]) return '';
        var tag = String(node[0]);
        var attrs = node[1] || {};
        var children = Array.isArray(node[2]) ? node[2] : [];
        var attrText = Object.keys(attrs).map(function (key) {
            return ' ' + key + '="' + escapeAttrValue(attrs[key]) + '"';
        }).join('');
        if (!children.length) return '<' + tag + attrText + '/>';
        return '<' + tag + attrText + '>' + children.map(svgNodeToString).join('') + '</' + tag + '>';
    }

    function applyIconColor(svg, color, size, strokeWidth) {
        var target = normalizeHex(color, '#17202b');
        var text = String(svg == null ? '' : svg).replace(/currentColor/gi, target);
        text = text.replace(/<svg([^>]*)>/i, function (whole, attrs) {
            var next = attrs;
            if (/\bwidth="[^"]*"/.test(next)) next = next.replace(/\bwidth="[^"]*"/, 'width="' + size + '"');
            else next += ' width="' + size + '"';
            if (/\bheight="[^"]*"/.test(next)) next = next.replace(/\bheight="[^"]*"/, 'height="' + size + '"');
            else next += ' height="' + size + '"';
            if (strokeWidth != null && Number.isFinite(Number(strokeWidth))) {
                if (/\bstroke-width="[^"]*"/.test(next)) {
                    next = next.replace(/\bstroke-width="[^"]*"/, 'stroke-width="' + formatNumber(strokeWidth) + '"');
                } else if (/\bstroke=/.test(next)) {
                    next += ' stroke-width="' + formatNumber(strokeWidth) + '"';
                }
            }
            return '<svg' + next + '>';
        });
        return text;
    }

    function lucideSvgString(node, config) {
        var cfg = config || {};
        var size = intInRange(cfg.size, 24, 1, 512);
        var color = normalizeHex(cfg.color, '#17202b');
        var strokeWidth = cfg.strokeWidth == null ? 2 : finiteOr(cfg.strokeWidth, 2);
        var children = Array.isArray(node) && Array.isArray(node[2]) ? node[2] : [];
        var inner = children.map(svgNodeToString).join('');
        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size +
            '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + formatNumber(strokeWidth) +
            '" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
        return applyIconColor(svg, color, size, strokeWidth);
    }

    var JSX_ATTR_MAP = {
        'stroke-width': 'strokeWidth',
        'stroke-linecap': 'strokeLinecap',
        'stroke-linejoin': 'strokeLinejoin',
        'stroke-dasharray': 'strokeDasharray',
        'stroke-dashoffset': 'strokeDashoffset',
        'stroke-miterlimit': 'strokeMiterlimit',
        'stroke-opacity': 'strokeOpacity',
        'fill-rule': 'fillRule',
        'fill-opacity': 'fillOpacity',
        'clip-rule': 'clipRule',
        'stop-color': 'stopColor',
        'stop-opacity': 'stopOpacity',
        'class': 'className',
        'xlink:href': 'href'
    };

    function reactAttrName(name) {
        return JSX_ATTR_MAP[name] || name;
    }

    function svgToReact(svg, componentName) {
        var text = String(svg == null ? '' : svg).replace(/<!--[\s\S]*?-->/g, '');
        var rootMatch = text.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
        if (!rootMatch) return '';
        var rootAttrs = [];
        var attrPattern = /([^\s=\/>"']+)\s*=\s*"([^"]*)"|([^\s=\/>"']+)\s*=\s*'([^']*)'/g;
        var attrMatch;
        while ((attrMatch = attrPattern.exec(rootMatch[1])) !== null) {
            var attrName = attrMatch[1] || attrMatch[3];
            var attrValue = attrMatch[2] != null ? attrMatch[2] : attrMatch[4];
            if (attrName === 'xmlns' || attrName === 'xmlns:xlink') continue;
            rootAttrs.push(reactAttrName(attrName) + '="' + attrValue + '"');
        }
        var inner = rootMatch[2].trim();
        Object.keys(JSX_ATTR_MAP).forEach(function (from) {
            var to = JSX_ATTR_MAP[from];
            inner = inner.replace(new RegExp('\\s' + from.replace(':', '\\:') + '=', 'g'), ' ' + to + '=');
        });
        var guard = 0;
        var selfClosePattern = /<([a-zA-Z][\w:-]*)([^<>]*?)><\/\1>/g;
        while (selfClosePattern.test(inner) && guard < 20) {
            inner = inner.replace(selfClosePattern, '<$1$2 />');
            selfClosePattern.lastIndex = 0;
            guard += 1;
        }
        var words = String(componentName == null ? '' : componentName).split(/[^a-zA-Z0-9]+/).filter(Boolean)
            .map(function (word) { return word.charAt(0).toUpperCase() + word.slice(1); });
        var name = words.join('') || 'Icon';
        if (/^\d/.test(name)) name = 'Icon' + name;
        if (name.slice(-4) !== 'Icon') name += 'Icon';
        var propsText = (rootAttrs.length ? ' ' + rootAttrs.join(' ') : '') + ' {...props}';
        if (!inner) return 'export function ' + name + '(props) {\n  return <svg' + propsText + ' />;\n}';
        return 'export function ' + name + '(props) {\n  return (\n    <svg' + propsText + '>\n      ' +
            inner.replace(/\n/g, '\n      ') + '\n    </svg>\n  );\n}';
    }

    /* ── Favicon generation ── */

    var FAVICON_SIZES = [
        { file: 'favicon-16x16.png', size: 16, kind: 'favicon' },
        { file: 'favicon-32x32.png', size: 32, kind: 'favicon' },
        { file: 'favicon.ico', size: 48, kind: 'ico', displaySize: 48 },
        { file: 'apple-touch-icon.png', size: 180, kind: 'apple' },
        { file: 'android-chrome-192x192.png', size: 192, kind: 'android' },
        { file: 'android-chrome-512x512.png', size: 512, kind: 'android' },
        { file: 'maskable-icon-512x512.png', size: 512, kind: 'maskable', maskable: true }
    ];

    function buildIco(entries) {
        var list = (Array.isArray(entries) ? entries : []).filter(function (entry) {
            return entry && entry.data && entry.data.length;
        }).slice().sort(function (a, b) { return a.size - b.size; });
        var headerSize = 6 + list.length * 16;
        var total = headerSize + list.reduce(function (sum, entry) { return sum + entry.data.length + 0; }, 0);
        var output = new Uint8Array(total);
        var view = new DataView(output.buffer);
        view.setUint16(0, 0, true);
        view.setUint16(2, 1, true);
        view.setUint16(4, list.length, true);
        var offset = headerSize;
        list.forEach(function (entry, index) {
            var entryOffset = 6 + index * 16;
            var sizeByte = entry.size >= 256 ? 0 : entry.size;
            output[entryOffset] = sizeByte;
            output[entryOffset + 1] = sizeByte;
            output[entryOffset + 2] = 0;
            output[entryOffset + 3] = 0;
            view.setUint16(entryOffset + 4, 1, true);
            view.setUint16(entryOffset + 6, 32, true);
            view.setUint32(entryOffset + 8, entry.data.length, true);
            view.setUint32(entryOffset + 12, offset, true);
            output.set(entry.data, offset);
            offset += entry.data.length;
        });
        return output;
    }

    function manifestSnippet(appName) {
        var manifest = {
            name: String(appName == null ? '' : appName).trim() || 'Daily',
            short_name: String(appName == null ? '' : appName).trim() || 'Daily',
            icons: [
                { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
                { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
                { src: '/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
            ],
            display: 'standalone'
        };
        return JSON.stringify(manifest, null, 2);
    }

    function faviconHtmlSnippet() {
        return [
            '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
            '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
            '<link rel="shortcut icon" href="/favicon.ico">',
            '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
            '<link rel="manifest" href="/manifest.json">'
        ].join('\n');
    }

    /* ── Device mockups ── */

    var MOCKUP_WIDTH = 900;
    var MOCKUP_HEIGHT = 700;

    function buildMockupSvg(config) {
        var cfg = config || {};
        var frame = pickWhitelisted(cfg.frame, ['phone', 'laptop', 'browser'], 'phone');
        var from = normalizeHex(cfg.backgroundFrom, '#4f8ef7');
        var to = normalizeHex(cfg.backgroundTo, '#a78bfa');
        var href = escapeXmlAttr(cfg.imageHref || '');
        var screen;
        var body = '';
        var before = '';
        var after = '';
        if (frame === 'laptop') {
            screen = { x: 177, y: 107, w: 546, h: 361, rx: 8 };
            before =
                '<rect class="mockup-laptop-lid" x="165" y="95" width="570" height="385" rx="16" fill="#171b22"/>';
            after =
                '<circle class="mockup-camera" cx="450" cy="101" r="3" fill="#3a4152"/>' +
                '<polygon class="mockup-laptop-base" points="110,505 790,505 835,555 65,555" fill="#232832"/>' +
                '<rect class="mockup-laptop-notch" x="418" y="503" width="64" height="9" rx="4" fill="#11151c"/>';
        } else if (frame === 'browser') {
            screen = { x: 65, y: 131, w: 770, h: 484, rx: 0 };
            body =
                '<g clip-path="url(#screenClip)">' +
                '<rect class="mockup-browser-window" x="65" y="85" width="770" height="530" rx="16" fill="#202634"/>' +
                '<rect class="mockup-screen" x="65" y="131" width="770" height="484" fill="#d7dee9"/>' +
                (href ? '<image href="' + href + '" x="65" y="131" width="770" height="484" preserveAspectRatio="xMidYMid slice"/>' : '') +
                '<rect class="mockup-browser-bar" x="65" y="85" width="770" height="46" fill="#2a2f3a"/>' +
                '<circle cx="92" cy="108" r="7" fill="#ff5f57"/>' +
                '<circle cx="116" cy="108" r="7" fill="#febc2e"/>' +
                '<circle cx="140" cy="108" r="7" fill="#28c840"/>' +
                '<rect class="mockup-browser-url" x="175" y="94" width="430" height="28" rx="14" fill="#2d3446"/>' +
                '<text x="192" y="112" font-family="Arial, sans-serif" font-size="13" fill="#9aa4b5">example.com</text>' +
                '</g>';
            return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 700" width="900" height="700">' +
                '<defs><linearGradient id="mockBg" x1="0" y1="0" x2="1" y2="1">' +
                '<stop offset="0" stop-color="' + from + '"/><stop offset="1" stop-color="' + to + '"/></linearGradient>' +
                '<clipPath id="screenClip"><rect x="65" y="85" width="770" height="530" rx="16"/></clipPath></defs>' +
                '<rect width="900" height="700" fill="url(#mockBg)"/>' + body + '</svg>';
        } else {
            screen = { x: 317, y: 67, w: 266, h: 566, rx: 36 };
            before =
                '<rect class="mockup-phone-side" x="595" y="150" width="4" height="70" rx="2" fill="#2a2f38"/>' +
                '<rect class="mockup-phone-side" x="301" y="170" width="4" height="52" rx="2" fill="#2a2f38"/>' +
                '<rect class="mockup-phone-body" x="305" y="55" width="290" height="590" rx="46" fill="#101318"/>';
            after =
                '<rect class="mockup-dynamic-island" x="415" y="79" width="70" height="18" rx="9" fill="#101318"/>';
        }
        var imageElement = href
            ? '<image href="' + href + '" x="' + screen.x + '" y="' + screen.y +
              '" width="' + screen.w + '" height="' + screen.h +
              '" preserveAspectRatio="xMidYMid slice" clip-path="url(#screenClip)"/>'
            : '';
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 700" width="900" height="700">' +
            '<defs><linearGradient id="mockBg" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="' + from + '"/><stop offset="1" stop-color="' + to + '"/></linearGradient>' +
            '<clipPath id="screenClip"><rect x="' + screen.x + '" y="' + screen.y +
            '" width="' + screen.w + '" height="' + screen.h + '" rx="' + screen.rx + '"/></clipPath></defs>' +
            '<rect width="900" height="700" fill="url(#mockBg)"/>' +
            before +
            '<rect class="mockup-screen" x="' + screen.x + '" y="' + screen.y + '" width="' + screen.w +
            '" height="' + screen.h + '" rx="' + screen.rx + '" fill="#d7dee9"/>' +
            imageElement +
            after +
            '</svg>';
    }

    /* ══════════════════════════════════════════════════════════
       BROWSER UTILITIES (DOM / canvas only)
       ══════════════════════════════════════════════════════════ */

    function loadImageElement(file) {
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(file);
            var img = new Image();
            img.onload = function () {
                resolve({
                    img: img, url: url, name: file.name, size: file.size,
                    width: img.naturalWidth, height: img.naturalHeight
                });
            };
            img.onerror = function () {
                URL.revokeObjectURL(url);
                reject(new Error('Could not load that image'));
            };
            img.src = url;
        });
    }

    function canvasToBlob(canvas, type, quality) {
        return new Promise(function (resolve) {
            canvas.toBlob(function (blob) { resolve(blob); }, type, quality);
        });
    }

    function canvasToDataUrl(canvas, type, quality) {
        return canvas.toDataURL(type, quality);
    }

    function drawCoverSquare(ctx, img, size, paddingRatio) {
        var pad = paddingRatio ? size * paddingRatio : 0;
        var drawSize = size - pad * 2;
        var side = Math.min(img.naturalWidth, img.naturalHeight);
        var sx = (img.naturalWidth - side) / 2;
        var sy = (img.naturalHeight - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, pad, pad, drawSize, drawSize);
    }

    var iconTextCache = new Map();
    function fetchIconSvgText(url) {
        if (!iconTextCache.has(url)) {
            var promise = fetch(url).then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.text();
            }).catch(function (error) {
                iconTextCache.delete(url);
                throw error;
            });
            iconTextCache.set(url, promise);
        }
        return iconTextCache.get(url);
    }

    function buildLucideIndex() {
        if (typeof window === 'undefined' || !window.lucide || !window.lucide.icons) return [];
        return Object.keys(window.lucide.icons).map(function (key) {
            var slug = lucideSlug(key);
            return {
                set: 'lucide', name: slug, label: prettyIconLabel(slug),
                pascal: key, node: window.lucide.icons[key]
            };
        }).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    }

    var SAMPLE_SVG = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!-- Exported from a design tool -->',
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#17202b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" inkscape:label="arrow" data-name="arrow-right">',
        '<metadata>Created with an editor</metadata>',
        '<path d="M5 12h14.0000"/><path d="m12 5 7 7-7 7"/>',
        '</svg>'
    ].join('\n');

    /* ══════════════════════════════════════════════════════════
       REACT PANEL
       ══════════════════════════════════════════════════════════ */

    var TABS = [
        { id: 'svg', label: 'SVG optimizer' },
        { id: 'compress', label: 'Compress' },
        { id: 'background', label: 'Background' },
        { id: 'icons', label: 'Icons' },
        { id: 'favicon', label: 'Favicon' },
        { id: 'mockups', label: 'Mockups' }
    ];

    var IMAGE_FORMATS = [
        { id: 'png', label: 'PNG' },
        { id: 'jpeg', label: 'JPG' },
        { id: 'webp', label: 'WebP' },
        { id: 'avif', label: 'AVIF' }
    ];

    function Segmented(props) {
        return h('div', {
            className: 'at-seg', role: 'group', 'aria-label': props.label || ''
        }, props.options.map(function (option) {
            var active = props.value === option.id;
            return h('button', {
                key: option.id, type: 'button', className: 'at-seg-btn' + (active ? ' active' : ''),
                'aria-pressed': active, title: option.hint || option.label,
                onClick: function () { props.onChange(option.id); }
            }, option.label);
        }));
    }

    function SliderRow(props) {
        return h('div', { className: 'at-slider-row' },
            h('span', { className: 'at-slider-label' }, props.label),
            h('input', {
                type: 'range', className: 'at-range', min: props.min, max: props.max,
                step: props.step || 1, value: props.value,
                onChange: function (event) { props.onChange(Number(event.target.value)); },
                'aria-label': props.label
            }),
            h('span', { className: 'at-slider-value' },
                props.format ? props.format(props.value) : String(Math.round(props.value)))
        );
    }

    function ColorRow(props) {
        return h('div', { className: 'at-color-row' },
            h('span', { className: 'at-slider-label' }, props.label),
            h('input', {
                type: 'color', className: 'at-picker', value: props.value,
                onChange: function (event) { props.onChange(event.target.value); },
                'aria-label': props.label + ' colour picker'
            }),
            h('code', { className: 'at-hex' }, props.value)
        );
    }

    function DropZone(props) {
        var useState = React.useState, useRef = React.useRef;
        var dragPair = useState(false);
        var dragOver = dragPair[0], setDragOver = dragPair[1];
        var inputRef = useRef(null);
        return h('div', {
            className: 'at-dropzone' + (dragOver ? ' at-drop-active' : ''),
            tabIndex: 0, role: 'button',
            'aria-label': props.label,
            onClick: function () { if (inputRef.current) inputRef.current.click(); },
            onKeyDown: function (e) {
                if ((e.key === 'Enter' || e.key === ' ') && inputRef.current) {
                    e.preventDefault(); inputRef.current.click();
                }
            },
            onDragOver: function (e) { e.preventDefault(); setDragOver(true); },
            onDragLeave: function (e) { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); },
            onDrop: function (e) {
                e.preventDefault(); setDragOver(false);
                if (e.dataTransfer.files && e.dataTransfer.files[0]) props.onFile(e.dataTransfer.files[0]);
            }
        },
            h('div', null, props.label),
            h('div', { className: 'at-hint' }, props.hint || ''),
            h('input', {
                ref: inputRef, type: 'file', accept: props.accept || 'image/*', hidden: true,
                'aria-label': props.label,
                onChange: function (e) {
                    if (e.target.files && e.target.files[0]) props.onFile(e.target.files[0]);
                    e.target.value = '';
                }
            })
        );
    }

    function IconPreview(props) {
        var useState = React.useState, useEffect = React.useEffect;
        var entry = props.entry;
        var pair = useState(entry.set === 'lucide' ? '' : null);
        var remoteSvg = pair[0], setRemoteSvg = pair[1];
        useEffect(function () {
            if (entry.set === 'lucide') return undefined;
            var cancelled = false;
            fetchIconSvgText(entry.url).then(function (text) {
                if (!cancelled) setRemoteSvg(text);
            }, function () {
                if (!cancelled) setRemoteSvg('');
            });
            return function () { cancelled = true; };
        }, [entry.url, entry.set]);
        var svg = null;
        if (entry.set === 'lucide') {
            svg = lucideSvgString(entry.node, {
                size: props.size, color: props.color, strokeWidth: props.strokeWidth
            });
        } else if (remoteSvg) {
            svg = applyIconColor(remoteSvg, props.color, props.size, null);
        }
        if (!svg) {
            return h('span', { className: 'at-hint at-icon-tile-fallback' }, '…');
        }
        return h('img', {
            src: svgDataUri(svg), alt: entry.label, draggable: false,
            style: { width: props.size + 'px', height: props.size + 'px' }
        });
    }

    function AssetsTools(props) {
        var Panel = props.Panel, Icon = props.Icon, onClose = props.onClose;
        var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo;

        var tabPair = useState('svg'); var tab = tabPair[0], setTab = tabPair[1];
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'assets') return;
                if (TABS.some(function (t) { return t.id === detail.tab; })) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var svgInPair = useState(SAMPLE_SVG); var svgInput = svgInPair[0], setSvgInput = svgInPair[1];
        var svgCommentsPair = useState(true); var optComments = svgCommentsPair[0], setOptComments = svgCommentsPair[1];
        var svgMetaPair = useState(true); var optMetadata = svgMetaPair[0], setOptMetadata = svgMetaPair[1];
        var svgEditorPair = useState(true); var optEditor = svgEditorPair[0], setOptEditor = svgEditorPair[1];
        var svgPrecisionPair = useState(2); var optPrecision = svgPrecisionPair[0], setOptPrecision = svgPrecisionPair[1];
        var svgRecolorPair = useState('#f76f6f'); var recolorColor = svgRecolorPair[0], setRecolorColor = svgRecolorPair[1];
        var svgSizePair = useState(180); var svgPreviewSize = svgSizePair[0], setSvgPreviewSize = svgSizePair[1];
        var compImagePair = useState(null); var compImage = compImagePair[0], setCompImage = compImagePair[1];
        var compFormatPair = useState('webp'); var compFormat = compFormatPair[0], setCompFormat = compFormatPair[1];
        var compQualityPair = useState(80); var compQuality = compQualityPair[0], setCompQuality = compQualityPair[1];
        var compScalePair = useState(100); var compScale = compScalePair[0], setCompScale = compScalePair[1];
        var compResultPair = useState(null); var compResult = compResultPair[0], setCompResult = compResultPair[1];
        var compPosPair = useState(50); var compPos = compPosPair[0], setCompPos = compPosPair[1];
        var bgImagePair = useState(null); var bgImage = bgImagePair[0], setBgImage = bgImagePair[1];
        var bgTolPair = useState(42); var bgTolerance = bgTolPair[0], setBgTolerance = bgTolPair[1];
        var bgResultPair = useState(null); var bgResult = bgResultPair[0], setBgResult = bgResultPair[1];
        var bgViewPair = useState('result'); var bgView = bgViewPair[0], setBgView = bgViewPair[1];
        var bgEnginePair = useState('instant'); var bgEngine = bgEnginePair[0], setBgEngine = bgEnginePair[1];
        var bgBusyPair = useState(false); var bgBusy = bgBusyPair[0], setBgBusy = bgBusyPair[1];
        var bgProgressPair = useState(''); var bgProgress = bgProgressPair[0], setBgProgress = bgProgressPair[1];
        var iconQueryPair = useState(''); var iconQuery = iconQueryPair[0], setIconQuery = iconQueryPair[1];
        var iconSetPair = useState('all'); var iconSet = iconSetPair[0], setIconSet = iconSetPair[1];
        var iconColorPair = useState('#17202b'); var iconColor = iconColorPair[0], setIconColor = iconColorPair[1];
        var iconSizePair = useState(24); var iconSize = iconSizePair[0], setIconSize = iconSizePair[1];
        var iconStrokePair = useState(2); var iconStroke = iconStrokePair[0], setIconStroke = iconStrokePair[1];
        var selectedIconPair = useState(null); var selectedIcon = selectedIconPair[0], setSelectedIcon = selectedIconPair[1];
        var remoteIconsPair = useState([]); var remoteIcons = remoteIconsPair[0], setRemoteIcons = remoteIconsPair[1];
        var iconsReadyPair = useState(false); var iconsReady = iconsReadyPair[0], setIconsReady = iconsReadyPair[1];
        var favImagePair = useState(null); var favImage = favImagePair[0], setFavImage = favImagePair[1];
        var favNamePair = useState('Daily'); var favName = favNamePair[0], setFavName = favNamePair[1];
        var favOutputsPair = useState([]); var favOutputs = favOutputsPair[0], setFavOutputs = favOutputsPair[1];
        var mockFramePair = useState('phone'); var mockFrame = mockFramePair[0], setMockFrame = mockFramePair[1];
        var mockImagePair = useState(null); var mockImage = mockImagePair[0], setMockImage = mockImagePair[1];
        var mockNamePair = useState(''); var mockImageName = mockNamePair[0], setMockImageName = mockNamePair[1];
        var mockFromPair = useState('#4f8ef7'); var mockBgFrom = mockFromPair[0], setMockBgFrom = mockFromPair[1];
        var mockToPair = useState('#a78bfa'); var mockBgTo = mockToPair[0], setMockBgTo = mockToPair[1];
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

        function downloadBlob(blob, filename) {
            var url = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        }

        function downloadText(text, filename, type) {
            downloadBlob(new Blob([text], { type: type || 'text/plain;charset=utf-8' }), filename);
        }

        function handleImageFile(file, onLoaded, previous) {
            if (!file) return;
            if (!String(file.type || '').startsWith('image/')) {
                notify('Please choose an image file');
                return;
            }
            if (previous && previous.url) URL.revokeObjectURL(previous.url);
            loadImageElement(file).then(onLoaded, function () { notify('Could not load that image'); });
        }

        /* ── SVG tab ── */
        var optimized = optimizeSvg(svgInput, {
            removeComments: optComments, removeMetadata: optMetadata,
            removeEditorAttrs: optEditor, precision: optPrecision
        });
        var detectedColors = extractSvgColors(optimized.svg);

        function renderSvgTab() {
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'SVG optimizer & editor'),
                h('p', { className: 'at-hint' },
                    'Paste or load an SVG to strip comments, metadata and editor attributes, round precise numbers, and recolour icons. Everything runs locally.'),
                h(DropZone, {
                    label: 'Load an .svg file',
                    hint: 'or paste SVG below',
                    accept: '.svg,image/svg+xml',
                    onFile: function (file) {
                        file.text().then(function (text) {
                            setSvgInput(text);
                            notify('SVG loaded ✓');
                        }, function () { notify('Could not read that file'); });
                    }
                }),
                h('textarea', {
                    className: 'finput at-svg-input', value: svgInput, rows: 7, spellCheck: false,
                    onChange: function (e) { setSvgInput(e.target.value); },
                    'aria-label': 'SVG source'
                }),
                h('div', { className: 'at-controls-grid' },
                    h('div', null,
                        h('div', { className: 'at-section-label' }, 'Optimisation'),
                        [
                            ['Remove comments', optComments, setOptComments],
                            ['Remove metadata & titles', optMetadata, setOptMetadata],
                            ['Remove editor attributes', optEditor, setOptEditor]
                        ].map(function (row) {
                            return h('label', { key: row[0], className: 'at-check-row' },
                                h('input', {
                                    type: 'checkbox', checked: row[1],
                                    onChange: function (e) { row[2](e.target.checked); },
                                    'aria-label': row[0]
                                }), ' ' + row[0]
                            );
                        }),
                        h(SliderRow, {
                            label: 'Number precision', value: optPrecision, min: 0, max: 4,
                            onChange: setOptPrecision, format: function (v) { return String(Math.round(v)) + ' dp'; }
                        })
                    ),
                    h('div', null,
                        h('div', { className: 'at-section-label' }, 'Recolour every colour'),
                        h(ColorRow, { label: 'Replacement', value: recolorColor, onChange: setRecolorColor }),
                        h('button', {
                            type: 'button', className: 'btn',
                            disabled: !detectedColors.length,
                            onClick: function () {
                                setSvgInput(recolorSvg(optimized.svg, recolorColor));
                                notify('Recoloured to ' + recolorColor + ' ✓');
                            }
                        }, 'Replace all colours'),
                        detectedColors.length > 0 && h('div', { className: 'at-row at-swatches' },
                            detectedColors.map(function (color) {
                                var isCurrent = color === 'currentColor';
                                return h('button', {
                                    key: color, type: 'button', className: 'at-swatch-chip',
                                    title: 'Recolour ' + color,
                                    'aria-label': 'Recolour ' + color + ' to ' + recolorColor,
                                    onClick: function () {
                                        setSvgInput(optimized.svg.replace(new RegExp(color === 'currentColor' ? 'currentColor' : color.replace('#', '\\#'), 'gi'), recolorColor));
                                        notify(color + ' → ' + recolorColor + ' ✓');
                                    }
                                },
                                    h('span', {
                                        className: 'at-swatch-dot',
                                        style: { background: isCurrent ? 'repeating-linear-gradient(45deg,#888 0 4px,#fff 4px 8px)' : color }
                                    }),
                                    color
                                );
                            })
                        ),
                        h(SliderRow, {
                            label: 'Preview size', value: svgPreviewSize, min: 48, max: 320, step: 4,
                            onChange: setSvgPreviewSize, format: function (v) { return Math.round(v) + 'px'; }
                        })
                    )
                ),
                h('div', { className: 'at-two-col' },
                    h('div', { className: 'at-preview-box' },
                        optimized.svg.trim()
                            ? h('img', {
                                src: svgDataUri(optimized.svg), alt: 'Optimised SVG preview',
                                style: { width: svgPreviewSize + 'px', height: svgPreviewSize + 'px' }
                            })
                            : h('span', { className: 'at-hint' }, 'Nothing to preview yet.')
                    ),
                    h('div', null,
                        h('div', { className: 'at-stats' },
                            h('span', null, 'Before ', h('b', null, formatBytes(optimized.beforeBytes))),
                            h('span', null, 'After ', h('b', null, formatBytes(optimized.afterBytes))),
                            h('span', { className: optimized.savedBytes > 0 ? 'at-save-good' : '' },
                                optimized.savedBytes > 0
                                    ? '−' + formatBytes(optimized.savedBytes) + ' (' + formatNumber(optimized.savedPercent) + '%)'
                                    : 'no saving')
                        ),
                        h('p', { className: 'at-hint' },
                            'Removed: ' + optimized.removed.comments + ' comments · ' +
                            optimized.removed.metadata + ' metadata items · ' +
                            optimized.removed.editorAttributes + ' editor attributes.'),
                        h('pre', { className: 'at-code' }, optimized.svg),
                        h('div', { className: 'at-row' },
                            h('button', {
                                type: 'button', className: 'btn primary', disabled: !optimized.svg.trim(),
                                onClick: function () { copyText(optimized.svg, 'Optimised SVG'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy SVG'),
                            h('button', {
                                type: 'button', className: 'btn', disabled: !optimized.svg.trim(),
                                onClick: function () { downloadText(optimized.svg, 'optimised.svg', 'image/svg+xml'); }
                            }, 'Download .svg'),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { setSvgInput(SAMPLE_SVG); }
                            }, 'Reset sample')
                        )
                    )
                )
            );
        }

        /* ── Compress tab ── */
        useEffect(function () {
            if (!compImage) { setCompResult(null); return undefined; }
            var cancelled = false;
            var createdUrl = null;
            var canvas = document.createElement('canvas');
            var scaleFactor = compScale / 100;
            canvas.width = Math.max(1, Math.round(compImage.width * scaleFactor));
            canvas.height = Math.max(1, Math.round(compImage.height * scaleFactor));
            var ctx = canvas.getContext('2d');
            var mime = mimeForFormat(compFormat);
            if (compFormat === 'jpeg') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.drawImage(compImage.img, 0, 0, canvas.width, canvas.height);
            canvasToBlob(canvas, mime, compFormat === 'png' ? undefined : compQuality / 100).then(function (blob) {
                if (cancelled) return;
                if (!blob || (compFormat === 'avif' && blob.type !== 'image/avif')) {
                    setCompResult(null);
                    return;
                }
                createdUrl = URL.createObjectURL(blob);
                setCompResult({
                    url: createdUrl, blob: blob, size: blob.size, type: blob.type,
                    width: canvas.width, height: canvas.height
                });
            });
            return function () {
                cancelled = true;
                if (createdUrl) URL.revokeObjectURL(createdUrl);
            };
        }, [compImage, compFormat, compQuality, compScale]);

        function renderCompressTab() {
            var result = compResult;
            var failedAvif = compFormat === 'avif' && compImage && !result;
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'Image compressor & converter'),
                h('p', { className: 'at-hint' },
                    'Convert between PNG, JPG, WebP and AVIF and shrink the file — processed locally on a canvas. Drag the slider to compare before and after.'),
                h(DropZone, {
                    label: 'Choose or drop an image',
                    hint: 'PNG, JPG, WebP, AVIF or GIF',
                    onFile: function (file) {
                        handleImageFile(file, function (loaded) {
                            setCompImage(loaded);
                            setCompPos(50);
                        }, compImage);
                    }
                }),
                compImage && h('div', null,
                    h('p', { className: 'at-hint', role: 'status' },
                        compImage.name + ' · ' + compImage.width + '×' + compImage.height + ' · ' + formatBytes(compImage.size)),
                    h(Segmented, {
                        label: 'Output format', options: IMAGE_FORMATS,
                        value: compFormat, onChange: setCompFormat
                    }),
                    h('div', { className: 'at-controls-grid' },
                        h(SliderRow, {
                            label: 'Quality', value: compQuality, min: 5, max: 100,
                            disabled: compFormat === 'png',
                            onChange: setCompQuality, format: function (v) { return Math.round(v) + '%'; }
                        }),
                        h(SliderRow, {
                            label: 'Resize', value: compScale, min: 10, max: 100, step: 5,
                            onChange: setCompScale, format: function (v) { return Math.round(v) + '%'; }
                        })
                    ),
                    compFormat === 'png' && h('p', { className: 'at-hint' }, 'PNG is lossless — quality does not apply; resize still shrinks dimensions.'),
                    failedAvif && h('p', { className: 'at-hint', role: 'alert' },
                        'AVIF encoding is not supported in this browser. Try WebP instead.'),
                    result && h('div', null,
                        h('div', {
                            className: 'at-compare',
                            style: { aspectRatio: compImage.width + ' / ' + compImage.height }
                        },
                            h('img', { src: result.url, alt: 'Compressed preview', className: 'at-compare-img', draggable: false }),
                            h('img', {
                                src: compImage.url, alt: 'Original preview', className: 'at-compare-img at-compare-top',
                                style: { clipPath: 'inset(0 ' + (100 - compPos) + '% 0 0)' }, draggable: false
                            }),
                            h('div', { className: 'at-compare-handle', style: { left: compPos + '%' } },
                                h('span', null, '‹ ›')),
                            h('span', { className: 'at-compare-tag at-tag-left' }, 'Before'),
                            h('span', { className: 'at-compare-tag at-tag-right' }, 'After')
                        ),
                        h(SliderRow, {
                            label: 'Compare', value: compPos, min: 0, max: 100,
                            onChange: setCompPos, format: function (v) { return Math.round(v) + '%'; }
                        }),
                        h('div', { className: 'at-row' },
                            h('span', { className: 'at-stat' },
                                formatBytes(compImage.size) + ' → ', h('b', null, formatBytes(result.size))),
                            h('span', { className: 'at-stat ' + (savingsPercent(compImage.size, result.size) > 0 ? 'at-save-good' : '') },
                                savingsPercent(compImage.size, result.size) > 0
                                    ? '−' + formatNumber(savingsPercent(compImage.size, result.size)) + '%'
                                    : formatNumber(savingsPercent(compImage.size, result.size)) + '%'),
                            h('span', { className: 'at-stat' },
                                result.width + '×' + result.height + ' · ' + extensionForFormat(compFormat).toUpperCase()),
                            h('button', {
                                type: 'button', className: 'btn primary',
                                onClick: function () {
                                    downloadBlob(result.blob, outputFileName(compImage.name, compFormat));
                                }
                            }, 'Download ' + extensionForFormat(compFormat).toUpperCase())
                        )
                    )
                )
            );
        }

        /* ── Background tab ── */
        useEffect(function () {
            if (!bgImage || bgEngine !== 'instant') return undefined;
            var cancelled = false;
            var maxDim = 1600;
            var scaleFactor = Math.min(1, maxDim / Math.max(bgImage.width, bgImage.height));
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bgImage.width * scaleFactor));
            canvas.height = Math.max(1, Math.round(bgImage.height * scaleFactor));
            var ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(bgImage.img, 0, 0, canvas.width, canvas.height);
            var sourceData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            var removed = removeBackground(sourceData.data, canvas.width, canvas.height, bgTolerance);
            ctx.putImageData(new ImageData(removed.data, canvas.width, canvas.height), 0, 0);
            canvasToBlob(canvas, 'image/png').then(function (blob) {
                if (cancelled || !blob) return;
                var url = URL.createObjectURL(blob);
                setBgResult({ url: url, blob: blob, width: canvas.width, height: canvas.height });
            });
            return function () { cancelled = true; };
        }, [bgImage, bgTolerance, bgEngine]);

        function removeWithAi() {
            if (!bgImage || bgBusy) return;
            if (!window.isSecureContext) {
                notify('AI removal requires HTTPS or localhost');
                return;
            }
            setBgBusy(true);
            setBgProgress('Loading model…');
            var maxDim = 1600;
            var scaleFactor = Math.min(1, maxDim / Math.max(bgImage.width, bgImage.height));
            var canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bgImage.width * scaleFactor));
            canvas.height = Math.max(1, Math.round(bgImage.height * scaleFactor));
            var ctx = canvas.getContext('2d');
            ctx.drawImage(bgImage.img, 0, 0, canvas.width, canvas.height);
            canvasToBlob(canvas, 'image/png').then(function (pngBlob) {
                return import('https://esm.sh/@imgly/background-removal@1.7.0?bundle').then(function (library) {
                    return library.removeBackground(pngBlob, {
                        device: 'cpu',
                        model: 'isnet_quint8',
                        progress: function (key, done, total) {
                            if (total) setBgProgress('Downloading model: ' + Math.round(done / total * 100) + '%');
                            else setBgProgress('Loading model: ' + key);
                        }
                    });
                });
            }).then(function (blob) {
                var url = URL.createObjectURL(blob);
                var img = new Image();
                img.onload = function () {
                    setBgResult({ url: url, blob: blob, width: img.naturalWidth, height: img.naturalHeight });
                    setBgView('result');
                    setBgBusy(false);
                    setBgProgress('');
                    notify('Background removed ✓ (processed in your browser)');
                };
                img.onerror = function () { setBgBusy(false); notify('Could not read the AI result'); };
                img.src = url;
            }).catch(function () {
                setBgBusy(false);
                setBgProgress('');
                notify('AI removal failed — check your connection or use Instant mode');
            });
        }

        function renderBackgroundTab() {
            var showingResult = bgView === 'result' && bgResult;
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'Background remover'),
                h('p', { className: 'at-hint' },
                    'Runs entirely in your browser — no upload. Instant mode flood-fills from the edges (best on plain backgrounds); AI mode downloads a subject-segmentation model once and cuts out people and products.'),
                h(DropZone, {
                    label: 'Choose or drop a photo',
                    hint: 'PNG, JPG or WebP',
                    onFile: function (file) {
                        handleImageFile(file, function (loaded) { setBgImage(loaded); }, bgImage);
                    }
                }),
                bgImage && h('div', null,
                    h('p', { className: 'at-hint', role: 'status' },
                        bgImage.name + ' · ' + bgImage.width + '×' + bgImage.height),
                    h(Segmented, {
                        label: 'Removal engine',
                        options: [
                            { id: 'instant', label: 'Instant (uniform bg)' },
                            { id: 'ai', label: 'AI subject cutout' }
                        ],
                        value: bgEngine, onChange: setBgEngine
                    }),
                    bgEngine === 'instant' && h(SliderRow, {
                        label: 'Tolerance', value: bgTolerance, min: 10, max: 140,
                        onChange: setBgTolerance, format: function (v) { return Math.round(v); }
                    }),
                    bgEngine === 'ai' && h('div', { className: 'at-row' },
                        h('button', {
                            type: 'button', className: 'btn primary', disabled: bgBusy,
                            onClick: removeWithAi
                        }, bgBusy ? 'Working…' : 'Remove background (AI)'),
                        bgProgress && h('span', { className: 'at-hint', role: 'status' }, bgProgress)
                    ),
                    h(Segmented, {
                        label: 'Preview',
                        options: [
                            { id: 'result', label: 'Result' },
                            { id: 'original', label: 'Original' }
                        ],
                        value: bgView, onChange: setBgView
                    }),
                    h('div', { className: 'at-bg-preview' },
                        showingResult
                            ? h('img', { src: bgResult.url, alt: 'Background removed result' })
                            : h('img', { src: bgImage.url, alt: 'Original' })
                    ),
                    showingResult && h('button', {
                        type: 'button', className: 'btn primary',
                        onClick: function () { downloadBlob(bgResult.blob, outputFileName(bgImage.name, 'png')); }
                    }, 'Download PNG with transparency'),
                    bgEngine === 'instant' && h('p', { className: 'at-hint' },
                        'Tip: raise tolerance for gradients or shadows on the backdrop; edges get a feathered blend to avoid fringes.')
                )
            );
        }

        /* ── Icons tab ── */
        var lucideIndex = useMemo(function () { return buildLucideIndex(); }, []);
        var allIcons = useMemo(function () { return lucideIndex.concat(remoteIcons); }, [lucideIndex, remoteIcons]);

        useEffect(function () {
            var cancelled = false;
            function loadList(url, prefix, setId, urlBase) {
                return fetch(url).then(function (response) {
                    if (!response.ok) throw new Error('HTTP ' + response.status);
                    return response.json();
                }).then(function (data) {
                    return parseRemoteIconFiles(data && data.files, { prefix: prefix, set: setId, urlBase: urlBase });
                });
            }
            Promise.all([
                loadList('https://data.jsdelivr.com/v1/package/npm/heroicons@2.2.0/flat', '24/outline/', 'heroicons', 'https://cdn.jsdelivr.net/npm/heroicons@2.2.0/24/outline/'),
                loadList('https://data.jsdelivr.com/v1/package/npm/@phosphor-icons/core@2.1.1/flat', 'assets/regular/', 'phosphor', 'https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/regular/')
            ]).then(function (lists) {
                if (!cancelled) {
                    setRemoteIcons(lists[0].concat(lists[1]));
                    setIconsReady(true);
                }
            }, function () {
                if (!cancelled) setIconsReady(true);
            });
            return function () { cancelled = true; };
        }, []);

        function iconSvgForEntry(entry) {
            if (entry.set === 'lucide') {
                return Promise.resolve(lucideSvgString(entry.node, {
                    size: iconSize, color: iconColor, strokeWidth: iconStroke
                }));
            }
            return fetchIconSvgText(entry.url).then(function (text) {
                return applyIconColor(text, iconColor, iconSize, null);
            });
        }

        function copyIcon(format) {
            if (!selectedIcon) return;
            iconSvgForEntry(selectedIcon).then(function (svg) {
                if (format === 'react') {
                    copyText(svgToReact(svg, prettyIconLabel(selectedIcon.name)), 'React component');
                } else {
                    copyText(svg, 'SVG');
                }
            }, function () { notify('Could not load that icon SVG'); });
        }

        function renderIconsTab() {
            var results = searchIcons(allIcons, iconQuery, iconSet).slice(0, 60);
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'Icon library search'),
                h('p', { className: 'at-hint' },
                    'One search across Lucide (built in), Heroicons and Phosphor (loaded from CDN — needs internet once). Click an icon, tune size/colour, copy as SVG or a React component.'),
                h('div', { className: 'at-row' },
                    h('input', {
                        className: 'finput at-search-input', value: iconQuery,
                        onChange: function (e) { setIconQuery(e.target.value); },
                        placeholder: 'Search icons — try “arrow”, “search”, “heart”…', spellCheck: false,
                        'aria-label': 'Search icons'
                    }),
                    h(Segmented, {
                        label: 'Icon set',
                        options: [
                            { id: 'all', label: 'All sets' },
                            { id: 'lucide', label: 'Lucide' },
                            { id: 'heroicons', label: 'Heroicons' },
                            { id: 'phosphor', label: 'Phosphor' }
                        ],
                        value: iconSet, onChange: setIconSet
                    })
                ),
                h('div', { className: 'at-controls-grid' },
                    h(ColorRow, { label: 'Colour', value: iconColor, onChange: setIconColor }),
                    h('div', null,
                        h(SliderRow, {
                            label: 'Size', value: iconSize, min: 16, max: 64,
                            onChange: setIconSize, format: function (v) { return Math.round(v) + 'px'; }
                        }),
                        iconSet !== 'heroicons' && iconSet !== 'phosphor' && h(SliderRow, {
                            label: 'Stroke (Lucide)', value: iconStroke, min: 0.5, max: 4, step: 0.25,
                            onChange: setIconStroke, format: function (v) { return formatNumber(v); }
                        })
                    )
                ),
                h('p', { className: 'at-hint', role: 'status' },
                    results.length + ' shown' +
                    (iconSet === 'all' || iconSet === 'heroicons' || iconSet === 'phosphor'
                        ? (iconsReady ? '' : ' · loading Heroicons/Phosphor lists…') : '') +
                    (!iconsReady && remoteIcons.length === 0 ? '' : ' · ' + allIcons.length + ' icons indexed')),
                results.length
                    ? h('div', { className: 'at-icon-grid' }, results.map(function (entry) {
                        var isSelected = selectedIcon && selectedIcon.set === entry.set &&
                            selectedIcon.name === entry.name && (selectedIcon.url || '') === (entry.url || '');
                        return h('button', {
                            key: entry.set + ':' + entry.name + ':' + (entry.url || ''),
                            type: 'button',
                            className: 'at-icon-tile' + (isSelected ? ' active' : ''),
                            'aria-pressed': !!isSelected,
                            title: entry.label + ' (' + entry.set + ')',
                            onClick: function () { setSelectedIcon(entry); }
                        },
                            h(IconPreview, { entry: entry, color: iconColor, size: 28, strokeWidth: iconStroke }),
                            h('span', { className: 'at-icon-name' }, entry.label),
                            h('span', { className: 'at-icon-set' }, entry.set)
                        );
                    }))
                    : h('p', { className: 'at-hint' },
                        iconsReady ? 'No icons match that search.' : 'Loading icon lists…'),
                selectedIcon && h('div', { className: 'at-card at-icon-detail' },
                    h('div', { className: 'at-icon-detail-preview' },
                        h(IconPreview, { entry: selectedIcon, color: iconColor, size: 64, strokeWidth: iconStroke })
                    ),
                    h('div', { className: 'at-icon-detail-body' },
                        h('div', { className: 'at-card-title' }, selectedIcon.label),
                        h('p', { className: 'at-hint' },
                            selectedIcon.set + ' · ' + selectedIcon.name +
                            (selectedIcon.set === 'lucide' ? ' · stroke ' + formatNumber(iconStroke) : '')),
                        h('div', { className: 'at-row' },
                            h('button', {
                                type: 'button', className: 'btn primary',
                                onClick: function () { copyIcon('svg'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy SVG'),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { copyIcon('react'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy React component')
                        )
                    )
                )
            );
        }

        /* ── Favicon tab ── */
        useEffect(function () {
            if (!favImage) { setFavOutputs([]); return undefined; }
            var cancelled = false;
            var createdUrls = [];
            (async function () {
                var generated = [];
                try {
                    for (var i = 0; i < FAVICON_SIZES.length; i += 1) {
                        var spec = FAVICON_SIZES[i];
                        if (spec.kind === 'ico') continue;
                        var canvas = document.createElement('canvas');
                        canvas.width = spec.size;
                        canvas.height = spec.size;
                        var ctx = canvas.getContext('2d');
                        drawCoverSquare(ctx, favImage.img, spec.size, spec.maskable ? 0.1 : 0);
                        var blob = await canvasToBlob(canvas, 'image/png');
                        if (!blob || cancelled) continue;
                        var url = URL.createObjectURL(blob);
                        createdUrls.push(url);
                        generated.push({
                            file: spec.file, size: spec.size, kind: spec.kind,
                            url: url, blob: blob, bytes: blob.size
                        });
                    }
                    if (cancelled) return;
                    var icoEntries = [];
                    /* The ICO needs 16/32/48 PNG payloads — reuse the
                       square files generated above for 16 and 32, and
                       render a dedicated 48px payload. */
                    var icoCanvas = document.createElement('canvas');
                    icoCanvas.width = 48; icoCanvas.height = 48;
                    drawCoverSquare(icoCanvas.getContext('2d'), favImage.img, 48, 0);
                    var ico48Blob = await canvasToBlob(icoCanvas, 'image/png');
                    var wanted = generated.filter(function (g) { return g.size === 16 || g.size === 32; });
                    for (var k = 0; k < wanted.length; k += 1) {
                        icoEntries.push({
                            size: wanted[k].size,
                            data: new Uint8Array(await wanted[k].blob.arrayBuffer())
                        });
                    }
                    if (ico48Blob) {
                        icoEntries.push({ size: 48, data: new Uint8Array(await ico48Blob.arrayBuffer()) });
                    }
                    var icoBytes = buildIco(icoEntries);
                    var icoBlob = new Blob([icoBytes], { type: 'image/x-icon' });
                    var icoUrl = URL.createObjectURL(icoBlob);
                    createdUrls.push(icoUrl);
                    var icoOutput = {
                        file: 'favicon.ico', size: 48, kind: 'ico',
                        url: icoUrl, blob: icoBlob, bytes: icoBlob.size
                    };
                    var ordered = [];
                    generated.forEach(function (entry) {
                        ordered.push(entry);
                        if (entry.size === 32) ordered.push(icoOutput);
                    });
                    if (cancelled) return;
                    setFavOutputs(ordered);
                } catch (e) {
                    if (!cancelled) notify('Could not generate favicon sizes');
                }
            })();
            return function () {
                cancelled = true;
                createdUrls.forEach(function (url) { URL.revokeObjectURL(url); });
            };
        }, [favImage]);

        function renderFaviconTab() {
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'Favicon & app icon generator'),
                h('p', { className: 'at-hint' },
                    'Upload one square image (512×512 or larger works best) and download every required size, a multi-resolution .ico, and the manifest + HTML snippets.'),
                h(DropZone, {
                    label: 'Choose or drop your icon image',
                    hint: 'Square PNG recommended',
                    onFile: function (file) {
                        handleImageFile(file, function (loaded) { setFavImage(loaded); }, favImage);
                    }
                }),
                favImage && h('div', null,
                    h('p', { className: 'at-hint', role: 'status' },
                        favImage.name + ' · ' + favImage.width + '×' + favImage.height +
                        (favImage.width === favImage.height ? '' : ' · non-square images are centre-cropped')),
                    h('div', { className: 'at-favicon-grid' }, favOutputs.map(function (output) {
                        return h('div', { key: output.file, className: 'at-favicon-item' },
                            h('img', {
                                src: output.url, alt: output.file,
                                style: { width: Math.min(output.size, 72) + 'px', height: Math.min(output.size, 72) + 'px' }
                            }),
                            h('div', { className: 'at-favicon-name' }, output.file),
                            h('div', { className: 'at-hint' }, formatBytes(output.bytes)),
                            h('a', {
                                className: 'btn at-download-btn', href: output.url, download: output.file
                            }, 'Download')
                        );
                    })),
                    h('div', { className: 'at-two-col' },
                        h('div', null,
                            h('div', { className: 'at-field' },
                                h('label', { className: 'at-label', htmlFor: 'at-app-name' }, 'App name (manifest)'),
                                h('input', {
                                    id: 'at-app-name', className: 'finput', value: favName,
                                    onChange: function (e) { setFavName(e.target.value); },
                                    'aria-label': 'App name for the manifest'
                                })
                            ),
                            h('pre', { className: 'at-code' }, manifestSnippet(favName)),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { copyText(manifestSnippet(favName), 'manifest.json'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy manifest.json')
                        ),
                        h('div', null,
                            h('div', { className: 'at-section-label' }, 'HTML head links'),
                            h('pre', { className: 'at-code' }, faviconHtmlSnippet()),
                            h('button', {
                                type: 'button', className: 'btn',
                                onClick: function () { copyText(faviconHtmlSnippet(), 'HTML favicon links'); }
                            }, h(Icon, { name: 'Copy', size: 14 }), ' Copy HTML links')
                        )
                    )
                )
            );
        }

        /* ── Mockup tab ── */
        function handleMockupFile(file) {
            if (!file) return;
            if (!String(file.type || '').startsWith('image/')) {
                notify('Please choose a screenshot image');
                return;
            }
            loadImageElement(file).then(function (loaded) {
                var maxDim = 1200;
                var scaleFactor = Math.min(1, maxDim / Math.max(loaded.width, loaded.height));
                var canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(loaded.width * scaleFactor));
                canvas.height = Math.max(1, Math.round(loaded.height * scaleFactor));
                canvas.getContext('2d').drawImage(loaded.img, 0, 0, canvas.width, canvas.height);
                setMockImage(canvasToDataUrl(canvas, 'image/png'));
                setMockImageName(loaded.name);
                URL.revokeObjectURL(loaded.url);
            }, function () { notify('Could not load that screenshot'); });
        }

        function exportMockupPng() {
            if (!mockImage) return;
            var svg = buildMockupSvg({
                frame: mockFrame, imageHref: mockImage,
                backgroundFrom: mockBgFrom, backgroundTo: mockBgTo
            });
            var svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
            var img = new Image();
            img.onload = function () {
                var canvas = document.createElement('canvas');
                canvas.width = MOCKUP_WIDTH * 2;
                canvas.height = MOCKUP_HEIGHT * 2;
                canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
                URL.revokeObjectURL(svgUrl);
                canvasToBlob(canvas, 'image/png').then(function (blob) {
                    if (blob) { downloadBlob(blob, 'mockup.png'); notify('Mockup exported ✓'); }
                });
            };
            img.onerror = function () {
                URL.revokeObjectURL(svgUrl);
                notify('Could not rasterise the mockup');
            };
            img.src = svgUrl;
        }

        function renderMockupsTab() {
            var svg = buildMockupSvg({
                frame: mockFrame, imageHref: mockImage || '',
                backgroundFrom: mockBgFrom, backgroundTo: mockBgTo
            });
            var bgPresets = [
                ['#4f8ef7', '#a78bfa'], ['#f76f6f', '#fb923c'],
                ['#3ecf8e', '#0ea5e9'], ['#17202b', '#43536a'],
                ['#f7c35a', '#f472b6']
            ];
            return h('div', { className: 'at-pad' },
                h('div', { className: 'at-title' }, 'Mockup generator'),
                h('p', { className: 'at-hint' },
                    'Drop a screenshot into a phone, laptop or browser frame over a gradient backdrop, then export a 1800px PNG.'),
                h(DropZone, {
                    label: 'Choose or drop a screenshot',
                    hint: 'PNG or JPG — stays in your browser',
                    onFile: handleMockupFile
                }),
                mockImageName && h('p', { className: 'at-hint', role: 'status' }, mockImageName),
                h(Segmented, {
                    label: 'Device frame',
                    options: [
                        { id: 'phone', label: 'Phone' },
                        { id: 'laptop', label: 'Laptop' },
                        { id: 'browser', label: 'Browser window' }
                    ],
                    value: mockFrame, onChange: setMockFrame
                }),
                h('div', { className: 'at-controls-grid' },
                    h(ColorRow, { label: 'Gradient from', value: mockBgFrom, onChange: setMockBgFrom }),
                    h(ColorRow, { label: 'Gradient to', value: mockBgTo, onChange: setMockBgTo })
                ),
                h('div', { className: 'at-row' },
                    h('span', { className: 'at-slider-label' }, 'Backdrops:'),
                    bgPresets.map(function (pair) {
                        var active = mockBgFrom.toLowerCase() === pair[0] && mockBgTo.toLowerCase() === pair[1];
                        return h('button', {
                            key: pair[0] + pair[1], type: 'button',
                            className: 'at-bg-swatch' + (active ? ' active' : ''),
                            style: { background: 'linear-gradient(135deg,' + pair[0] + ',' + pair[1] + ')' },
                            'aria-label': 'Backdrop gradient ' + pair[0] + ' to ' + pair[1],
                            'aria-pressed': active,
                            onClick: function () { setMockBgFrom(pair[0]); setMockBgTo(pair[1]); }
                        });
                    }),
                    h('button', {
                        type: 'button', className: 'btn primary', disabled: !mockImage,
                        onClick: exportMockupPng
                    }, 'Export PNG (1800px)')
                ),
                h('img', {
                    src: svgDataUri(svg), alt: 'Device mockup preview',
                    className: 'at-mockup-preview'
                })
            );
        }

        function renderActiveTab() {
            if (tab === 'compress') return renderCompressTab();
            if (tab === 'background') return renderBackgroundTab();
            if (tab === 'icons') return renderIconsTab();
            if (tab === 'favicon') return renderFaviconTab();
            if (tab === 'mockups') return renderMockupsTab();
            return renderSvgTab();
        }

        return h(Panel, {
            title: 'Assets & Images', icon: 'ImagePlus', onClose: onClose,
            initW: 1120, initH: 740, storageKey: 'assetstools', className: 'assets-tools-window'
        },
            h('div', { className: 'at-root' },
                h('div', { role: 'tablist', 'aria-label': 'Asset tool', className: 'at-tabs' },
                    TABS.map(function (item) {
                        var active = item.id === tab;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab', id: 'assets-tab-' + item.id,
                            'aria-selected': active, className: 'at-tab' + (active ? ' active' : ''),
                            onClick: function () { setTab(item.id); }
                        }, item.label);
                    })),
                h('div', {
                    role: 'tabpanel', id: 'assets-content',
                    'aria-labelledby': 'assets-tab-' + tab, className: 'at-scroll'
                }, renderActiveTab()),
                toast && h('div', { role: 'status', className: 'at-toast' }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyAssetsTools = {
        AssetsTools: AssetsTools,
        SAMPLE_SVG: SAMPLE_SVG,
        helpers: {
            clamp: clamp,
            roundTo: roundTo,
            formatNumber: formatNumber,
            byteLength: byteLength,
            escapeXmlAttr: escapeXmlAttr,
            parseHexColor: parseHexColor,
            normalizeHex: normalizeHex,
            optimizeSvg: optimizeSvg,
            extractSvgColors: extractSvgColors,
            recolorSvg: recolorSvg,
            svgDataUri: svgDataUri,
            encodeSvgDataUri: encodeSvgDataUri,
            formatBytes: formatBytes,
            mimeForFormat: mimeForFormat,
            extensionForFormat: extensionForFormat,
            outputFileName: outputFileName,
            savingsPercent: savingsPercent,
            sampleEdgeColor: sampleEdgeColor,
            removeBackground: removeBackground,
            prettyIconLabel: prettyIconLabel,
            lucideSlug: lucideSlug,
            parseRemoteIconFiles: parseRemoteIconFiles,
            searchIcons: searchIcons,
            svgNodeToString: svgNodeToString,
            applyIconColor: applyIconColor,
            lucideSvgString: lucideSvgString,
            svgToReact: svgToReact,
            FAVICON_SIZES: FAVICON_SIZES,
            buildIco: buildIco,
            manifestSnippet: manifestSnippet,
            faviconHtmlSnippet: faviconHtmlSnippet,
            MOCKUP_WIDTH: MOCKUP_WIDTH,
            MOCKUP_HEIGHT: MOCKUP_HEIGHT,
            buildMockupSvg: buildMockupSvg
        }
    };
})();
