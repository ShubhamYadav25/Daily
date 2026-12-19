/*
 * Daily. — Developer tools
 * ------------------------------------------------------------------
 * XML formatter · YAML <-> JSON converter · Regex tester
 * SQL formatter · API request tester · Fake test data generator · Developer Toolkit
 *
 * The module is loaded as a plain script (before React boots) and exposes
 * `window.DailyDeveloperTools`. Every panel receives the host `Panel` and
 * `Icon` components from index.html, so the tools inherit Daily's floating
 * panel behaviour, theming and offline shell without duplicating them.
 *
 * Open-source engines (loaded lazily and cached by the offline bootstrap):
 *   - xml-formatter (MIT)  https://github.com/chrisbottin/xml-formatter
 *   - js-yaml       (MIT)  https://github.com/nodeca/js-yaml
 *   - sql-formatter (MIT)  https://github.com/sql-formatter-org/sql-formatter
 *
 * Each tool degrades gracefully: when an engine has not been cached yet the
 * panel explains what to do instead of breaking the app.
 */
(function () {
    'use strict';

    /* ══════════════════════════════════════════════════════════
       SHARED HELPERS
       ══════════════════════════════════════════════════════════ */

    function h(type, props) {
        return window.React.createElement.apply(window.React, arguments);
    }

    var MONO = "'DM Mono', monospace";
    var TOOLBAR = {
        display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px',
        background: 'var(--bg4)', borderBottom: '1px solid var(--border)',
        flexWrap: 'wrap', rowGap: 6, flexShrink: 0
    };
    var PANE_HDR = {
        display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px',
        background: 'var(--bg3)', borderBottom: '1px solid var(--border)',
        fontSize: 10, color: 'var(--text3)', flexShrink: 0, minHeight: 27
    };
    var TEXTAREA = {
        flex: 1, width: '100%', minHeight: 0, background: 'var(--bg3)', border: 'none',
        padding: '10px 12px', fontSize: 12, fontFamily: MONO, color: 'var(--text)',
        resize: 'none', outline: 'none', lineHeight: 1.65, overflow: 'auto'
    };
    var PRE = {
        flex: 1, width: '100%', minHeight: 0, margin: 0, background: 'var(--bg3)',
        padding: '10px 12px', fontSize: 12, fontFamily: MONO, color: 'var(--text)',
        lineHeight: 1.65, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word'
    };
    /* Coloured code via code-highlight.js (loaded before this file); plain text when absent. */
    function highlightedText(text, lang) {
        var hl = (typeof window !== 'undefined' && window.DailyCodeHighlight) || null;
        if (!hl || !lang) return text;
        return hl.tokenize(text, lang).map(function (tok, index) {
            return tok.cls ? h('span', { key: index, className: 'tok-' + tok.cls }, tok.text) : tok.text;
        });
    }
    var INPUT = {
        background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8,
        padding: '7px 10px', fontSize: 12, color: 'var(--text)', outline: 'none',
        fontFamily: 'inherit', minWidth: 0
    };
    var SELECT = Object.assign({}, INPUT, { cursor: 'pointer', padding: '6px 8px' });
    var LABEL = { fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4 };
    var HINT = { fontSize: 11, color: 'var(--text3)', lineHeight: 1.55 };

    function newId() {
        try {
            if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
            var bytes = window.crypto.getRandomValues(new Uint32Array(2));
            return bytes[0].toString(16) + bytes[1].toString(16);
        } catch (e) {
            return Date.now().toString(36) + Math.random().toString(36).slice(2);
        }
    }

    function lsGet(key, fallback) {
        try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
    }

    function lsSet(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* storage may be blocked */ }
    }

    function useDraft(key, initial) {
        var pair = window.React.useState(function () { return lsGet(key, initial); });
        var value = pair[0], setValue = pair[1];
        window.React.useEffect(function () { lsSet(key, value); }, [value]);
        return [value, setValue];
    }

    function useCompact(breakpoint) {
        var limit = breakpoint || 720;
        var pair = window.React.useState(function () {
            return typeof window !== 'undefined' && window.innerWidth <= limit;
        });
        var compact = pair[0], setCompact = pair[1];
        window.React.useEffect(function () {
            var query = window.matchMedia('(max-width:' + limit + 'px)');
            var update = function (event) { setCompact(event.matches); };
            setCompact(query.matches);
            if (query.addEventListener) query.addEventListener('change', update);
            else query.addListener(update);
            return function () {
                if (query.removeEventListener) query.removeEventListener('change', update);
                else query.removeListener(update);
            };
        }, [limit]);
        return compact;
    }

    /* Tracks the app's light/dark body class so tree colours stay readable. */
    function useBodyLight() {
        var pair = window.React.useState(function () {
            return typeof document !== 'undefined' && document.body.classList.contains('light');
        });
        var light = pair[0], setLight = pair[1];
        window.React.useEffect(function () {
            function read() {
                if (typeof document !== 'undefined') setLight(document.body.classList.contains('light'));
            }
            read();
            if (typeof MutationObserver === 'undefined') return undefined;
            var observer = new MutationObserver(read);
            observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            return function () { observer.disconnect(); };
        }, []);
        return light;
    }

    function escapeRegExp(value) {
        return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function copyText(text) {
        if (!text) return Promise.resolve(false);
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
            }
        } catch (e) { /* fall through */ }
        try {
            var area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(area);
            return Promise.resolve(ok);
        } catch (e) { return Promise.resolve(false); }
    }

    function downloadText(text, name, mime) {
        try {
            var blob = new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = name;
            a.click();
            setTimeout(function () { URL.revokeObjectURL(url); }, 0);
            return true;
        } catch (e) { return false; }
    }

    function byteLength(text) {
        try { return new Blob([text]).size; } catch (e) { return (text || '').length; }
    }

    function formatBytes(size) {
        if (!size) return '0 B';
        if (size < 1024) return size + ' B';
        if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
        return (size / 1024 / 1024).toFixed(2) + ' MB';
    }

    function lineCount(text) {
        return text ? text.split('\n').length : 0;
    }

    function errorMessage(error) {
        if (!error) return 'Unknown error';
        return error.message || String(error);
    }

    /* Lazily load an engine if the offline bootstrap did not cache it yet. */
    var engineLoads = {};
    function ensureEngine(name, url, test) {
        if (test()) return Promise.resolve();
        if (!engineLoads[name]) {
            engineLoads[name] = new Promise(function (resolve, reject) {
                var script = document.createElement('script');
                script.src = url;
                script.async = true;
                script.onload = function () {
                    if (test()) resolve();
                    else reject(new Error(name + ' loaded but did not initialize.'));
                };
                script.onerror = function () {
                    reject(new Error(name + ' is unavailable. Connect to the internet once so Daily can cache it.'));
                };
                document.head.appendChild(script);
            }).catch(function (error) {
                delete engineLoads[name];
                throw error;
            });
        }
        return engineLoads[name];
    }

    var XML_URL = './vendor/xml-formatter.min.js';
    var YAML_URL = './vendor/js-yaml.min.js';
    var SQL_URL = './vendor/sql-formatter.min.js';

    function ensureXml() { return ensureEngine('xmlFormatter', XML_URL, function () { return !!window.xmlFormatter; }); }
    function ensureYaml() { return ensureEngine('jsyaml', YAML_URL, function () { return !!window.jsyaml; }); }
    function ensureSql() { return ensureEngine('sqlFormatter', SQL_URL, function () { return !!window.sqlFormatter; }); }

    /* ══════════════════════════════════════════════════════════
       SHARED UI
       ══════════════════════════════════════════════════════════ */

    function Btn(props) {
        var style = Object.assign({
            display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 11px', fontSize: 12
        }, props.style || {});
        return h('button', {
            type: 'button',
            className: 'btn' + (props.primary ? ' primary' : ''),
            onClick: props.onClick,
            disabled: props.disabled,
            title: props.title || undefined,
            'aria-label': props.title || undefined,
            style: style
        },
            props.icon && props.Icon ? h(props.Icon, { name: props.icon, size: '1em' }) : null,
            props.children
        );
    }

    function Select(props) {
        var PillSelect = window.PillSelect;
        if (PillSelect) {
            return h(PillSelect, {
                value: props.value,
                ariaLabel: props.title || props.label,
                title: props.title,
                disabled: props.disabled,
                style: props.style,
                options: (props.options || []).map(function (option) {
                    return typeof option === 'string' ? { value: option, label: option } : { value: option.value, label: option.label };
                }),
                onChange: function (value) { props.onChange(value); }
            });
        }
        return h('select', {
            value: props.value,
            onChange: function (event) { props.onChange(event.target.value); },
            title: props.title,
            'aria-label': props.title || props.label,
            style: Object.assign({}, SELECT, props.style || {})
        }, (props.options || []).map(function (option) {
            var value = typeof option === 'string' ? option : option.value;
            var label = typeof option === 'string' ? option : option.label;
            return h('option', { key: value, value: value }, label);
        }));
    }

    function Check(props) {
        return h('label', {
            style: Object.assign({}, LABEL, { cursor: 'pointer', userSelect: 'none' }, props.style || {})
        },
            h('input', {
                type: 'checkbox',
                checked: !!props.checked,
                onChange: function (event) { props.onChange(event.target.checked); },
                style: { accentColor: 'var(--blue)' }
            }),
            props.children
        );
    }

    function Pane(props) {
        var border = props.border ? (props.vertical ? { borderBottom: '1px solid var(--border)' } : { borderRight: '1px solid var(--border)' }) : null;
        return h('div', {
            style: Object.assign({
                flex: props.flex || '1 1 50%', display: 'flex', flexDirection: 'column',
                minWidth: 0, minHeight: 0, overflow: 'hidden'
            }, border)
        },
            h('div', { style: PANE_HDR },
                h('span', { style: { color: 'var(--text2)', fontWeight: 600 } }, props.title),
                props.meta ? h('span', { style: { marginLeft: 'auto' } }, props.meta) : null,
                props.actions || null
            ),
            props.children
        );
    }

    function Stats(props) {
        return h('div', {
            style: {
                display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                padding: '4px 10px', fontSize: 10, color: 'var(--text3)',
                borderTop: '1px solid var(--border)', background: 'var(--bg2)', flexShrink: 0
            }
        }, props.children);
    }

    function ErrorNote(props) {
        if (!props.children) return null;
        return h('div', {
            style: {
                padding: '8px 12px', background: 'var(--red-dim)', color: 'var(--red)',
                borderBottom: '1px solid rgba(247,111,111,.2)', fontSize: 11.5,
                lineHeight: 1.5, whiteSpace: 'pre-wrap', flexShrink: 0
            },
            role: 'alert'
        }, props.children);
    }

    function InfoNote(props) {
        if (!props.children) return null;
        return h('div', {
            style: {
                padding: '8px 12px', background: 'var(--blue-dim)', color: 'var(--blue)',
                borderBottom: '1px solid rgba(79,142,247,.2)', fontSize: 11.5,
                lineHeight: 1.5, flexShrink: 0
            }
        }, props.children);
    }

    function WarnNote(props) {
        if (!props.children) return null;
        return h('div', {
            style: {
                padding: '8px 12px', background: 'var(--amber-dim)', color: 'var(--amber)',
                borderBottom: '1px solid rgba(247,195,90,.25)', fontSize: 11.5,
                lineHeight: 1.5, flexShrink: 0
            },
            role: 'status'
        }, props.children);
    }

    function EmptyHint(props) {
        return h('div', {
            style: {
                flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
                justifyContent: 'center', gap: 6, padding: 24, textAlign: 'center',
                color: 'var(--text3)', fontSize: 12, lineHeight: 1.6
            }
        }, props.children);
    }

    function useDebouncedEffect(effect, deps, delay) {
        window.React.useEffect(function () {
            var timer = setTimeout(effect, delay || 280);
            return function () { clearTimeout(timer); };
        }, deps);
    }

    function useCopiedFlag() {
        var pair = window.React.useState('');
        var copied = pair[0], setCopied = pair[1];
        function mark(label) {
            setCopied(label || 'Copied');
            setTimeout(function () { setCopied(''); }, 1600);
        }
        return [copied, mark];
    }

    /* ══════════════════════════════════════════════════════════
       XML FORMATTER
       ══════════════════════════════════════════════════════════ */

    var XML_SAMPLE = '<?xml version="1.0" encoding="UTF-8"?>\n<library><book id="1"><title>Clean Architecture</title><author>Robert C. Martin</author><tags><tag>software</tag><tag>design</tag></tags></book><book id="2"><title>Refactoring</title><author>Martin Fowler</author></book></library>';

    /* Dependency-free pretty printer used if the engine is not cached yet. */
    function fallbackXml(input, unit, minify) {
        var text = String(input || '').trim();
        if (!text) return '';
        if (minify) return text.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
        var re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/?[^>]+>/gi;
        var out = [];
        var depth = 0;
        var last = 0;
        var match;
        while ((match = re.exec(text)) !== null) {
            var between = text.slice(last, match.index).trim();
            if (between) out.push(unit.repeat(depth) + between);
            var token = match[0];
            if (/^<\//.test(token)) depth = Math.max(0, depth - 1);
            out.push(unit.repeat(depth) + token);
            var opens = /^<[^!?/]/.test(token) && !/\/>$/.test(token);
            if (opens) depth += 1;
            last = match.index + token.length;
        }
        var tail = text.slice(last).trim();
        if (tail) out.push(unit.repeat(depth) + tail);
        return out.join('\n');
    }

    function xmlSyntaxError(text) {
        if (!text || !text.trim()) return '';
        try {
            var doc = new DOMParser().parseFromString(text, 'application/xml');
            var error = doc.getElementsByTagName('parsererror')[0];
            if (!error) return '';
            return (error.textContent || 'Invalid XML').replace(/\s+/g, ' ').trim();
        } catch (error) {
            return errorMessage(error);
        }
    }

    function formatXml(text, options) {
        var cleaned = options.stripComments ? text.replace(/<!--[\s\S]*?-->/g, '') : text;
        if (options.minify) {
            if (window.xmlFormatter && window.xmlFormatter.minify) return window.xmlFormatter.minify(cleaned);
            return fallbackXml(cleaned, '', true);
        }
        if (window.xmlFormatter) {
            return window.xmlFormatter(cleaned, {
                indentation: ' '.repeat(options.indent),
                collapseContent: options.collapse,
                lineSeparator: '\n'
            });
        }
        return fallbackXml(cleaned, ' '.repeat(options.indent), false);
    }

    /* ══════════════════════════════════════════════════════════
       XML TREE
       ══════════════════════════════════════════════════════════ */

    /* Stable colour per element name, so <book> and </book> always match. */
    function xmlTagColor(name, light) {
        var text = String(name || '');
        var hash = 0;
        for (var index = 0; index < text.length; index++) {
            hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
        }
        var hue = Math.abs(hash) % 360;
        return 'hsl(' + hue + ', ' + (light ? '58%' : '68%') + ', ' + (light ? '34%' : '70%') + ')';
    }

    function parseXmlAttributes(source) {
        var attributes = [];
        var pattern = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
        var match;
        while ((match = pattern.exec(source)) !== null) {
            if (!match[1]) continue;
            var hasValue = match[2] !== undefined || match[3] !== undefined;
            attributes.push({
                name: match[1],
                value: hasValue ? (match[2] !== undefined ? match[2] : match[3]) : '',
                hasValue: hasValue
            });
        }
        return attributes;
    }

    /*
     * Lenient XML tokenizer for the tree viewer. It is intentionally separate
     * from the formatter: the formatter may use xml-formatter, while the viewer
     * only needs a stable parent/child structure to render collapsible rows.
     */
    function parseXmlTree(text) {
        var root = { type: 'root', name: '#document', children: [] };
        var stack = [root];
        var source = String(text || '');
        var pattern = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
        var lastIndex = 0;
        var match;

        function parent() { return stack[stack.length - 1]; }
        function addText(raw) {
            var value = String(raw).replace(/\r\n/g, '\n').trim();
            if (value) parent().children.push({ type: 'text', value: value });
        }

        while ((match = pattern.exec(source)) !== null) {
            addText(source.slice(lastIndex, match.index));
            var token = match[0];
            if (token.slice(0, 4) === '<!--') {
                parent().children.push({ type: 'comment', value: token.slice(4, -3) });
            } else if (token.slice(0, 9) === '<![CDATA[') {
                parent().children.push({ type: 'cdata', value: token.slice(9, -3) });
            } else if (token.slice(0, 2) === '<?' || token.slice(0, 2) === '<!') {
                parent().children.push({ type: 'raw', value: token });
            } else if (/^<\s*\//.test(token)) {
                var close = /^<\s*\/\s*([^\s>]+)/.exec(token);
                if (close) {
                    for (var depth = stack.length - 1; depth > 0; depth--) {
                        if (stack[depth].name === close[1]) {
                            stack[depth].closed = true;
                            stack.length = depth;
                            break;
                        }
                    }
                }
            } else {
                var inner = token.slice(1, -1);
                var selfClosing = /\/\s*$/.test(inner);
                if (selfClosing) inner = inner.replace(/\/\s*$/, '');
                var opening = /^\s*([^\s/>]+)/.exec(inner);
                if (opening) {
                    var node = {
                        type: 'element',
                        name: opening[1],
                        attributes: parseXmlAttributes(inner.slice(opening[0].length)),
                        selfClosing: selfClosing,
                        closed: selfClosing,
                        children: []
                    };
                    parent().children.push(node);
                    if (!selfClosing) stack.push(node);
                }
            }
            lastIndex = match.index + token.length;
        }
        addText(source.slice(lastIndex));
        return root;
    }

    function walkXmlElements(node, visitor, path) {
        var children = (node && node.children) || [];
        for (var index = 0; index < children.length; index++) {
            var child = children[index];
            if (child.type !== 'element') continue;
            var childPath = path ? path + '.' + index : String(index);
            visitor(child, childPath);
            walkXmlElements(child, visitor, childPath);
        }
    }

    function collectXmlPaths(root) {
        var paths = [];
        walkXmlElements(root, function (node, path) {
            if (node.children && node.children.length) paths.push(path);
        });
        return paths;
    }

    function countXmlElements(root) {
        var count = 0;
        walkXmlElements(root, function () { count += 1; });
        return count;
    }

    var XML_TREE_STYLE = {
        flex: 1, minHeight: 0, overflow: 'auto', padding: '8px 0 14px',
        fontFamily: MONO, fontSize: 12, lineHeight: 1.75, color: 'var(--text)'
    };
    var XML_ROW_STYLE = {
        display: 'flex', alignItems: 'flex-start', gap: 1, minHeight: 21,
        paddingRight: 10, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        userSelect: 'text'
    };
    var TREE_TOGGLE_STYLE = {
        width: 16, height: 21, padding: 0, border: 'none', background: 'transparent',
        color: 'var(--text3)', cursor: 'pointer', display: 'inline-flex',
        alignItems: 'center', justifyContent: 'center', flexShrink: 0
    };
    var TREE_SPACER_STYLE = { width: 16, flexShrink: 0, display: 'inline-block' };

    function XmlTree(props) {
        var Icon = props.Icon;
        var light = !!props.light;
        var collapsed = props.collapsed || {};
        var onToggle = props.onToggle || function () { };
        var root = props.root || { children: [] };
        var rows = [];

        function pushRow(key, depth, content) {
            rows.push(h('div', {
                key: key,
                style: Object.assign({}, XML_ROW_STYLE, { paddingLeft: 8 + depth * 16 })
            }, content));
        }

        function tagStyle(name) { return { color: xmlTagColor(name, light) }; }

        function toggleButton(path) {
            var isCollapsed = !!collapsed[path];
            return h('button', {
                type: 'button',
                onClick: function () { onToggle(path); },
                title: isCollapsed ? 'Expand section' : 'Collapse section',
                'aria-label': isCollapsed ? 'Expand section' : 'Collapse section',
                'aria-expanded': !isCollapsed,
                style: TREE_TOGGLE_STYLE
            }, h(Icon, { name: isCollapsed ? 'ChevronRight' : 'ChevronDown', size: 12 }));
        }

        function openTagNodes(node) {
            var nodes = [h('span', { key: 'open', style: tagStyle(node.name) }, '<' + node.name)];
            (node.attributes || []).forEach(function (attribute, index) {
                if (!attribute.hasValue) {
                    nodes.push(h('span', {
                        key: 'attr' + index,
                        style: { color: light ? '#6b7280' : '#9aa0a6' }
                    }, ' ' + attribute.name));
                    return;
                }
                nodes.push(h('span', { key: 'attr' + index },
                    ' ',
                    h('span', { style: { color: light ? '#6b7280' : '#9aa0a6' } }, attribute.name),
                    h('span', { style: { color: light ? '#8a6d3b' : '#8b949e' } }, '='),
                    h('span', { style: { color: light ? '#a15c00' : '#e0af68' } }, '"' + attribute.value + '"')
                ));
            });
            nodes.push(h('span', {
                key: 'open-end',
                style: tagStyle(node.name)
            }, node.selfClosing ? ' />' : '>'));
            return nodes;
        }

        function closeTagNode(node) {
            return h('span', { key: 'close', style: tagStyle(node.name) }, '</' + node.name + '>');
        }

        function childElements(node) {
            return (node.children || []).filter(function (child) { return child.type === 'element'; }).length;
        }

        function renderNode(node, depth, path) {
            if (!node) return;
            if (node.type === 'element') { renderElement(node, depth, path); return; }
            if (node.type === 'comment') {
                pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE }),
                    h('span', { style: { color: 'var(--text3)', fontStyle: 'italic' } }, '<!--' + node.value + '-->')]);
                return;
            }
            if (node.type === 'cdata') {
                pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE }),
                    h('span', { style: { color: 'var(--amber)' } }, '<![CDATA[' + node.value + ']]>')]);
                return;
            }
            if (node.type === 'raw') {
                pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE }),
                    h('span', { style: { color: 'var(--text3)' } }, node.value)]);
                return;
            }
            pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE }),
                h('span', { style: { color: 'var(--text)' } }, node.value)]);
        }

        function renderElement(node, depth, path) {
            var canCollapse = !node.selfClosing && node.children.length > 0;
            var inline = canCollapse && node.children.every(function (child) {
                return child.type === 'text' || child.type === 'cdata';
            });

            if (node.selfClosing) {
                pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE })].concat(openTagNodes(node)));
                return;
            }

            if (node.children.length === 0) {
                pushRow(path, depth, [h('span', { style: TREE_SPACER_STYLE })]
                    .concat(openTagNodes(node), [closeTagNode(node)]));
                return;
            }

            if (canCollapse && collapsed[path]) {
                var count = childElements(node);
                pushRow(path, depth, [toggleButton(path)]
                    .concat(openTagNodes(node))
                    .concat([
                        h('span', { key: 'ellipsis', style: { color: 'var(--text3)', padding: '0 4px' } }, '…'),
                        closeTagNode(node),
                        count ? h('span', {
                            key: 'count',
                            style: { color: 'var(--text3)', fontSize: 10, paddingLeft: 6 }
                        }, '· ' + count + (count === 1 ? ' child' : ' children')) : null
                    ]));
                return;
            }

            if (inline) {
                var nodes = [canCollapse ? toggleButton(path) : h('span', { style: TREE_SPACER_STYLE })]
                    .concat(openTagNodes(node));
                node.children.forEach(function (child, index) {
                    nodes.push(h('span', {
                        key: 'text' + index,
                        style: { color: child.type === 'cdata' ? 'var(--amber)' : 'var(--text)' }
                    }, child.type === 'cdata' ? '<![CDATA[' + child.value + ']]>' : child.value));
                });
                nodes.push(closeTagNode(node));
                pushRow(path, depth, nodes);
                return;
            }

            pushRow(path, depth, [canCollapse ? toggleButton(path) : h('span', { style: TREE_SPACER_STYLE })]
                .concat(openTagNodes(node)));
            node.children.forEach(function (child, index) {
                renderNode(child, depth + 1, path + '.' + index);
            });
            pushRow(path + '.close', depth, [h('span', { style: TREE_SPACER_STYLE }), closeTagNode(node)]);
        }

        (root.children || []).forEach(function (child, index) {
            renderNode(child, 0, String(index));
        });

        if (!rows.length) {
            return h(EmptyHint, null, h(Icon, { name: 'FileCode2', size: 22 }), h('span', null, 'Nothing to display.'));
        }
        return h('div', { style: XML_TREE_STYLE, tabIndex: 0 }, rows);
    }

    function XmlFormatter(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();

        var inputPair = useDraft('daily_xml_input', '');
        var input = inputPair[0], setInput = inputPair[1];
        var indentPair = useDraft('daily_xml_indent', '2');
        var indent = indentPair[0], setIndent = indentPair[1];

        var state = useState({ output: '', error: '', mode: 'format', engine: '' });
        var result = state[0], setResult = state[1];
        var flag = useState({ collapse: true, stripComments: false });
        var flags = flag[0], setFlags = flag[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var collapsedPair = useState({});
        var collapsed = collapsedPair[0], setCollapsed = collapsedPair[1];
        var light = useBodyLight();

        var tree = useMemo(function () {
            if (!result.output || result.mode === 'minify' || result.output.length >= 2000000) return null;
            return parseXmlTree(result.output);
        }, [result.output, result.mode]);
        var treePaths = useMemo(function () {
            return tree ? collectXmlPaths(tree) : [];
        }, [tree]);
        var treeElements = useMemo(function () {
            return tree ? countXmlElements(tree) : 0;
        }, [tree]);

        function toggleSection(path) {
            setCollapsed(function (previous) {
                var next = Object.assign({}, previous);
                if (next[path]) delete next[path];
                else next[path] = true;
                return next;
            });
        }

        function expandAllSections() { setCollapsed({}); }

        function collapseAllSections() {
            var next = {};
            treePaths.forEach(function (path) { next[path] = true; });
            setCollapsed(next);
        }

        var showTree = !!result.output && result.mode !== 'minify'
            && treeElements > 0 && result.output.length < 2000000;

        function run(mode) {
            if (!input.trim()) { setResult({ output: '', error: '', mode: mode, engine: '' }); return; }
            try {
                var output = formatXml(input, {
                    indent: parseInt(indent, 10) || 2,
                    collapse: flags.collapse,
                    stripComments: flags.stripComments,
                    minify: mode === 'minify'
                });
                setResult({
                    output: output,
                    error: xmlSyntaxError(input),
                    mode: mode,
                    engine: window.xmlFormatter ? 'xml-formatter' : 'built-in fallback'
                });
            } catch (error) {
                setResult({ output: '', error: errorMessage(error), mode: mode, engine: window.xmlFormatter ? 'xml-formatter' : 'built-in fallback' });
            }
        }

        /* Warm the engine on first open so the first Format is instant. */
        window.React.useEffect(function () {
            ensureXml().then(function () {
                if (input.trim()) run('format');
            }).catch(function () { /* fallback handles it */ });
        }, []);

        useDebouncedEffect(function () {
            if (input.trim()) run(result.mode || 'format');
            else setResult({ output: '', error: '', mode: result.mode || 'format', engine: '' });
        }, [input, indent, flags.collapse, flags.stripComments], 350);

        function copyOutput() {
            copyText(result.output).then(function (ok) { if (ok) markCopied('Copied'); });
        }

        function setOption(name, value) {
            setFlags(function (previous) {
                var next = Object.assign({}, previous);
                next[name] = value;
                return next;
            });
        }

        return h(Panel, {
            title: 'XML Formatter', icon: 'FileCode2', onClose: onClose,
            initW: 1000, initH: 640, storageKey: 'xmlfmt'
        },
            h('div', { style: TOOLBAR },
                h('label', { style: LABEL }, 'Indent',
                    h(Select, {
                        value: indent, onChange: setIndent, title: 'Indentation width',
                        options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '8', label: '8 spaces' }],
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h(Check, { checked: flags.collapse, onChange: function (value) { setOption('collapse', value); } }, 'Collapse inline text'),
                h(Check, { checked: flags.stripComments, onChange: function (value) { setOption('stripComments', value); } }, 'Strip comments'),
                h(Btn, { Icon: Icon, icon: 'Braces', primary: true, onClick: function () { run('format'); } }, 'Format'),
                h(Btn, { Icon: Icon, icon: 'Minimize2', onClick: function () { run('minify'); } }, 'Minify'),
                showTree && treePaths.length ? h(Btn, { Icon: Icon, icon: 'ChevronDown', onClick: expandAllSections, title: 'Expand all XML sections' }, 'Expand') : null,
                showTree && treePaths.length ? h(Btn, { Icon: Icon, icon: 'ChevronUp', onClick: collapseAllSections, title: 'Collapse all XML sections' }, 'Collapse') : null,
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, { Icon: Icon, icon: 'Copy', onClick: copyOutput, disabled: !result.output, title: 'Copy formatted XML' }, copied || 'Copy'),
                    h(Btn, { Icon: Icon, icon: 'Download', onClick: function () { downloadText(result.output, 'formatted.xml', 'application/xml'); }, disabled: !result.output, title: 'Download XML' }),
                    h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setInput(XML_SAMPLE); }, title: 'Load sample' }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); setResult({ output: '', error: '', mode: 'format', engine: '' }); }, title: 'Clear input' })
                )
            ),
            h(ErrorNote, null, result.error),
            h('div', { className: 'panel-body', style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' } },
                h(Pane, { title: 'Input', meta: input.length + ' chars · ' + lineCount(input) + ' lines', border: mobile, vertical: mobile },
                    h('textarea', {
                        value: input,
                        onChange: function (event) { setInput(event.target.value); },
                        placeholder: 'Paste XML or load the sample…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': 'XML input'
                    })
                ),
                h(Pane, {
                    title: result.mode === 'minify' ? 'Minified output' : 'Formatted output',
                    meta: result.output ? formatBytes(byteLength(result.output)) + (treeElements ? ' · ' + treeElements + ' tags' : '') : '',
                    border: false
                },
                    result.output
                        ? (showTree
                            ? h(XmlTree, { root: tree, Icon: Icon, light: light, collapsed: collapsed, onToggle: toggleSection })
                            : h('pre', { style: PRE, tabIndex: 0 }, result.output))
                        : h(EmptyHint, null,
                            h(Icon, { name: 'FileCode2', size: 22 }),
                            h('span', null, 'Formatted XML appears here.'),
                            h('span', { style: { fontSize: 11 } }, result.engine === 'built-in fallback' ? 'Using the built-in fallback formatter.' : 'Syntax is checked with the browser XML parser.')
                        )
                )
            ),
            h(Stats, null,
                h('span', null, 'Engine: ', h('b', { style: { color: 'var(--text2)' } }, result.engine || (window.xmlFormatter ? 'xml-formatter' : 'built-in fallback'))),
                h('span', null, 'Output: ', h('b', { style: { color: 'var(--text2)' } }, lineCount(result.output) + ' lines')),
                result.error ? h('span', { style: { color: 'var(--red)' } }, 'Validation issue') : h('span', { style: { color: 'var(--green)' } }, 'Well-formed')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       JSON TREE
       ══════════════════════════════════════════════════════════ */

    var JSON_TREE_COLORS = {
        dark: {
            key: '#9cdcfe', string: '#ce9178', number: '#b5cea8', boolean: '#4ec9b0',
            null: '#808080', punct: '#d4d4d4', muted: '#6b6b6b', search: '#f7c35a55'
        },
        light: {
            key: '#0550ae', string: '#0a7a0a', number: '#c7254e', boolean: '#0070c1',
            null: '#888888', punct: '#333333', muted: '#a0a0a0', search: '#f7c35a88'
        }
    };

    function jsonCollapsiblePaths(value, path, out) {
        var paths = out || [];
        var base = path || '';
        if (value === null || typeof value !== 'object') return paths;
        var keys = Array.isArray(value) ? value.map(function (_, index) { return index; }) : Object.keys(value);
        keys.forEach(function (key, index) {
            var child = value[key];
            var childPath = base ? base + '.' + index : String(index);
            if (child !== null && typeof child === 'object') {
                paths.push(childPath);
                jsonCollapsiblePaths(child, childPath, paths);
            }
        });
        return paths;
    }

    function jsonTreeRowStyle(depth, wrap) {
        return {
            display: 'flex', alignItems: 'flex-start', gap: 1, minHeight: 21,
            paddingLeft: 10 + depth * 16, paddingRight: 12,
            whiteSpace: wrap ? 'pre-wrap' : 'pre',
            wordBreak: wrap ? 'break-word' : 'normal',
            userSelect: 'text'
        };
    }

    function JsonTree(props) {
        var Icon = props.Icon;
        var theme = props.theme === 'light' ? 'light' : 'dark';
        var colors = JSON_TREE_COLORS[theme];
        var collapsed = props.collapsed || {};
        var onToggle = props.onToggle || function () { };
        var query = String(props.search || '').trim();
        var wrap = props.wrap !== false;
        var rows = [];
        var searchPattern = query ? new RegExp('(' + escapeRegExp(query) + ')', 'gi') : null;

        function highlight(text) {
            if (!searchPattern) return text;
            return String(text).split(searchPattern).map(function (part, index) {
                return index % 2
                    ? h('mark', { key: index, style: { background: colors.search, color: 'inherit', borderRadius: 2 } }, part)
                    : part;
            });
        }

        function pushRow(key, depth, content) {
            rows.push(h('div', { key: key, style: jsonTreeRowStyle(depth, wrap) }, content));
        }

        function spacer() { return h('span', { style: TREE_SPACER_STYLE }); }

        function toggleButton(path, isCollapsed) {
            return h('button', {
                type: 'button',
                onClick: function () { onToggle(path); },
                title: isCollapsed ? 'Expand section' : 'Collapse section',
                'aria-label': isCollapsed ? 'Expand section' : 'Collapse section',
                'aria-expanded': !isCollapsed,
                style: TREE_TOGGLE_STYLE
            }, h(Icon, { name: isCollapsed ? 'ChevronRight' : 'ChevronDown', size: 12 }));
        }

        function keyPrefix(label, isArrayItem) {
            if (label === undefined) return [];
            if (isArrayItem) {
                return [
                    h('span', { key: 'index', style: { color: colors.muted } }, String(label)),
                    h('span', { key: 'index-colon', style: { color: colors.punct } }, ': ')
                ];
            }
            return [
                h('span', { key: 'key-open', style: { color: xmlTagColor(label, theme === 'light') } }, '"'),
                h('span', { key: 'key', style: { color: xmlTagColor(label, theme === 'light') } }, highlight(String(label))),
                h('span', { key: 'key-close', style: { color: xmlTagColor(label, theme === 'light') } }, '"'),
                h('span', { key: 'key-colon', style: { color: colors.punct } }, ': ')
            ];
        }

        function valueNodes(value) {
            if (typeof value === 'string') {
                return [h('span', { key: 'value', style: { color: colors.string } }, highlight(JSON.stringify(value)))];
            }
            if (typeof value === 'number') {
                return [h('span', { key: 'value', style: { color: colors.number } }, highlight(String(value)))];
            }
            if (typeof value === 'boolean') {
                return [h('span', { key: 'value', style: { color: colors.boolean } }, highlight(String(value)))];
            }
            if (value === null) {
                return [h('span', { key: 'value', style: { color: colors.null } }, 'null')];
            }
            return [h('span', { key: 'value', style: { color: colors.punct } }, String(value))];
        }

        function renderValue(value, depth, path, label, isArrayItem, isLast) {
            var isContainer = value !== null && typeof value === 'object';
            var comma = isLast ? '' : ',';
            var prefix = keyPrefix(label, isArrayItem);

            if (!isContainer) {
                pushRow(path, depth, prefix.concat(valueNodes(value), [h('span', {
                    key: 'comma', style: { color: colors.punct }
                }, comma)]));
                return;
            }

            var isArray = Array.isArray(value);
            var keys = isArray
                ? value.map(function (_, index) { return index; })
                : Object.keys(value);
            var count = keys.length;
            var open = h('span', { key: 'open', style: { color: colors.punct } }, isArray ? '[' : '{');
            var close = h('span', { key: 'close', style: { color: colors.punct } }, isArray ? ']' : '}');

            if (!count) {
                pushRow(path, depth, prefix.concat([open, close, h('span', {
                    key: 'comma', style: { color: colors.punct }
                }, comma)]));
                return;
            }

            var isCollapsed = !!collapsed[path];
            if (isCollapsed) {
                pushRow(path, depth, [toggleButton(path, true)]
                    .concat(prefix, [
                        open,
                        h('span', { key: 'summary', style: { color: colors.muted, padding: '0 5px', fontStyle: 'italic' } },
                            '… ' + count + (isArray ? ' items' : ' keys')),
                        close,
                        h('span', { key: 'comma', style: { color: colors.punct } }, comma)
                    ]));
                return;
            }

            pushRow(path, depth, [toggleButton(path, false)].concat(prefix, [open]));
            keys.forEach(function (key, index) {
                var childPath = path ? path + '.' + index : String(index);
                renderValue(value[key], depth + 1, childPath, key, isArray, index === count - 1);
            });
            pushRow(path + '.close', depth, [spacer(), close, h('span', {
                key: 'comma', style: { color: colors.punct }
            }, comma)]);
        }

        var value = props.value;
        renderValue(value, 0, '', undefined, false, true);

        if (!rows.length) {
            return h(EmptyHint, null, h(Icon, { name: 'Braces', size: 22 }), h('span', null, 'Nothing to display.'));
        }
        return h('div', {
            style: {
                flex: 1, minHeight: '100%', width: '100%', overflow: 'auto', padding: '10px 0 14px',
                fontFamily: MONO, fontSize: 12, lineHeight: 1.7, color: colors.punct
            },
            tabIndex: 0
        }, rows);
    }

    /* ══════════════════════════════════════════════════════════
       YAML / SQL SYNTAX HIGHLIGHTING
       ══════════════════════════════════════════════════════════ */

    var YAML_KIND_COLORS = {
        dark: {
            key: '#9cdcfe', string: '#ce9178', number: '#b5cea8', boolean: '#4ec9b0',
            null: '#808080', comment: '#6a9955', punct: '#d4d4d4', anchor: '#c586c0',
            tag: '#4ec9b0', plain: '#d4d4d4'
        },
        light: {
            key: '#0550ae', string: '#a31515', number: '#098658', boolean: '#0070c1',
            null: '#888888', comment: '#008000', punct: '#333333', anchor: '#af00db',
            tag: '#0070c1', plain: '#333333'
        }
    };

    function yamlScalarKind(value) {
        if (/^(?:true|false|yes|no|on|off)$/i.test(value)) return 'boolean';
        if (/^(?:null|~)$/i.test(value)) return 'null';
        if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value)) return 'number';
        return 'string';
    }

    function yamlCommentIndex(value) {
        for (var index = 0; index < value.length; index++) {
            if (value[index] === '#' && (index === 0 || /\s/.test(value[index - 1]))) return index;
        }
        return -1;
    }

    function tokenizeYamlValue(value) {
        var segments = [];
        if (!value) return segments;
        var leading = /^\s*/.exec(value)[0];
        if (leading) {
            segments.push({ text: leading, kind: 'plain' });
            value = value.slice(leading.length);
        }
        if (!value) return segments;
        if (value[0] === '#') {
            segments.push({ text: value, kind: 'comment' });
            return segments;
        }

        if (value[0] === '"' || value[0] === "'") {
            var quoted = value[0] === '"'
                ? /^"(?:\\.|[^"\\])*"/.exec(value)
                : /^'(?:''|[^'])*'/.exec(value);
            if (quoted) {
                segments.push({ text: quoted[0], kind: 'string' });
                return segments.concat(tokenizeYamlValue(value.slice(quoted[0].length)));
            }
        }

        var special = /^([&*][^\s]+|![^\s]+)/.exec(value);
        if (special) {
            segments.push({ text: special[1], kind: value[0] === '!' ? 'tag' : 'anchor' });
            return segments.concat(tokenizeYamlValue(value.slice(special[1].length)));
        }

        var block = /^([|>][+-]?)(.*)$/.exec(value);
        if (block) {
            segments.push({ text: block[1], kind: 'punct' });
            return segments.concat(tokenizeYamlValue(block[2]));
        }

        var commentIndex = yamlCommentIndex(value);
        var core = value;
        var comment = '';
        if (commentIndex !== -1) {
            core = value.slice(0, commentIndex);
            comment = value.slice(commentIndex);
        }
        var trailing = /[ \t]*$/.exec(core)[0];
        if (trailing) core = core.slice(0, core.length - trailing.length);
        if (core) segments.push({ text: core, kind: yamlScalarKind(core) });
        if (trailing) segments.push({ text: trailing, kind: 'plain' });
        if (comment) segments.push({ text: comment, kind: 'comment' });
        return segments;
    }

    function tokenizeYamlLine(line) {
        var segments = [];
        var prefix = /^(\s*)(-\s+)?/.exec(line);
        var indent = prefix[1] || '';
        var dash = prefix[2] || '';
        if (indent) segments.push({ text: indent, kind: 'plain' });
        if (dash) segments.push({ text: dash, kind: 'punct' });
        var rest = line.slice((indent + dash).length);
        if (!rest) return segments;
        if (rest[0] === '#') {
            segments.push({ text: rest, kind: 'comment' });
            return segments;
        }
        var marker = /^(---|\.\.\.)\s*(#.*)?$/.exec(rest);
        if (marker) {
            segments.push({ text: marker[1], kind: 'punct' });
            var tail = rest.slice(marker[1].length);
            if (tail) segments.push({ text: tail, kind: marker[2] ? 'comment' : 'plain' });
            return segments;
        }
        if (rest[0] === '{' || rest[0] === '[') {
            segments.push({ text: rest, kind: 'string' });
            return segments;
        }
        var keyMatch = /^((?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^:#][^:]*?))[ \t]*:(?=[ \t]|$)([ \t]*)(.*)$/.exec(rest);
        if (keyMatch) {
            segments.push({ text: keyMatch[1], kind: 'key' });
            segments.push({ text: ':', kind: 'punct' });
            if (keyMatch[2]) segments.push({ text: keyMatch[2], kind: 'plain' });
            return segments.concat(tokenizeYamlValue(keyMatch[3]));
        }
        return segments.concat(tokenizeYamlValue(rest));
    }

    function YamlView(props) {
        var colors = YAML_KIND_COLORS[props.light ? 'light' : 'dark'];
        var lines = String(props.text || '').split('\n');
        var nodes = [];
        var blockIndent = -1;

        lines.forEach(function (line, lineIndex) {
            var indent = /^\s*/.exec(line)[0].length;
            var inBlock = false;
            if (blockIndent >= 0) {
                if (!line.trim() || indent > blockIndent) inBlock = true;
                else blockIndent = -1;
            }
            var segments;
            if (inBlock) {
                segments = [{ text: line, kind: line.trim() ? 'string' : 'plain' }];
            } else {
                segments = tokenizeYamlLine(line);
                if (/:\s*[|>][+-]?\s*(?:#.*)?$/.test(line) || /^\s*-\s*[|>][+-]?\s*(?:#.*)?$/.test(line)) {
                    blockIndent = indent;
                }
            }
            segments.forEach(function (segment, segmentIndex) {
                if (!segment.text) return;
                nodes.push(h('span', {
                    key: lineIndex + '-' + segmentIndex,
                    style: {
                        color: colors[segment.kind] || colors.plain,
                        fontStyle: segment.kind === 'comment' ? 'italic' : undefined
                    }
                }, segment.text));
            });
            if (lineIndex < lines.length - 1) nodes.push('\n');
        });

        return h('pre', {
            style: Object.assign({}, PRE, {
                whiteSpace: 'pre', overflowX: 'auto', wordBreak: 'normal', color: colors.plain
            }),
            tabIndex: 0
        }, nodes);
    }

    var SQL_KEYWORDS = {};
    ('add all alter and any as asc backup begin between by case check column commit constraint create cross database default delete desc distinct distribute drop else elseif end exec exists fetch foreign from full grant group having if in index inner insert into is join key lateral left like limit matched merge natural next not null offset on only or order outer over partition pivot primary procedure qualify recursive returning revoke right rollback rownum select set sort table then top truncate union unique unpivot update using values view when where window with')
        .split(' ').forEach(function (keyword) { SQL_KEYWORDS[keyword] = true; });

    var SQL_KIND_COLORS = {
        dark: {
            keyword: '#569cd6', string: '#ce9178', number: '#b5cea8', comment: '#6a9955',
            function: '#dcdcaa', plain: '#d4d4d4'
        },
        light: {
            keyword: '#0000ff', string: '#a31515', number: '#098658', comment: '#008000',
            function: '#795e26', plain: '#333333'
        }
    };

    function tokenizeSql(text) {
        var source = String(text || '');
        var pattern = /(--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?\b|\b[A-Za-z_][\w$]*\b)/g;
        var segments = [];
        var lastIndex = 0;
        var match;
        while ((match = pattern.exec(source)) !== null) {
            if (match.index > lastIndex) {
                segments.push({ text: source.slice(lastIndex, match.index), kind: 'plain' });
            }
            var token = match[0];
            var kind = 'plain';
            if (/^--|^\/\*/.test(token)) kind = 'comment';
            else if (/^['"`]/.test(token)) kind = 'string';
            else if (/^\d/.test(token)) kind = 'number';
            else if (SQL_KEYWORDS[token.toLowerCase()]) kind = 'keyword';
            else if (/^\s*\(/.test(source.slice(pattern.lastIndex))) kind = 'function';
            segments.push({ text: token, kind: kind });
            lastIndex = pattern.lastIndex;
        }
        if (lastIndex < source.length) segments.push({ text: source.slice(lastIndex), kind: 'plain' });
        return segments;
    }

    function SqlView(props) {
        var colors = SQL_KIND_COLORS[props.light ? 'light' : 'dark'];
        var segments = tokenizeSql(props.text);
        return h('pre', {
            style: Object.assign({}, PRE, { color: colors.plain }),
            tabIndex: 0
        }, segments.map(function (segment, index) {
            return h('span', {
                key: index,
                style: {
                    color: colors[segment.kind] || colors.plain,
                    fontWeight: segment.kind === 'keyword' ? 600 : undefined,
                    fontStyle: segment.kind === 'comment' ? 'italic' : undefined
                }
            }, segment.text);
        }));
    }

    /* ══════════════════════════════════════════════════════════
       YAML <-> JSON CONVERTER
       ══════════════════════════════════════════════════════════ */

    var YAML_SAMPLE = 'service: daily\nversion: 1.0\nfeatures:\n  - xml-formatter\n  - yaml-json\n  - regex-tester\n  - sql-formatter\n  - api-tester\nsettings:\n  offline: true\n  theme: dark\n';

    function YamlJsonConverter(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var mobile = useCompact();

        var directionPair = useState('y2j');
        var direction = directionPair[0], setDirection = directionPair[1];
        var draftPair = useState(function () {
            return { y2j: lsGet('daily_yaml2json_input', ''), j2y: lsGet('daily_json2yaml_input', '') };
        });
        var drafts = draftPair[0], setDrafts = draftPair[1];
        var indentPair = useDraft('daily_yaml_indent', '2');
        var indent = indentPair[0], setIndent = indentPair[1];
        var optionPair = useState({ sortKeys: false, flowStyle: false });
        var options = optionPair[0], setOptions = optionPair[1];
        var state = useState({ output: '', error: '', warning: '' });
        var result = state[0], setResult = state[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var useMemo = window.React.useMemo;
        var light = useBodyLight();
        var viewPair = useState('tree');
        var outputView = viewPair[0], setOutputView = viewPair[1];
        var collapsedPair = useState({});
        var collapsed = collapsedPair[0], setCollapsed = collapsedPair[1];

        var input = drafts[direction];
        function setInput(value) {
            setDrafts(function (previous) {
                var next = Object.assign({}, previous);
                next[direction] = value;
                return next;
            });
        }

        window.React.useEffect(function () { lsSet('daily_yaml2json_input', drafts.y2j); }, [drafts.y2j]);
        window.React.useEffect(function () { lsSet('daily_json2yaml_input', drafts.j2y); }, [drafts.j2y]);

        function convert() {
            if (!input.trim()) { setResult({ output: '', error: '', warning: '' }); return; }
            ensureYaml().then(function () {
                var yaml = window.jsyaml;
                var width = parseInt(indent, 10) || 2;
                if (direction === 'y2j') {
                    var documents = yaml.loadAll(input);
                    var value = documents.length === 1 ? documents[0] : documents;
                    setResult({
                        output: JSON.stringify(value, null, width),
                        error: '',
                        warning: documents.length > 1 ? documents.length + ' YAML documents converted to a JSON array.' : ''
                    });
                } else {
                    var parsed = JSON.parse(input);
                    setResult({
                        output: yaml.dump(parsed, {
                            indent: width,
                            lineWidth: -1,
                            noRefs: true,
                            sortKeys: options.sortKeys,
                            flowLevel: options.flowStyle ? 0 : -1
                        }),
                        error: '',
                        warning: ''
                    });
                }
            }).catch(function (error) {
                setResult({ output: '', error: errorMessage(error), warning: '' });
            });
        }

        useDebouncedEffect(convert, [input, direction, indent, options.sortKeys, options.flowStyle], 300);

        function swap() {
            if (!result.output) return;
            var next = direction === 'y2j' ? 'j2y' : 'y2j';
            setDrafts(function (previous) {
                var copy = Object.assign({}, previous);
                copy[next] = result.output;
                return copy;
            });
            setDirection(next);
            setResult({ output: '', error: '', warning: '' });
        }

        function setOption(name, value) {
            setOptions(function (previous) {
                var next = Object.assign({}, previous);
                next[name] = value;
                return next;
            });
        }

        var isYaml = direction === 'y2j';

        var treeValue = useMemo(function () {
            if (!result.output || direction !== 'y2j' || result.output.length >= 2000000) return undefined;
            try { return JSON.parse(result.output); } catch (error) { return undefined; }
        }, [result.output, direction]);
        var treePaths = useMemo(function () {
            if (treeValue === undefined || treeValue === null || typeof treeValue !== 'object') return [];
            var paths = jsonCollapsiblePaths(treeValue);
            var keys = Array.isArray(treeValue) ? treeValue : Object.keys(treeValue);
            if (keys.length && paths.indexOf('') === -1) paths.unshift('');
            return paths;
        }, [treeValue]);
        var showTree = isYaml && treeValue !== undefined && result.output.length < 2000000;

        /* A new conversion resets section state so fresh output starts expanded. */
        window.React.useEffect(function () { setCollapsed({}); }, [result.output]);

        function toggleSection(path) {
            setCollapsed(function (previous) {
                var next = Object.assign({}, previous);
                if (next[path]) delete next[path];
                else next[path] = true;
                return next;
            });
        }

        function collapseAllSections() {
            var next = {};
            treePaths.forEach(function (path) { next[path] = true; });
            setCollapsed(next);
        }

        return h(Panel, {
            title: isYaml ? 'YAML → JSON' : 'JSON → YAML', icon: 'ArrowLeftRight', onClose: onClose,
            initW: 1000, initH: 640, storageKey: 'yamljson'
        },
            h('div', { style: TOOLBAR },
                h(Btn, {
                    Icon: Icon, icon: 'ArrowLeftRight',
                    onClick: function () { setDirection(isYaml ? 'j2y' : 'y2j'); },
                    title: 'Switch conversion direction'
                }, isYaml ? 'YAML → JSON' : 'JSON → YAML'),
                h('label', { style: LABEL }, 'Indent',
                    h(Select, {
                        value: indent, onChange: setIndent, title: 'Indentation width',
                        options: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: '8', label: '8 spaces' }],
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                !isYaml && h(Check, { checked: options.sortKeys, onChange: function (value) { setOption('sortKeys', value); } }, 'Sort keys'),
                !isYaml && h(Check, { checked: options.flowStyle, onChange: function (value) { setOption('flowStyle', value); } }, 'Flow style'),
                h(Btn, { Icon: Icon, icon: 'ArrowLeftRight', primary: true, onClick: swap, disabled: !result.output, title: 'Use the output as the new input' }, 'Swap'),
                showTree ? h(Btn, { Icon: Icon, icon: 'ListTree', primary: outputView === 'tree', onClick: function () { setOutputView('tree'); }, title: 'Collapsible tree view' }, 'Tree') : null,
                showTree ? h(Btn, { Icon: Icon, icon: 'AlignLeft', primary: outputView === 'text', onClick: function () { setOutputView('text'); }, title: 'Plain text view' }, 'Text') : null,
                showTree && outputView === 'tree' && treePaths.length ? h(Btn, { Icon: Icon, icon: 'ChevronDown', onClick: function () { setCollapsed({}); }, title: 'Expand all JSON sections' }, 'Expand') : null,
                showTree && outputView === 'tree' && treePaths.length ? h(Btn, { Icon: Icon, icon: 'ChevronUp', onClick: collapseAllSections, title: 'Collapse all JSON sections' }, 'Collapse') : null,
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, { Icon: Icon, icon: 'Copy', onClick: function () { copyText(result.output).then(function (ok) { if (ok) markCopied('Copied'); }); }, disabled: !result.output, title: 'Copy output' }, copied || 'Copy'),
                    h(Btn, { Icon: Icon, icon: 'Download', onClick: function () { downloadText(result.output, isYaml ? 'converted.json' : 'converted.yaml', isYaml ? 'application/json' : 'text/yaml'); }, disabled: !result.output, title: 'Download output' }),
                    h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setInput(isYaml ? YAML_SAMPLE : '{"service":"daily","features":["xml","yaml","regex","sql","api"],"offline":true}'); }, title: 'Load sample' }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); setResult({ output: '', error: '', warning: '' }); }, title: 'Clear input' })
                )
            ),
            h(ErrorNote, null, result.error),
            h(InfoNote, null, result.warning),
            h('div', { className: 'panel-body', style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' } },
                h(Pane, { title: isYaml ? 'YAML input' : 'JSON input', meta: input.length + ' chars · ' + lineCount(input) + ' lines', border: mobile, vertical: mobile },
                    h('textarea', {
                        value: input,
                        onChange: function (event) { setInput(event.target.value); },
                        placeholder: isYaml ? 'Paste YAML…' : 'Paste JSON…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': isYaml ? 'YAML input' : 'JSON input'
                    })
                ),
                h(Pane, {
                    title: isYaml ? 'JSON output' : 'YAML output',
                    meta: result.output ? formatBytes(byteLength(result.output)) + (showTree && treePaths.length ? ' · ' + treePaths.length + ' sections' : '') : '',
                    border: false
                },
                    result.output
                        ? (isYaml
                            ? (showTree && outputView === 'tree'
                                ? h(JsonTree, {
                                    value: treeValue, Icon: Icon, theme: light ? 'light' : 'dark',
                                    collapsed: collapsed, onToggle: toggleSection
                                })
                                : h('pre', { style: PRE, tabIndex: 0 }, result.output))
                            : (result.output.length < 2000000
                                ? h(YamlView, { text: result.output, light: light })
                                : h('pre', { style: PRE, tabIndex: 0 }, result.output)))
                        : h(EmptyHint, null,
                            h(Icon, { name: 'ArrowLeftRight', size: 22 }),
                            h('span', null, 'Converted output appears here.'),
                            h('span', { style: { fontSize: 11 } }, 'Conversion runs locally in your browser.')
                        )
                )
            ),
            h(Stats, null,
                h('span', null, 'Engine: ', h('b', { style: { color: 'var(--text2)' } }, window.jsyaml ? 'js-yaml' : 'loading')),
                h('span', null, 'Output: ', h('b', { style: { color: 'var(--text2)' } }, lineCount(result.output) + ' lines')),
                h('span', { style: { color: 'var(--green)' } }, 'Runs offline after first load')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       REGEX TESTER
       ══════════════════════════════════════════════════════════ */

    var REGEX_FLAG_LIST = ['g', 'i', 'm', 's', 'u', 'y'];
    var REGEX_PRESETS = [
        { label: 'Email', pattern: '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}', flags: 'gi' },
        { label: 'URL', pattern: 'https?:\\/\\/[^\\s"\'<>]+', flags: 'gi' },
        { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', flags: 'g' },
        { label: 'Date (YYYY-MM-DD)', pattern: '\\b\\d{4}-\\d{2}-\\d{2}\\b', flags: 'g' },
        { label: 'Hex colour', pattern: '#(?:[0-9a-fA-F]{3}){1,2}\\b', flags: 'g' },
        { label: 'Semantic version', pattern: '\\bv?\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?\\b', flags: 'g' },
        { label: 'HTML tag', pattern: '<\\/?[a-zA-Z][^>]*>', flags: 'g' },
        { label: 'UUID', pattern: '\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b', flags: 'g' },
        { label: 'Whitespace run', pattern: '\\s+', flags: 'g' }
    ];
    var REGEX_SAMPLE = 'Contact ada@example.com or grace@navy.mil.\nDocs: https://developer.mozilla.org/en-US/docs/Web/JavaScript\nVersion 1.2.3 shipped on 2026-12-07. Colour: #4f8ef7';

    function positionAt(text, index) {
        var before = text.slice(0, index);
        var line = before.split('\n').length;
        var column = index - (before.lastIndexOf('\n') + 1) + 1;
        return { line: line, column: column };
    }

    function collectMatches(pattern, flags, text) {
        if (!pattern) return { regex: null, matches: [], error: '' };
        try {
            var regex = new RegExp(pattern, flags);
            var global = new RegExp(pattern, flags.indexOf('g') === -1 ? flags + 'g' : flags);
            var matches = [];
            var match;
            var guard = 0;
            while ((match = global.exec(text)) !== null) {
                matches.push(match);
                if (match[0] === '') global.lastIndex += 1;
                if (++guard >= 5000) break;
            }
            return { regex: regex, matches: matches, error: '' };
        } catch (error) {
            return { regex: null, matches: [], error: errorMessage(error) };
        }
    }

    function RegexTester(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();

        var patternPair = useDraft('daily_regex_pattern', '');
        var pattern = patternPair[0], setPattern = patternPair[1];
        var textPair = useDraft('daily_regex_text', '');
        var text = textPair[0], setText = textPair[1];
        var replacementPair = useDraft('daily_regex_replacement', '');
        var replacement = replacementPair[0], setReplacement = replacementPair[1];
        var flagsPair = useDraft('daily_regex_flags', 'g');
        var flagString = flagsPair[0], setFlagString = flagsPair[1];
        var replacePair = useState(false);
        var showReplace = replacePair[0], setShowReplace = replacePair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var analysis = useMemo(function () { return collectMatches(pattern, flagString, text); }, [pattern, flagString, text]);
        var matches = analysis.matches;
        var regex = analysis.regex;

        function toggleFlag(flag) {
            var next = flagString.indexOf(flag) === -1 ? flagString + flag : flagString.replace(flag, '');
            setFlagString(REGEX_FLAG_LIST.filter(function (item) { return next.indexOf(item) !== -1; }).join(''));
        }

        var highlighted = useMemo(function () {
            if (!text || !regex || analysis.error) return null;
            var global;
            try { global = new RegExp(regex.source, regex.flags.indexOf('g') === -1 ? regex.flags + 'g' : regex.flags); }
            catch (error) { return null; }
            var parts = [];
            var cursor = 0;
            var count = 0;
            var match;
            while ((match = global.exec(text)) !== null) {
                if (match.index > cursor) parts.push(text.slice(cursor, match.index));
                if (match[0] === '') {
                    parts.push(h('mark', { key: 'm' + count, title: 'Zero-length match', style: { background: 'var(--amber)', color: '#111', borderRadius: 2, padding: '0 1px' } }, '\u200b'));
                    cursor = match.index;
                    global.lastIndex += 1;
                } else {
                    parts.push(h('mark', {
                        key: 'm' + count,
                        style: { background: 'rgba(247,195,90,.35)', color: 'inherit', borderRadius: 2, outline: '1px solid rgba(247,195,90,.65)' }
                    }, match[0]));
                    cursor = match.index + match[0].length;
                }
                if (++count >= 5000) break;
            }
            if (cursor < text.length) parts.push(text.slice(cursor));
            return parts;
        }, [text, regex, analysis.error]);

        var replaceResult = useMemo(function () {
            if (!regex || !text) return { output: '', error: '' };
            try { return { output: text.replace(regex, replacement), error: '' }; }
            catch (error) { return { output: '', error: errorMessage(error) }; }
        }, [regex, text, replacement]);

        function applyPreset(value) {
            var preset = REGEX_PRESETS[parseInt(value, 10)];
            if (!preset) return;
            setPattern(preset.pattern);
            setFlagString(preset.flags);
        }

        return h(Panel, {
            title: 'Regex Tester', icon: 'Regex', onClose: onClose,
            initW: 1020, initH: 690, storageKey: 'regextest'
        },
            h('div', { style: TOOLBAR },
                h('div', {
                    style: {
                        display: 'flex', alignItems: 'center', flex: '1 1 280px', minWidth: 190,
                        background: 'var(--bg3)', border: '1px solid ' + (analysis.error ? 'var(--red)' : 'var(--border)'),
                        borderRadius: 8, padding: '0 8px', fontFamily: MONO, fontSize: 12
                    }
                },
                    h('span', { style: { color: 'var(--text3)', paddingRight: 4 } }, '/'),
                    h('input', {
                        value: pattern,
                        onChange: function (event) { setPattern(event.target.value); },
                        placeholder: 'pattern',
                        spellCheck: false,
                        'aria-label': 'Regular expression pattern',
                        style: { flex: 1, minWidth: 0, background: 'none', border: 'none', outline: 'none', color: 'var(--text)', fontFamily: MONO, fontSize: 12, padding: '7px 0' }
                    }),
                    h('span', { style: { color: 'var(--text3)', paddingLeft: 4 } }, '/' + flagString)
                ),
                h(Select, {
                    value: '', onChange: applyPreset, title: 'Pattern library',
                    options: [{ value: '', label: 'Patterns…' }].concat(REGEX_PRESETS.map(function (preset, index) { return { value: String(index), label: preset.label }; })),
                    style: { width: 130, padding: '5px 8px' }
                }),
                h('div', { style: { display: 'flex', gap: 2, alignItems: 'center' } },
                    REGEX_FLAG_LIST.map(function (flag) {
                        var active = flagString.indexOf(flag) !== -1;
                        return h('button', {
                            key: flag, type: 'button', onClick: function () { toggleFlag(flag); },
                            title: 'Toggle ' + flag + ' flag',
                            'aria-pressed': active,
                            style: {
                                width: 24, height: 24, borderRadius: 5, fontFamily: MONO, fontSize: 11,
                                cursor: 'pointer', border: '1px solid ' + (active ? 'var(--blue)' : 'var(--border)'),
                                background: active ? 'var(--blue-dim)' : 'var(--bg3)',
                                color: active ? 'var(--blue)' : 'var(--text3)', padding: 0
                            }
                        }, flag);
                    })
                ),
                h(Check, { checked: showReplace, onChange: setShowReplace }, 'Replace'),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Copy', disabled: !text, title: 'Copy highlighted matches',
                        onClick: function () {
                            copyText(matches.map(function (match) { return match[0]; }).join('\n')).then(function (ok) { if (ok) markCopied('Copied'); });
                        }
                    }, copied || 'Matches'),
                    h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setText(REGEX_SAMPLE); }, title: 'Load sample text' }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setPattern(''); setText(''); setReplacement(''); }, title: 'Clear' })
                )
            ),
            h(ErrorNote, null, analysis.error ? 'Invalid regular expression: ' + analysis.error : ''),
            showReplace && h('div', {
                style: {
                    display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px',
                    background: 'var(--bg4)', borderBottom: '1px solid var(--border)', flexShrink: 0
                }
            },
                h('span', { style: Object.assign({ whiteSpace: 'nowrap' }, LABEL) }, 'Replace with'),
                h('input', {
                    value: replacement,
                    onChange: function (event) { setReplacement(event.target.value); },
                    placeholder: 'Replacement — $1, $2, $<name>…',
                    spellCheck: false,
                    style: Object.assign({}, INPUT, { flex: 1, fontFamily: MONO })
                })
            ),
            h('div', { className: 'panel-body', style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' } },
                h(Pane, { title: 'Test text', meta: text.length + ' chars · ' + lineCount(text) + ' lines', border: mobile, vertical: mobile },
                    h('textarea', {
                        value: text,
                        onChange: function (event) { setText(event.target.value); },
                        placeholder: 'Paste the text you want to test…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': 'Test text'
                    })
                ),
                h(Pane, { title: 'Results', meta: matches.length + (matches.length === 1 ? ' match' : ' matches'), border: false },
                    h('div', { style: { flex: showReplace ? '0 0 auto' : 1, minHeight: 0, display: 'flex', flexDirection: 'column', borderBottom: showReplace ? '1px solid var(--border)' : 'none' } },
                        highlighted && highlighted.length
                            ? h('pre', { style: Object.assign({}, PRE, { whiteSpace: 'pre-wrap' }), tabIndex: 0 }, highlighted)
                            : h(EmptyHint, null,
                                h(Icon, { name: 'Regex', size: 22 }),
                                h('span', null, pattern ? (text ? 'No matches.' : 'Add test text to see matches.') : 'Enter a pattern or choose a preset.'),
                                h('span', { style: { fontSize: 11 } }, 'Highlighting shows every match found for the pattern.')
                            )
                    ),
                    showReplace && h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
                        h('div', { style: PANE_HDR }, h('span', { style: { color: 'var(--text2)', fontWeight: 600 } }, 'Replacement preview'), h('span', { style: { marginLeft: 'auto' } }, 'respects flags')),
                        replaceResult.error
                            ? h(ErrorNote, null, replaceResult.error)
                            : h('pre', { style: PRE, tabIndex: 0 }, replaceResult.output || h('span', { style: { color: 'var(--text3)' } }, 'Replacement preview appears here.'))
                    )
                )
            ),
            matches.length > 0 && h('div', {
                style: {
                    maxHeight: 150, overflow: 'auto', borderTop: '1px solid var(--border)',
                    background: 'var(--bg2)', flexShrink: 0, padding: '4px 10px'
                }
            },
                matches.slice(0, 200).map(function (match, index) {
                    var at = positionAt(text, match.index);
                    var groups = match.slice(1).map(function (group, groupIndex) {
                        return 'g' + (groupIndex + 1) + '=' + (group === undefined ? '∅' : group);
                    });
                    if (match.groups) {
                        Object.keys(match.groups).forEach(function (name) {
                            groups.push(name + '=' + (match.groups[name] === undefined ? '∅' : match.groups[name]));
                        });
                    }
                    return h('div', {
                        key: index,
                        style: {
                            display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 11,
                            padding: '3px 0', borderBottom: '1px solid var(--border)', fontFamily: MONO
                        }
                    },
                        h('span', { style: { color: 'var(--text3)', flexShrink: 0, minWidth: 62 } }, at.line + ':' + at.column),
                        h('span', { style: { color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '45%' } }, match[0] || '∅'),
                        h('span', { style: { color: 'var(--text3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, groups.join('  '))
                    );
                })
            ),
            h(Stats, null,
                h('span', null, 'Matches: ', h('b', { style: { color: 'var(--text2)' } }, String(matches.length))),
                h('span', null, 'Flags: ', h('b', { style: { color: 'var(--text2)' } }, flagString || 'none')),
                h('span', { style: { marginLeft: 'auto' } }, 'Runs entirely in your browser')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       SQL FORMATTER
       ══════════════════════════════════════════════════════════ */

    var SQL_DIALECTS = [
        { value: 'sql', label: 'Standard SQL' }, { value: 'mysql', label: 'MySQL' },
        { value: 'mariadb', label: 'MariaDB' }, { value: 'postgresql', label: 'PostgreSQL' },
        { value: 'sqlite', label: 'SQLite' }, { value: 'transactsql', label: 'SQL Server (T-SQL)' },
        { value: 'plsql', label: 'Oracle PL/SQL' }, { value: 'bigquery', label: 'BigQuery' },
        { value: 'snowflake', label: 'Snowflake' }, { value: 'redshift', label: 'Redshift' },
        { value: 'spark', label: 'Spark SQL' }, { value: 'trino', label: 'Trino' },
        { value: 'hive', label: 'Hive' }, { value: 'db2', label: 'DB2' },
        { value: 'n1ql', label: 'Couchbase N1QL' }
    ];
    var SQL_SAMPLE = "select u.id,u.name,count(o.id) as order_count,sum(o.total) as revenue from users u left join orders o on o.user_id=u.id where u.created_at>='2026-01-01' and o.status in ('paid','shipped') group by u.id,u.name having count(o.id)>0 order by revenue desc limit 25;";

    function SqlFormatter(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var mobile = useCompact();

        var inputPair = useDraft('daily_sql_input', '');
        var input = inputPair[0], setInput = inputPair[1];
        var dialectPair = useDraft('daily_sql_dialect', 'sql');
        var dialect = dialectPair[0], setDialect = dialectPair[1];
        var casePair = useDraft('daily_sql_case', 'upper');
        var keywordCase = casePair[0], setKeywordCase = casePair[1];
        var indentPair = useDraft('daily_sql_indent', '2');
        var indent = indentPair[0], setIndent = indentPair[1];
        var state = useState({ output: '', error: '', engine: '' });
        var result = state[0], setResult = state[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var light = useBodyLight();

        function run() {
            if (!input.trim()) { setResult({ output: '', error: '', engine: '' }); return; }
            ensureSql().then(function () {
                var formatter = window.sqlFormatter;
                var output = formatter.format(input, {
                    language: dialect,
                    keywordCase: keywordCase,
                    tabWidth: parseInt(indent, 10) || 2,
                    linesBetweenQueries: 1,
                    denseOperators: false,
                    logicalOperatorNewline: 'before'
                });
                setResult({ output: output, error: '', engine: 'sql-formatter' });
            }).catch(function (error) {
                setResult({ output: '', error: errorMessage(error), engine: '' });
            });
        }

        window.React.useEffect(function () {
            ensureSql().then(function () { if (input.trim()) run(); }).catch(function () { });
        }, []);

        useDebouncedEffect(run, [input, dialect, keywordCase, indent], 350);

        return h(Panel, {
            title: 'SQL Formatter', icon: 'Database', onClose: onClose,
            initW: 1020, initH: 660, storageKey: 'sqlfmt'
        },
            h('div', { style: TOOLBAR },
                h('label', { style: LABEL }, 'Dialect',
                    h(Select, {
                        value: dialect, onChange: setDialect, title: 'SQL dialect',
                        options: SQL_DIALECTS, style: { width: 160, padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'Keywords',
                    h(Select, {
                        value: keywordCase, onChange: setKeywordCase, title: 'Keyword case',
                        options: [{ value: 'upper', label: 'UPPER' }, { value: 'lower', label: 'lower' }, { value: 'preserve', label: 'Preserve' }],
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'Indent',
                    h(Select, {
                        value: indent, onChange: setIndent, title: 'Indentation width',
                        options: [{ value: '2', label: '2' }, { value: '4', label: '4' }, { value: '8', label: '8' }],
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h(Btn, { Icon: Icon, icon: 'Play', primary: true, onClick: run, disabled: !input.trim() }, 'Format'),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, { Icon: Icon, icon: 'Copy', onClick: function () { copyText(result.output).then(function (ok) { if (ok) markCopied('Copied'); }); }, disabled: !result.output, title: 'Copy formatted SQL' }, copied || 'Copy'),
                    h(Btn, { Icon: Icon, icon: 'Download', onClick: function () { downloadText(result.output, 'formatted.sql', 'text/plain'); }, disabled: !result.output, title: 'Download SQL' }),
                    h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setInput(SQL_SAMPLE); }, title: 'Load sample' }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); setResult({ output: '', error: '', engine: '' }); }, title: 'Clear input' })
                )
            ),
            h(ErrorNote, null, result.error),
            h('div', { className: 'panel-body', style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' } },
                h(Pane, { title: 'SQL input', meta: input.length + ' chars · ' + lineCount(input) + ' lines', border: mobile, vertical: mobile },
                    h('textarea', {
                        value: input,
                        onChange: function (event) { setInput(event.target.value); },
                        placeholder: 'Paste a SQL query…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': 'SQL input'
                    })
                ),
                h(Pane, { title: 'Formatted SQL', meta: result.output ? formatBytes(byteLength(result.output)) : '', border: false },
                    result.output
                        ? (result.output.length < 2000000
                            ? h(SqlView, { text: result.output, light: light })
                            : h('pre', { style: PRE, tabIndex: 0 }, result.output))
                        : h(EmptyHint, null,
                            h(Icon, { name: 'Database', size: 22 }),
                            h('span', null, 'Formatted SQL appears here.'),
                            h('span', { style: { fontSize: 11 } }, 'Supports dialect-aware keyword casing and indentation.')
                        )
                )
            ),
            h(Stats, null,
                h('span', null, 'Engine: ', h('b', { style: { color: 'var(--text2)' } }, result.engine || (window.sqlFormatter ? 'sql-formatter' : 'loading'))),
                h('span', null, 'Dialect: ', h('b', { style: { color: 'var(--text2)' } }, (SQL_DIALECTS.find(function (item) { return item.value === dialect; }) || {}).label || dialect)),
                h('span', { style: { marginLeft: 'auto' } }, 'Runs locally in your browser')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       API REQUEST TESTER
       ══════════════════════════════════════════════════════════ */

    var API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
    var API_BODY_TYPES = [
        { value: 'none', label: 'No body' },
        { value: 'json', label: 'JSON' },
        { value: 'text', label: 'Text' },
        { value: 'xml', label: 'XML' },
        { value: 'form', label: 'Form URL-encoded' }
    ];
    var API_SAMPLE = 'https://jsonplaceholder.typicode.com/todos/1';

    function defaultApiDraft() {
        return {
            method: 'GET',
            url: '',
            params: [],
            headers: [{ id: newId(), enabled: true, key: 'Accept', value: 'application/json' }],
            bodyType: 'none',
            body: '',
            auth: { type: 'none', token: '', username: '', password: '' },
            timeout: '30'
        };
    }

    function loadApiDraft() {
        try {
            var saved = JSON.parse(lsGet('daily_api_draft', 'null'));
            if (!saved || typeof saved !== 'object') return defaultApiDraft();
            var base = defaultApiDraft();
            return {
                method: API_METHODS.indexOf(saved.method) !== -1 ? saved.method : base.method,
                url: typeof saved.url === 'string' ? saved.url : '',
                params: Array.isArray(saved.params) ? saved.params.map(function (row) {
                    return { id: row.id || newId(), enabled: row.enabled !== false, key: String(row.key || ''), value: String(row.value || '') };
                }) : [],
                headers: Array.isArray(saved.headers) ? saved.headers.map(function (row) {
                    return { id: row.id || newId(), enabled: row.enabled !== false, key: String(row.key || ''), value: String(row.value || '') };
                }) : base.headers,
                bodyType: API_BODY_TYPES.some(function (item) { return item.value === saved.bodyType; }) ? saved.bodyType : 'none',
                body: typeof saved.body === 'string' ? saved.body : '',
                auth: {
                    type: ['none', 'bearer', 'basic'].indexOf(saved.auth && saved.auth.type) !== -1 ? saved.auth.type : 'none',
                    token: (saved.auth && saved.auth.token) || '',
                    username: (saved.auth && saved.auth.username) || '',
                    password: (saved.auth && saved.auth.password) || ''
                },
                timeout: String(parseInt(saved.timeout, 10) > 0 ? parseInt(saved.timeout, 10) : 30)
            };
        } catch (error) {
            return defaultApiDraft();
        }
    }

    function loadHistory() {
        try {
            var saved = JSON.parse(lsGet('daily_api_history', '[]'));
            return Array.isArray(saved) ? saved.slice(0, 30) : [];
        } catch (error) { return []; }
    }

    function normalizeUrl(raw) {
        var value = String(raw || '').trim();
        if (!value) throw new Error('Enter a request URL.');
        if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
            var localhost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(\/|$)/i.test(value);
            value = (localhost ? 'http://' : 'https://') + value;
        }
        return value;
    }

    function buildRequestUrl(draft) {
        var url = new URL(normalizeUrl(draft.url));
        (draft.params || []).forEach(function (row) {
            if (!row.enabled || !row.key.trim()) return;
            url.searchParams.append(row.key, row.value);
        });
        return url.toString();
    }

    function base64Encode(value) {
        var bytes = new TextEncoder().encode(value);
        var binary = '';
        for (var index = 0; index < bytes.length; index++) binary += String.fromCharCode(bytes[index]);
        return btoa(binary);
    }

    function buildHeaders(draft) {
        var headers = {};
        (draft.headers || []).forEach(function (row) {
            if (!row.enabled || !row.key.trim()) return;
            headers[row.key.trim()] = row.value;
        });
        var auth = draft.auth || {};
        var hasAuth = Object.keys(headers).some(function (key) { return key.toLowerCase() === 'authorization'; });
        if (!hasAuth) {
            if (auth.type === 'bearer' && auth.token) headers.Authorization = 'Bearer ' + auth.token;
            else if (auth.type === 'basic' && (auth.username || auth.password)) {
                try { headers.Authorization = 'Basic ' + base64Encode(auth.username + ':' + auth.password); }
                catch (error) { /* encoding failed */ }
            }
        }
        return headers;
    }

    function buildRequestBody(draft) {
        if (draft.method === 'GET' || draft.method === 'HEAD' || draft.bodyType === 'none' || !draft.body) return undefined;
        return draft.body;
    }

    /* Final headers sent with the request, including the inferred content type. */
    function buildRequestHeaders(draft) {
        var headers = buildHeaders(draft);
        if (!draft.body) return headers;
        var contentType = draft.bodyType === 'json' ? 'application/json'
            : draft.bodyType === 'xml' ? 'application/xml'
                : draft.bodyType === 'form' ? 'application/x-www-form-urlencoded' : '';
        if (contentType && !Object.keys(headers).some(function (key) { return key.toLowerCase() === 'content-type'; })) {
            headers['Content-Type'] = contentType;
        }
        return headers;
    }

    /* Wrap a value in single quotes for POSIX shells (cmd.exe users can paste the URL directly). */
    function shellQuote(value) {
        return "'" + String(value == null ? '' : value).replace(/'/g, "'\\''") + "'";
    }

    function buildCurl(draft) {
        var url = buildRequestUrl(draft);
        var headers = buildRequestHeaders(draft);
        var body = buildRequestBody(draft);
        var parts = ['curl ' + shellQuote(url)];
        if (draft.method && draft.method !== 'GET') parts.push('-X ' + draft.method);
        Object.keys(headers).forEach(function (key) {
            parts.push('-H ' + shellQuote(key + ': ' + headers[key]));
        });
        if (body !== undefined) parts.push('--data-raw ' + shellQuote(body));
        var timeout = parseInt(draft.timeout, 10);
        if (timeout > 0) parts.push('--max-time ' + timeout);
        return parts.join(' \\\n  ');
    }

    /* Split a shell-ish command into tokens, handling quotes and line continuations. */
    function tokenizeCurlCommand(command) {
        var text = String(command || '').replace(/\\\r?\n/g, '\n');
        var tokens = [];
        var current = '';
        var quote = '';
        var hasContent = false;
        for (var index = 0; index < text.length; index++) {
            var char = text[index];
            if (quote) {
                if (char === quote) { quote = ''; continue; }
                if (char === '\\' && quote === '"' && index + 1 < text.length) {
                    current += text[index + 1];
                    index += 1;
                    continue;
                }
                current += char;
                continue;
            }
            if (char === '\'' || char === '"') { quote = char; hasContent = true; continue; }
            if (char === '\\' && index + 1 < text.length) {
                current += text[index + 1];
                index += 1;
                hasContent = true;
                continue;
            }
            if (/\s/.test(char)) {
                if (hasContent) { tokens.push(current); current = ''; hasContent = false; }
                continue;
            }
            current += char;
            hasContent = true;
        }
        if (quote) throw new Error('Unterminated quote in the cURL command.');
        if (hasContent) tokens.push(current);
        return tokens;
    }

    function headerName(value) {
        return String(value || '').split(':')[0].trim().toLowerCase();
    }

    function inferBodyType(body, headers) {
        if (!body) return 'none';
        var contentType = '';
        headers.forEach(function (header) {
            if (!contentType && headerName(header) === 'content-type') contentType = header.slice(header.indexOf(':') + 1).toLowerCase();
        });
        if (contentType.indexOf('json') !== -1) return 'json';
        if (contentType.indexOf('xml') !== -1) return 'xml';
        if (contentType.indexOf('x-www-form-urlencoded') !== -1) return 'form';
        if (/^\s*[\[{]/.test(body)) return 'json';
        if (/^\s*</.test(body)) return 'xml';
        if (/^[^=\s]+=[^&]*(?:&|$)/.test(body)) return 'form';
        return 'text';
    }

    function parseCurl(command) {
        var tokens = tokenizeCurlCommand(command);
        if (!tokens.length) throw new Error('Paste a cURL command to import.');
        if (!/^curl(?:\.exe)?$/i.test(tokens[0])) throw new Error('The command must start with curl.');
        var method = '';
        var urlToken = '';
        var headers = [];
        var bodies = [];
        var user = '';
        var timeout = '';
        var warnings = [];

        for (var index = 1; index < tokens.length; index++) {
            var token = tokens[index];
            var flag = token;
            var inline = null;
            var attached = /^-(X|H|d|u|m|A|e|b)(.+)$/.exec(token);
            if (attached) {
                flag = '-' + attached[1];
                inline = attached[2];
            } else if (/^--[^=]+=/.test(token)) {
                var equals = token.indexOf('=');
                flag = token.slice(0, equals);
                inline = token.slice(equals + 1);
            }
            var takeValue = function () {
                if (inline !== null) return inline;
                index += 1;
                if (index >= tokens.length) throw new Error('Missing value for ' + flag + '.');
                return tokens[index];
            };
            switch (flag) {
                case '-X': case '--request': method = takeValue().toUpperCase(); break;
                case '-H': case '--header': headers.push(takeValue()); break;
                case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': case '--data-urlencode':
                    bodies.push(takeValue());
                    break;
                case '-u': case '--user': user = takeValue(); break;
                case '-m': case '--max-time': case '--connect-timeout': timeout = takeValue(); break;
                case '--url': urlToken = takeValue(); break;
                case '-A': case '--user-agent': headers.push('User-Agent: ' + takeValue()); break;
                case '-e': case '--referer': headers.push('Referer: ' + takeValue()); break;
                case '-b': case '--cookie': headers.push('Cookie: ' + takeValue()); break;
                case '-I': case '--head': method = 'HEAD'; break;
                case '-G': case '--get': method = 'GET'; break;
                case '-k': case '--insecure': case '-L': case '--location': case '-s': case '--silent':
                case '-S': case '--show-error': case '-f': case '--fail': case '--compressed':
                case '-i': case '--include': case '-v': case '--verbose': case '--http1.1': case '--http2':
                    break;
                default:
                    if (flag.charAt(0) === '-') {
                        warnings.push('Ignored unsupported option ' + flag + '.');
                    } else if (!urlToken) {
                        urlToken = token;
                    } else {
                        warnings.push('Ignored extra argument ' + token + '.');
                    }
            }
        }

        if (!urlToken) throw new Error('The cURL command does not include a URL.');
        var parsed;
        try { parsed = new URL(normalizeUrl(urlToken)); }
        catch (error) { throw new Error('The cURL URL is not valid: ' + urlToken); }

        var params = [];
        parsed.searchParams.forEach(function (value, key) {
            params.push({ id: newId(), enabled: true, key: key, value: value });
        });
        var cleanUrl = parsed.origin + parsed.pathname + parsed.hash;
        var body = bodies.join('&');
        var bodyType = inferBodyType(body, headers);
        if (body.indexOf('@') === 0) {
            warnings.push('File references in --data are imported as literal text.');
        }
        var headerRows = headers.map(function (header) {
            var colon = header.indexOf(':');
            if (colon === -1) {
                warnings.push('Ignored header without a colon: ' + header + '.');
                return null;
            }
            return {
                id: newId(), enabled: true,
                key: header.slice(0, colon).trim(),
                value: header.slice(colon + 1).trim()
            };
        }).filter(function (row) { return row && row.key; });

        var auth = { type: 'none', token: '', username: '', password: '' };
        if (user) {
            var separator = user.indexOf(':');
            auth = {
                type: 'basic',
                token: '',
                username: separator === -1 ? user : user.slice(0, separator),
                password: separator === -1 ? '' : user.slice(separator + 1)
            };
        }

        var finalMethod = method || (body ? 'POST' : 'GET');
        if (API_METHODS.indexOf(finalMethod) === -1) {
            warnings.push('Unsupported method ' + finalMethod + ' replaced with GET.');
            finalMethod = 'GET';
        }
        var seconds = parseInt(timeout, 10);
        return {
            draft: {
                method: finalMethod,
                url: cleanUrl,
                params: params,
                headers: headerRows,
                bodyType: bodyType,
                body: body,
                auth: auth,
                timeout: String(seconds > 0 ? seconds : 30)
            },
            warnings: warnings
        };
    }

    function prettyPayload(text, contentType) {
        if (!text) return text;
        /* Avoid locking up the UI on very large responses. */
        if (text.length > 2000000) return text;
        var type = String(contentType || '').toLowerCase();
        if (type.indexOf('json') !== -1 || /^\s*[\[{]/.test(text)) {
            try { return JSON.stringify(JSON.parse(text), null, 2); } catch (error) { /* not JSON */ }
        }
        if ((type.indexOf('xml') !== -1 || /^\s*</.test(text)) && window.xmlFormatter) {
            try { return window.xmlFormatter(text, { indentation: '  ', lineSeparator: '\n' }); } catch (error) { /* not XML */ }
        }
        return text;
    }

    function KeyValueEditor(props) {
        var Icon = props.Icon;
        var rows = props.rows || [];
        var onChange = props.onChange;
        function update(id, patch) {
            onChange(rows.map(function (row) { return row.id === id ? Object.assign({}, row, patch) : row; }));
        }
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5, padding: '8px 10px', overflowY: 'auto', flex: 1, minHeight: 0 } },
            rows.length === 0 ? h('div', { style: HINT }, props.emptyLabel || 'No entries yet.') : null,
            rows.map(function (row) {
                return h('div', { key: row.id, style: { display: 'flex', gap: 5, alignItems: 'center' } },
                    h('input', {
                        type: 'checkbox', checked: row.enabled, title: 'Include this entry',
                        onChange: function (event) { update(row.id, { enabled: event.target.checked }); },
                        style: { accentColor: 'var(--blue)', flexShrink: 0 }
                    }),
                    h('input', {
                        value: row.key, placeholder: props.keyPlaceholder || 'Key',
                        onChange: function (event) { update(row.id, { key: event.target.value }); },
                        spellCheck: false,
                        style: Object.assign({}, INPUT, { flex: '1 1 40%', padding: '5px 8px', fontFamily: MONO, fontSize: 11 })
                    }),
                    h('input', {
                        value: row.value, placeholder: props.valuePlaceholder || 'Value',
                        onChange: function (event) { update(row.id, { value: event.target.value }); },
                        spellCheck: false,
                        style: Object.assign({}, INPUT, { flex: '1 1 55%', padding: '5px 8px', fontFamily: MONO, fontSize: 11 })
                    }),
                    h('button', {
                        type: 'button', title: 'Remove entry', 'aria-label': 'Remove entry',
                        onClick: function () { onChange(rows.filter(function (item) { return item.id !== row.id; })); },
                        style: { background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: 3, flexShrink: 0 }
                    }, h(Icon, { name: 'X', size: 12 }))
                );
            }),
            h('button', {
                type: 'button',
                onClick: function () { onChange(rows.concat([{ id: newId(), enabled: true, key: '', value: '' }])); },
                style: {
                    alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4,
                    padding: '3px 8px', borderRadius: 6, border: '1px dashed var(--border2)',
                    background: 'transparent', color: 'var(--text3)', fontSize: 11, cursor: 'pointer', marginTop: 2
                }
            }, h(Icon, { name: 'Plus', size: 11 }), 'Add row')
        );
    }

    function statusColor(status) {
        if (!status) return 'var(--text3)';
        if (status >= 200 && status < 300) return 'var(--green)';
        if (status >= 300 && status < 400) return 'var(--blue)';
        if (status >= 400 && status < 500) return 'var(--amber)';
        return 'var(--red)';
    }

    function ApiTester(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;
        var useRef = window.React.useRef;
        var mobile = useCompact();

        var draftPair = useState(loadApiDraft);
        var draft = draftPair[0], setDraft = draftPair[1];
        var tabPair = useState('params');
        var tab = tabPair[0], setTab = tabPair[1];
        var statePair = useState({ loading: false, error: '', response: null, timedOut: false });
        var state = statePair[0], setState = statePair[1];
        var historyPair = useState(loadHistory);
        var history = historyPair[0], setHistory = historyPair[1];
        var historyOpenPair = useState(false);
        var historyOpen = historyOpenPair[0], setHistoryOpen = historyOpenPair[1];
        var respTabPair = useState('body');
        var respTab = respTabPair[0], setRespTab = respTabPair[1];
        var prettyPair = useState(true);
        var pretty = prettyPair[0], setPretty = prettyPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var curlOpenPair = useState(false);
        var curlOpen = curlOpenPair[0], setCurlOpen = curlOpenPair[1];
        var curlTextPair = useState('');
        var curlText = curlTextPair[0], setCurlText = curlTextPair[1];
        window.React.useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'api') return;
                if (detail.tab === 'curl') { setCurlOpen(true); return; }
                if (['params', 'headers', 'body', 'auth'].indexOf(detail.tab) !== -1) setTab(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var curlErrorPair = useState('');
        var curlError = curlErrorPair[0], setCurlError = curlErrorPair[1];
        var curlNotePair = useState('');
        var curlNote = curlNotePair[0], setCurlNote = curlNotePair[1];
        var controllerRef = useRef(null);
        var saveTimer = useRef(null);

        window.React.useEffect(function () {
            clearTimeout(saveTimer.current);
            saveTimer.current = setTimeout(function () { lsSet('daily_api_draft', JSON.stringify(draft)); }, 300);
            return function () { clearTimeout(saveTimer.current); };
        }, [draft]);

        window.React.useEffect(function () {
            return function () { if (controllerRef.current) controllerRef.current.abort(); };
        }, []);

        function update(patch) { setDraft(function (previous) { return Object.assign({}, previous, patch); }); }

        function generateCurl() {
            setCurlError('');
            setCurlNote('');
            try { setCurlText(buildCurl(draft)); }
            catch (error) {
                setCurlText('');
                setCurlError(String(draft.url || '').trim() ? errorMessage(error) : '');
            }
        }

        function openCurl() {
            setCurlOpen(true);
            generateCurl();
        }

        function importCurl() {
            try {
                var parsed = parseCurl(curlText);
                setDraft(function (previous) { return Object.assign({}, previous, parsed.draft); });
                setCurlOpen(false);
                setCurlError('');
                setCurlNote(parsed.warnings.join(' '));
            } catch (error) {
                setCurlError(errorMessage(error));
            }
        }

        var requestUrl = useMemo(function () {
            try { return buildRequestUrl(draft); } catch (error) { return ''; }
        }, [draft.url, draft.params]);

        var bodyError = useMemo(function () {
            if (draft.bodyType !== 'json' || !draft.body.trim()) return '';
            try { JSON.parse(draft.body); return ''; } catch (error) { return 'Body is not valid JSON: ' + errorMessage(error); }
        }, [draft.body, draft.bodyType]);

        var responseText = useMemo(function () {
            if (!state.response) return '';
            return state.response.body;
        }, [state.response]);

        var displayBody = useMemo(function () {
            if (!state.response) return '';
            return pretty ? prettyPayload(responseText, state.response.contentType) : responseText;
        }, [responseText, pretty, state.response]);

        var displayLang = useMemo(function () {
            var type = (state.response && state.response.contentType) || '';
            if (/json/.test(type)) return 'json';
            if (/xml/.test(type)) return 'xml';
            if (/html/.test(type)) return 'html';
            if (/javascript/.test(type)) return 'javascript';
            if (/css/.test(type)) return 'css';
            return '';
        }, [state.response]);

        function recordHistory(entry) {
            setHistory(function (previous) {
                var next = [entry].concat(previous).slice(0, 30);
                lsSet('daily_api_history', JSON.stringify(next));
                return next;
            });
        }

        function send() {
            if (state.loading) return;
            var controller = new AbortController();
            controllerRef.current = controller;
            var timeoutMs = Math.max(1, parseInt(draft.timeout, 10) || 30) * 1000;
            var timedOut = false;
            var timer = setTimeout(function () { timedOut = true; controller.abort(); }, timeoutMs);
            var started = performance.now();
            var finalUrl;
            setState({ loading: true, error: '', response: null, timedOut: false });
            try {
                finalUrl = buildRequestUrl(draft);
            } catch (error) {
                clearTimeout(timer);
                setState({ loading: false, error: errorMessage(error), response: null, timedOut: false });
                return;
            }
            var headers = buildRequestHeaders(draft);
            var init = {
                method: draft.method,
                headers: headers,
                body: buildRequestBody(draft),
                signal: controller.signal,
                credentials: 'omit',
                redirect: 'follow',
                mode: 'cors'
            };
            fetch(finalUrl, init).then(function (response) {
                return response.text().then(function (text) {
                    var elapsed = Math.round(performance.now() - started);
                    var headerList = [];
                    response.headers.forEach(function (value, key) { headerList.push([key, value]); });
                    var contentType = response.headers.get('content-type') || '';
                    setState({
                        loading: false, error: '', timedOut: false,
                        response: {
                            status: response.status, statusText: response.statusText,
                            headers: headerList, body: text, contentType: contentType,
                            time: elapsed, size: byteLength(text), url: response.url || finalUrl
                        }
                    });
                    recordHistory({
                        id: newId(), at: Date.now(), method: draft.method, url: finalUrl,
                        status: response.status, ok: response.ok, time: elapsed,
                        request: {
                            method: draft.method, url: draft.url, params: draft.params,
                            headers: draft.headers, bodyType: draft.bodyType, body: draft.body,
                            auth: draft.auth, timeout: draft.timeout
                        }
                    });
                });
            }).catch(function (error) {
                var message = timedOut
                    ? 'Request timed out after ' + (timeoutMs / 1000) + ' seconds.'
                    : (error && error.name === 'AbortError'
                        ? 'Request aborted.'
                        : 'Request failed: ' + errorMessage(error) + '\n\nA browser request can fail when the server is offline, the host is unreachable, or the server does not allow CORS from this page.');
                setState({ loading: false, error: message, response: null, timedOut: timedOut });
                recordHistory({
                    id: newId(), at: Date.now(), method: draft.method, url: finalUrl,
                    status: 0, ok: false, time: Math.round(performance.now() - started), error: message,
                    request: {
                        method: draft.method, url: draft.url, params: draft.params,
                        headers: draft.headers, bodyType: draft.bodyType, body: draft.body,
                        auth: draft.auth, timeout: draft.timeout
                    }
                });
            }).finally(function () {
                clearTimeout(timer);
                controllerRef.current = null;
            });
        }

        function abort() {
            if (controllerRef.current) controllerRef.current.abort();
        }

        function restore(entry) {
            if (!entry || !entry.request) return;
            var req = entry.request;
            setDraft(function (previous) {
                return Object.assign({}, previous, {
                    method: req.method || 'GET', url: req.url || '', params: req.params || [],
                    headers: req.headers || [], bodyType: req.bodyType || 'none', body: req.body || '',
                    auth: req.auth || { type: 'none', token: '', username: '', password: '' }, timeout: req.timeout || '30'
                });
            });
            setHistoryOpen(false);
            setTab('params');
        }

        var sampleHeaders = (draft.headers || []).filter(function (row) { return row.enabled && row.key.trim(); }).length;
        var sampleParams = (draft.params || []).filter(function (row) { return row.enabled && row.key.trim(); }).length;

        var requestTabs = [
            { id: 'params', label: 'Params' + (sampleParams ? ' (' + sampleParams + ')' : '') },
            { id: 'headers', label: 'Headers' + (sampleHeaders ? ' (' + sampleHeaders + ')' : '') },
            { id: 'body', label: 'Body' },
            { id: 'auth', label: 'Auth' }
        ];

        return h(Panel, {
            title: 'API Request Tester', icon: 'Send', onClose: onClose,
            initW: 1040, initH: 720, storageKey: 'apitest'
        },
            h('div', { style: TOOLBAR },
                h(Select, {
                    value: draft.method, onChange: function (value) { update({ method: value }); },
                    title: 'HTTP method', options: API_METHODS,
                    style: { width: 92, fontWeight: 700, color: 'var(--blue)', padding: '5px 6px' }
                }),
                h('input', {
                    value: draft.url,
                    onChange: function (event) { update({ url: event.target.value }); },
                    onKeyDown: function (event) { if (event.key === 'Enter') send(); },
                    placeholder: 'https://api.example.com/endpoint',
                    spellCheck: false,
                    'aria-label': 'Request URL',
                    style: Object.assign({}, INPUT, { flex: '1 1 300px', fontFamily: MONO, fontSize: 12 })
                }),
                h(Btn, {
                    Icon: Icon, icon: state.loading ? 'LoaderCircle' : 'Send', primary: true,
                    onClick: state.loading ? abort : send, disabled: !draft.url.trim(),
                    title: state.loading ? 'Abort request' : 'Send request'
                }, state.loading ? 'Abort' : 'Send'),
                h('label', { style: LABEL }, 'Timeout',
                    h('input', {
                        value: draft.timeout, onChange: function (event) { update({ timeout: event.target.value.replace(/[^0-9]/g, '') }); },
                        title: 'Timeout in seconds', 'aria-label': 'Timeout in seconds', inputMode: 'numeric',
                        style: Object.assign({}, INPUT, { width: 52, padding: '5px 6px', textAlign: 'center' })
                    }),
                    h('span', null, 's')
                ),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Terminal',
                        onClick: function () { if (curlOpen) setCurlOpen(false); else openCurl(); },
                        title: 'Import or export a cURL command'
                    }, 'cURL'),
                    h(Btn, {
                        Icon: Icon, icon: 'History',
                        onClick: function () { setHistoryOpen(function (value) { return !value; }); },
                        title: 'Recent requests'
                    }, 'History' + (history.length ? ' (' + history.length + ')' : '')),
                    h(Btn, {
                        Icon: Icon, icon: 'Sparkles',
                        onClick: function () { update({ url: API_SAMPLE, method: 'GET', bodyType: 'none', body: '' }); },
                        title: 'Load a sample endpoint'
                    }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setDraft(defaultApiDraft()); setState({ loading: false, error: '', response: null, timedOut: false }); }, title: 'Reset request' })
                )
            ),
            historyOpen && h('div', {
                style: {
                    maxHeight: 155, overflow: 'auto', borderBottom: '1px solid var(--border)',
                    background: 'var(--bg2)', flexShrink: 0
                }
            },
                history.length === 0
                    ? h('div', { style: Object.assign({ padding: '10px 12px' }, HINT) }, 'No requests yet. Send one to build history.')
                    : history.map(function (entry) {
                        return h('button', {
                            key: entry.id, type: 'button', onClick: function () { restore(entry); },
                            style: {
                                display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
                                padding: '5px 10px', border: 'none', borderBottom: '1px solid var(--border)',
                                background: 'none', color: 'var(--text)', cursor: 'pointer', fontFamily: MONO, fontSize: 11
                            }
                        },
                            h('span', { style: { color: 'var(--blue)', fontWeight: 700, minWidth: 42 } }, entry.method),
                            h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.url),
                            h('span', { style: { color: statusColor(entry.status), minWidth: 30, textAlign: 'right' } }, entry.status || 'ERR'),
                            h('span', { style: { color: 'var(--text3)', minWidth: 48, textAlign: 'right' } }, entry.time + 'ms')
                        );
                    }),
                history.length > 0 && h('div', { style: { padding: '6px 10px' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Trash2',
                        onClick: function () { setHistory([]); lsSet('daily_api_history', '[]'); },
                        title: 'Clear request history'
                    }, 'Clear history')
                )
            ),
            curlOpen && h('div', {
                style: {
                    padding: '8px 10px', background: 'var(--bg2)',
                    borderBottom: '1px solid var(--border)', flexShrink: 0
                }
            },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6, flexWrap: 'wrap' } },
                    h('span', { style: { fontSize: 11, fontWeight: 600, color: 'var(--text2)' } }, 'cURL command'),
                    h('span', { style: HINT }, 'Generate from this request, or paste a command to import.'),
                    h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                        h(Btn, {
                            Icon: Icon, icon: 'Copy',
                            onClick: function () { copyText(curlText).then(function (ok) { if (ok) markCopied('Copied'); }); },
                            disabled: !curlText, title: 'Copy cURL command'
                        }, copied || 'Copy'),
                        h(Btn, { Icon: Icon, icon: 'RefreshCw', onClick: generateCurl, title: 'Regenerate from the current request' }, 'Generate'),
                        h(Btn, {
                            Icon: Icon, icon: 'Upload', primary: true, onClick: importCurl,
                            disabled: !curlText.trim(), title: 'Import method, URL, headers, body and timeout'
                        }, 'Import'),
                        h(Btn, {
                            Icon: Icon, icon: 'X',
                            onClick: function () { setCurlOpen(false); setCurlError(''); },
                            title: 'Close the cURL panel'
                        })
                    )
                ),
                h('textarea', {
                    value: curlText,
                    onChange: function (event) { setCurlText(event.target.value); },
                    placeholder: "curl 'https://api.example.com/items' \\\n  -H 'Accept: application/json'",
                    spellCheck: false,
                    'aria-label': 'cURL command',
                    style: Object.assign({}, TEXTAREA, {
                        flex: '0 0 108px', minHeight: 108, padding: '8px 10px',
                        border: '1px solid var(--border)', borderRadius: 8
                    })
                }),
                curlError && h('div', { style: { marginTop: 6, fontSize: 11, color: 'var(--red)' }, role: 'alert' }, curlError)
            ),
            h(ErrorNote, null, state.error),
            h(WarnNote, null, bodyError),
            curlNote && h(WarnNote, null, curlNote),
            h('div', { style: { display: 'flex', gap: 2, padding: '0 8px', background: 'var(--bg3)', borderBottom: '1px solid var(--border)', flexShrink: 0 } },
                requestTabs.map(function (item) {
                    var active = tab === item.id;
                    return h('button', {
                        key: item.id, type: 'button', onClick: function () { setTab(item.id); },
                        style: {
                            padding: '7px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                            background: 'none', border: 'none', borderBottom: '2px solid ' + (active ? 'var(--blue)' : 'transparent'),
                            color: active ? 'var(--text)' : 'var(--text3)'
                        }
                    }, item.label);
                }),
                h('span', { style: { marginLeft: 'auto', alignSelf: 'center', fontSize: 10, color: 'var(--text3)', paddingRight: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '45%' } },
                    requestUrl || 'Enter a URL')
            ),
            h('div', { style: { flex: mobile ? '0 0 210px' : '0 0 190px', minHeight: 120, display: 'flex', flexDirection: 'column', borderBottom: '1px solid var(--border)' } },
                tab === 'params' && h(KeyValueEditor, {
                    Icon: Icon, rows: draft.params, keyPlaceholder: 'Query parameter', valuePlaceholder: 'Value',
                    emptyLabel: 'Add query parameters to append them to the URL.',
                    onChange: function (rows) { update({ params: rows }); }
                }),
                tab === 'headers' && h(KeyValueEditor, {
                    Icon: Icon, rows: draft.headers, keyPlaceholder: 'Header', valuePlaceholder: 'Value',
                    emptyLabel: 'Add request headers.',
                    onChange: function (rows) { update({ headers: rows }); }
                }),
                tab === 'body' && h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderBottom: '1px solid var(--border)' } },
                        h(Select, {
                            value: draft.bodyType, onChange: function (value) { update({ bodyType: value }); },
                            title: 'Request body type', options: API_BODY_TYPES,
                            style: { width: 170, padding: '4px 8px' }
                        }),
                        h('span', { style: HINT }, draft.method === 'GET' || draft.method === 'HEAD' ? 'GET/HEAD requests do not send a body.' : 'Body is sent as raw text.')
                    ),
                    h('textarea', {
                        value: draft.body,
                        onChange: function (event) { update({ body: event.target.value }); },
                        placeholder: draft.bodyType === 'json' ? '{\n  "name": "Daily"\n}' : 'Request body…',
                        spellCheck: false,
                        disabled: draft.bodyType === 'none',
                        style: Object.assign({}, TEXTAREA, { opacity: draft.bodyType === 'none' ? 0.5 : 1 }),
                        'aria-label': 'Request body'
                    })
                ),
                tab === 'auth' && h('div', { style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, overflow: 'auto' } },
                    h('label', { style: LABEL }, 'Authentication',
                        h(Select, {
                            value: draft.auth.type, onChange: function (value) { update({ auth: Object.assign({}, draft.auth, { type: value }) }); },
                            title: 'Authentication type',
                            options: [{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic auth' }],
                            style: { width: 180, padding: '4px 8px' }
                        })
                    ),
                    draft.auth.type === 'bearer' && h('input', {
                        value: draft.auth.token, onChange: function (event) { update({ auth: Object.assign({}, draft.auth, { token: event.target.value }) }); },
                        placeholder: 'Bearer token', spellCheck: false,
                        style: Object.assign({}, INPUT, { fontFamily: MONO })
                    }),
                    draft.auth.type === 'basic' && h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                        h('input', {
                            value: draft.auth.username, onChange: function (event) { update({ auth: Object.assign({}, draft.auth, { username: event.target.value }) }); },
                            placeholder: 'Username', spellCheck: false, style: Object.assign({}, INPUT, { flex: '1 1 160px' })
                        }),
                        h('input', {
                            value: draft.auth.password, onChange: function (event) { update({ auth: Object.assign({}, draft.auth, { password: event.target.value }) }); },
                            placeholder: 'Password', type: 'password', style: Object.assign({}, INPUT, { flex: '1 1 160px' })
                        })
                    ),
                    h('div', { style: HINT }, 'Auth headers are added at send time. They are stored only in this browser.')
                )
            ),
            h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
                h('div', { style: PANE_HDR },
                    h('span', { style: { color: 'var(--text2)', fontWeight: 600 } }, 'Response'),
                    state.response && h('span', { style: { color: statusColor(state.response.status), fontWeight: 700 } },
                        state.response.status + ' ' + state.response.statusText),
                    state.response && h('span', null, state.response.time + ' ms · ' + formatBytes(state.response.size)),
                    state.response && h('label', { style: Object.assign({ marginLeft: 'auto' }, LABEL) },
                        h('input', {
                            type: 'checkbox', checked: pretty, onChange: function (event) { setPretty(event.target.checked); },
                            style: { accentColor: 'var(--blue)' }
                        }), 'Pretty'),
                    state.response && h('div', { style: { display: 'flex', gap: 2, marginLeft: 6 } },
                        ['body', 'headers'].map(function (id) {
                            return h('button', {
                                key: id, type: 'button', onClick: function () { setRespTab(id); },
                                style: {
                                    padding: '2px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer',
                                    border: '1px solid ' + (respTab === id ? 'var(--blue)' : 'var(--border)'),
                                    background: respTab === id ? 'var(--blue-dim)' : 'transparent',
                                    color: respTab === id ? 'var(--blue)' : 'var(--text3)'
                                }
                            }, id === 'body' ? 'Body' : 'Headers');
                        })
                    ),
                    state.response && respTab === 'body' && h('button', {
                        type: 'button', title: 'Copy response body',
                        onClick: function () { copyText(displayBody || responseText).then(function (ok) { if (ok) markCopied('Copied'); }); },
                        style: { background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: '0 2px' }
                    }, h(Icon, { name: 'Copy', size: 11 }), copied ? ' ' + copied : ''),
                    state.response && respTab === 'body' && h('button', {
                        type: 'button', title: 'Download response body',
                        onClick: function () {
                            var extension = /json/.test(state.response.contentType) ? 'json' : /xml/.test(state.response.contentType) ? 'xml' : 'txt';
                            downloadText(responseText, 'response.' + extension, state.response.contentType || 'text/plain');
                        },
                        style: { background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', padding: '0 2px' }
                    }, h(Icon, { name: 'Download', size: 11 }))
                ),
                state.loading
                    ? h(EmptyHint, null, h(Icon, { name: 'LoaderCircle', size: 22 }), h('span', null, 'Waiting for the server…'))
                    : !state.response
                        ? h(EmptyHint, null,
                            h(Icon, { name: 'Send', size: 22 }),
                            h('span', null, 'Send a request to inspect the response.'),
                            h('span', { style: { fontSize: 11 } }, 'Requests run directly from your browser, so the server must allow CORS.')
                        )
                        : respTab === 'headers'
                            ? h('div', { style: { flex: 1, overflow: 'auto', padding: '6px 10px' } },
                                state.response.headers.length === 0
                                    ? h('div', { style: HINT }, 'No response headers were exposed by the server.')
                                    : state.response.headers.map(function (pair, index) {
                                        return h('div', {
                                            key: index,
                                            style: { display: 'flex', gap: 8, fontFamily: MONO, fontSize: 11, padding: '3px 0', borderBottom: '1px solid var(--border)' }
                                        },
                                            h('span', { style: { color: 'var(--blue)', minWidth: 150, flexShrink: 0 } }, pair[0]),
                                            h('span', { style: { color: 'var(--text2)', wordBreak: 'break-all' } }, pair[1])
                                        );
                                    })
                            )
                            : h('pre', { style: Object.assign({}, PRE, { userSelect: 'text' }), tabIndex: 0, className: displayLang ? 'daily-code' : undefined }, displayBody ? highlightedText(displayBody, displayLang) : h('span', { style: { color: 'var(--text3)' } }, '(empty response body)'))
            ),
            h(Stats, null,
                h('span', null, 'Request: ', h('b', { style: { color: 'var(--text2)' } }, draft.method + ' ' + (requestUrl || '—'))),
                h('span', { style: { marginLeft: 'auto' } }, 'Stored locally · no proxy')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       ENCODING & SECURITY — PURE HELPERS
       ══════════════════════════════════════════════════════════ */

    var BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

    /*
     * UTF-8 <-> bytes without TextEncoder / btoa so the helpers behave the
     * same in every browser and inside the Node test harness.
     */
    function utf8ToBytes(input) {
        var text = String(input == null ? '' : input);
        var bytes = [];
        for (var index = 0; index < text.length; index++) {
            var code = text.charCodeAt(index);
            if (code < 0x80) {
                bytes.push(code);
            } else if (code < 0x800) {
                bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
                var next = text.charCodeAt(index + 1);
                if (next >= 0xdc00 && next <= 0xdfff) {
                    var point = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                    bytes.push(
                        0xf0 | (point >> 18),
                        0x80 | ((point >> 12) & 0x3f),
                        0x80 | ((point >> 6) & 0x3f),
                        0x80 | (point & 0x3f)
                    );
                    index += 1;
                    continue;
                }
                bytes.push(0xef, 0xbf, 0xbd);
            } else if (code >= 0xd800 && code <= 0xdfff) {
                bytes.push(0xef, 0xbf, 0xbd);
            } else {
                bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        return bytes;
    }

    function bytesToUtf8(bytes) {
        var out = '';
        var index = 0;
        while (index < bytes.length) {
            var byte = bytes[index++];
            var code;
            if (byte < 0x80) {
                code = byte;
            } else if ((byte & 0xe0) === 0xc0) {
                code = ((byte & 0x1f) << 6) | (bytes[index++] & 0x3f);
            } else if ((byte & 0xf0) === 0xe0) {
                code = ((byte & 0x0f) << 12) | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f);
            } else if ((byte & 0xf8) === 0xf0) {
                code = ((byte & 0x07) << 18) | ((bytes[index++] & 0x3f) << 12)
                    | ((bytes[index++] & 0x3f) << 6) | (bytes[index++] & 0x3f);
                code -= 0x10000;
                out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
                continue;
            } else {
                code = 0xfffd;
            }
            out += String.fromCharCode(code);
        }
        return out;
    }

    function encodeBase64Bytes(bytes, urlSafe) {
        var output = '';
        for (var index = 0; index < bytes.length; index += 3) {
            var first = bytes[index];
            var second = index + 1 < bytes.length ? bytes[index + 1] : 0;
            var third = index + 2 < bytes.length ? bytes[index + 2] : 0;
            output += BASE64_ALPHABET[first >> 2];
            output += BASE64_ALPHABET[((first & 3) << 4) | (second >> 4)];
            output += index + 1 < bytes.length
                ? BASE64_ALPHABET[((second & 15) << 2) | (third >> 6)] : '=';
            output += index + 2 < bytes.length ? BASE64_ALPHABET[third & 63] : '=';
        }
        if (urlSafe) output = output.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        return output;
    }

    function decodeBase64Bytes(input) {
        var text = String(input == null ? '' : input)
            .replace(/^data:[^,]*,/i, '')
            .replace(/\s+/g, '')
            .replace(/-/g, '+')
            .replace(/_/g, '/')
            .replace(/=+$/, '');
        if (text && /[^A-Za-z0-9+/]/.test(text)) throw new Error('This is not valid Base64.');
        var bytes = [];
        var buffer = 0;
        var bits = 0;
        for (var index = 0; index < text.length; index++) {
            buffer = (buffer << 6) | BASE64_ALPHABET.indexOf(text[index]);
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                bytes.push((buffer >> bits) & 0xff);
            }
        }
        return bytes;
    }

    function encodeBase64Text(text, urlSafe) {
        return encodeBase64Bytes(utf8ToBytes(text), !!urlSafe);
    }

    function decodeBase64Text(text) {
        return bytesToUtf8(decodeBase64Bytes(text));
    }

    function encodeUrlText(value) {
        return encodeURIComponent(String(value)).replace(/[!'()*]/g, function (character) {
            return '%' + character.charCodeAt(0).toString(16).toUpperCase();
        });
    }

    function decodeUrlText(value) {
        return decodeURIComponent(String(value).replace(/\+/g, ' '));
    }

    var HTML_ENTITIES = {
        amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
        copy: '\u00a9', reg: '\u00ae', trade: '\u2122', hellip: '\u2026',
        mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019',
        ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb',
        times: '\u00d7', divide: '\u00f7', euro: '\u20ac', pound: '\u00a3', yen: '\u00a5'
    };

    function encodeHtmlText(value) {
        return String(value).replace(/[&<>"']/g, function (character) {
            if (character === '&') return '&amp;';
            if (character === '<') return '&lt;';
            if (character === '>') return '&gt;';
            if (character === '"') return '&quot;';
            return '&#39;';
        });
    }

    function decodeHtmlText(value) {
        return String(value).replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, function (match, entity) {
            if (entity.charAt(0) === '#') {
                var hex = entity.charAt(1) === 'x' || entity.charAt(1) === 'X';
                var code = parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
                if (isNaN(code)) return match;
                try { return String.fromCodePoint(code); } catch (error) { return match; }
            }
            var key = entity.toLowerCase();
            return Object.prototype.hasOwnProperty.call(HTML_ENTITIES, key) ? HTML_ENTITIES[key] : match;
        });
    }

    function rotateLeft32(value, amount) {
        return (value << amount) | (value >>> (32 - amount));
    }

    function rotateRight32(value, amount) {
        return (value >>> amount) | (value << (32 - amount));
    }

    function wordToHexBE(word) {
        var value = word >>> 0;
        var out = '';
        for (var shift = 28; shift >= 0; shift -= 4) out += ((value >>> shift) & 15).toString(16);
        return out;
    }

    function wordToHexLE(word) {
        var out = '';
        for (var shift = 0; shift <= 24; shift += 8) out += ((word >>> shift) & 255).toString(16).padStart(2, '0');
        return out;
    }

    function padMessageBigEndian(bytes) {
        var bitLength = bytes.length * 8;
        var padded = bytes.slice();
        padded.push(0x80);
        while (padded.length % 64 !== 56) padded.push(0);
        var high = Math.floor(bitLength / 0x100000000);
        var low = bitLength >>> 0;
        padded.push((high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255);
        padded.push((low >>> 24) & 255, (low >>> 16) & 255, (low >>> 8) & 255, low & 255);
        return padded;
    }

    var MD5_SHIFTS = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
        5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
        4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
        6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
    ];
    var MD5_CONSTANTS = (function () {
        var values = [];
        for (var index = 0; index < 64; index++) {
            values.push(Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) | 0);
        }
        return values;
    })();

    function hashMd5(text, rawBytes) {
        var bytes = rawBytes || utf8ToBytes(text);
        var padded = bytes.slice();
        padded.push(0x80);
        while (padded.length % 64 !== 56) padded.push(0);
        var bitLength = bytes.length * 8;
        var low = bitLength >>> 0;
        var high = Math.floor(bitLength / 0x100000000);
        for (var index = 0; index < 4; index++) padded.push((low >>> (index * 8)) & 255);
        for (index = 0; index < 4; index++) padded.push((high >>> (index * 8)) & 255);

        var a0 = 0x67452301;
        var b0 = 0xefcdab89;
        var c0 = 0x98badcfe;
        var d0 = 0x10325476;

        for (var offset = 0; offset < padded.length; offset += 64) {
            var words = [];
            for (index = 0; index < 16; index++) {
                words.push(padded[offset + index * 4]
                    | (padded[offset + index * 4 + 1] << 8)
                    | (padded[offset + index * 4 + 2] << 16)
                    | (padded[offset + index * 4 + 3] << 24));
            }
            var a = a0, b = b0, c = c0, d = d0;
            for (index = 0; index < 64; index++) {
                var f;
                var g;
                if (index < 16) { f = (b & c) | (~b & d); g = index; }
                else if (index < 32) { f = (d & b) | (~d & c); g = (5 * index + 1) % 16; }
                else if (index < 48) { f = b ^ c ^ d; g = (3 * index + 5) % 16; }
                else { f = c ^ (b | ~d); g = (7 * index) % 16; }
                var previousD = d;
                d = c;
                c = b;
                b = (b + rotateLeft32((a + f + MD5_CONSTANTS[index] + words[g]) | 0, MD5_SHIFTS[index])) | 0;
                a = previousD;
            }
            a0 = (a0 + a) | 0;
            b0 = (b0 + b) | 0;
            c0 = (c0 + c) | 0;
            d0 = (d0 + d) | 0;
        }
        return wordToHexLE(a0) + wordToHexLE(b0) + wordToHexLE(c0) + wordToHexLE(d0);
    }

    function hashSha1(text, rawBytes) {
        var padded = padMessageBigEndian(rawBytes || utf8ToBytes(text));
        var h0 = 0x67452301;
        var h1 = 0xefcdab89;
        var h2 = 0x98badcfe;
        var h3 = 0x10325476;
        var h4 = 0xc3d2e1f0;

        for (var offset = 0; offset < padded.length; offset += 64) {
            var words = new Array(80);
            for (var index = 0; index < 16; index++) {
                words[index] = (padded[offset + index * 4] << 24)
                    | (padded[offset + index * 4 + 1] << 16)
                    | (padded[offset + index * 4 + 2] << 8)
                    | padded[offset + index * 4 + 3];
            }
            for (index = 16; index < 80; index++) {
                words[index] = rotateLeft32(words[index - 3] ^ words[index - 8]
                    ^ words[index - 14] ^ words[index - 16], 1);
            }
            var a = h0, b = h1, c = h2, d = h3, e = h4;
            for (index = 0; index < 80; index++) {
                var f;
                var k;
                if (index < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
                else if (index < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
                else if (index < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
                else { f = b ^ c ^ d; k = 0xca62c1d6; }
                var temp = (rotateLeft32(a, 5) + f + e + k + words[index]) | 0;
                e = d;
                d = c;
                c = rotateLeft32(b, 30);
                b = a;
                a = temp;
            }
            h0 = (h0 + a) | 0;
            h1 = (h1 + b) | 0;
            h2 = (h2 + c) | 0;
            h3 = (h3 + d) | 0;
            h4 = (h4 + e) | 0;
        }
        return wordToHexBE(h0) + wordToHexBE(h1) + wordToHexBE(h2) + wordToHexBE(h3) + wordToHexBE(h4);
    }

    var SHA256_CONSTANTS = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    function hashSha256(text, rawBytes) {
        var padded = padMessageBigEndian(rawBytes || utf8ToBytes(text));
        var state = [
            0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
            0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
        ];

        for (var offset = 0; offset < padded.length; offset += 64) {
            var words = new Array(64);
            for (var index = 0; index < 16; index++) {
                words[index] = (padded[offset + index * 4] << 24)
                    | (padded[offset + index * 4 + 1] << 16)
                    | (padded[offset + index * 4 + 2] << 8)
                    | padded[offset + index * 4 + 3];
            }
            for (index = 16; index < 64; index++) {
                var s0 = rotateRight32(words[index - 15], 7)
                    ^ rotateRight32(words[index - 15], 18) ^ (words[index - 15] >>> 3);
                var s1 = rotateRight32(words[index - 2], 17)
                    ^ rotateRight32(words[index - 2], 19) ^ (words[index - 2] >>> 10);
                words[index] = (words[index - 16] + s0 + words[index - 7] + s1) | 0;
            }

            var a = state[0], b = state[1], c = state[2], d = state[3];
            var e = state[4], f = state[5], g = state[6], h = state[7];

            for (index = 0; index < 64; index++) {
                var summer1 = rotateRight32(e, 6) ^ rotateRight32(e, 11) ^ rotateRight32(e, 25);
                var choice = (e & f) ^ (~e & g);
                var temp1 = (h + summer1 + choice + SHA256_CONSTANTS[index] + words[index]) | 0;
                var summer0 = rotateRight32(a, 2) ^ rotateRight32(a, 13) ^ rotateRight32(a, 22);
                var majority = (a & b) ^ (a & c) ^ (b & c);
                var temp2 = (summer0 + majority) | 0;
                h = g;
                g = f;
                f = e;
                e = (d + temp1) | 0;
                d = c;
                c = b;
                b = a;
                a = (temp1 + temp2) | 0;
            }

            state[0] = (state[0] + a) | 0;
            state[1] = (state[1] + b) | 0;
            state[2] = (state[2] + c) | 0;
            state[3] = (state[3] + d) | 0;
            state[4] = (state[4] + e) | 0;
            state[5] = (state[5] + f) | 0;
            state[6] = (state[6] + g) | 0;
            state[7] = (state[7] + h) | 0;
        }
        return state.map(wordToHexBE).join('');
    }

    function decodeJwtToken(token) {
        var clean = String(token || '').trim().replace(/^Bearer\s+/i, '');
        if (!clean) return { ok: false, error: '' };
        var parts = clean.split('.');
        if (parts.length < 2) {
            return { ok: false, error: 'A JWT needs a header and a payload separated by dots.' };
        }
        try {
            var headerText = decodeBase64Text(parts[0]);
            var payloadText = decodeBase64Text(parts[1]);
            return {
                ok: true,
                header: JSON.parse(headerText),
                payload: JSON.parse(payloadText),
                headerText: headerText,
                payloadText: payloadText,
                signature: parts[2] || '',
                error: ''
            };
        } catch (error) {
            return { ok: false, error: 'This token could not be decoded: ' + errorMessage(error) };
        }
    }

    function relativeTimeFromNow(targetMs, nowMs) {
        var now = typeof nowMs === 'number' ? nowMs : Date.now();
        var diff = targetMs - now;
        var future = diff > 0;
        var seconds = Math.round(Math.abs(diff) / 1000);
        var value;
        var unit;
        if (seconds < 45) return 'just now';
        if (seconds < 90) { value = 1; unit = 'minute'; }
        else if (seconds < 2700) { value = Math.round(seconds / 60); unit = 'minute'; }
        else if (seconds < 5400) { value = 1; unit = 'hour'; }
        else if (seconds < 79200) { value = Math.round(seconds / 3600); unit = 'hour'; }
        else if (seconds < 129600) { value = 1; unit = 'day'; }
        else if (seconds < 2505600) { value = Math.round(seconds / 86400); unit = 'day'; }
        else if (seconds < 4752000) { value = 1; unit = 'month'; }
        else if (seconds < 29808000) { value = Math.round(seconds / 2592000); unit = 'month'; }
        else { value = Math.round(seconds / 31536000); unit = 'year'; }
        var label = value + ' ' + unit + (value === 1 ? '' : 's');
        return future ? 'in ' + label : label + ' ago';
    }

    function formatDateTime(ms, timeZone) {
        var options = {
            year: 'numeric', month: 'short', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
            hour12: false, timeZoneName: 'short'
        };
        if (timeZone && timeZone !== 'local') options.timeZone = timeZone;
        try {
            return new Intl.DateTimeFormat('en-GB', options).format(new Date(ms));
        } catch (error) {
            return new Date(ms).toString();
        }
    }

    function jwtClaims(payload, nowMs) {
        var now = typeof nowMs === 'number' ? nowMs : Date.now();
        var rows = [];
        function add(key, label) {
            if (!payload || payload[key] === undefined || payload[key] === null) return;
            var seconds = Number(payload[key]);
            if (!isFinite(seconds)) return;
            var ms = seconds * 1000;
            var state = 'info';
            if (key === 'exp') state = ms <= now ? 'bad' : 'good';
            if (key === 'nbf') state = ms > now ? 'warn' : 'good';
            rows.push({
                key: key,
                label: label,
                seconds: seconds,
                date: formatDateTime(ms),
                relative: relativeTimeFromNow(ms, now),
                state: state
            });
        }
        add('iat', 'Issued at');
        add('nbf', 'Not before');
        add('exp', 'Expires at');
        return rows;
    }

    function buildSampleJwt() {
        var now = Math.floor(Date.now() / 1000);
        var header = encodeBase64Text(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), true);
        var payload = encodeBase64Text(JSON.stringify({
            sub: '1234567890',
            name: 'Ada Lovelace',
            role: 'admin',
            iss: 'daily.local',
            iat: now - 60,
            exp: now + 3600
        }), true);
        return header + '.' + payload + '.' + encodeBase64Text('demo-signature', true);
    }

    function secureRandomBytes(count) {
        var bytes = new Array(count);
        try {
            if (window.crypto && window.crypto.getRandomValues) {
                var view = new Uint8Array(count);
                window.crypto.getRandomValues(view);
                for (var index = 0; index < count; index++) bytes[index] = view[index];
                return bytes;
            }
        } catch (error) { /* fall back below */ }
        for (var index2 = 0; index2 < count; index2++) bytes[index2] = Math.floor(Math.random() * 256);
        return bytes;
    }

    function randomIntBelow(max) {
        var limit = Math.floor(max);
        if (limit <= 0) return 0;
        var bytes = secureRandomBytes(4);
        var value = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
        return value % limit;
    }

    function uuidV4(bytes) {
        var source = bytes && bytes.length >= 16 ? bytes.slice(0, 16) : secureRandomBytes(16);
        source[6] = (source[6] & 0x0f) | 0x40;
        source[8] = (source[8] & 0x3f) | 0x80;
        var hex = source.map(function (byte) {
            return (byte + 0x100).toString(16).slice(1);
        }).join('');
        return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16)
            + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
    }

    function ulidEncodeTime(time) {
        var value = Math.max(0, Math.floor(time));
        var out = '';
        for (var index = 0; index < 10; index++) {
            out = CROCKFORD_ALPHABET.charAt(value % 32) + out;
            value = Math.floor(value / 32);
        }
        return out;
    }

    function ulidEncodeRandom(bytes) {
        var out = '';
        var buffer = 0;
        var bits = 0;
        for (var index = 0; index < bytes.length; index++) {
            buffer = (buffer << 8) | (bytes[index] & 0xff);
            bits += 8;
            while (bits >= 5) {
                bits -= 5;
                out += CROCKFORD_ALPHABET.charAt((buffer >>> bits) & 31);
            }
        }
        if (bits > 0) out += CROCKFORD_ALPHABET.charAt((buffer << (5 - bits)) & 31);
        return out.slice(0, 16);
    }

    function generateUlid(time, bytes) {
        var source = bytes && bytes.length >= 10 ? bytes.slice(0, 10) : secureRandomBytes(10);
        return ulidEncodeTime(typeof time === 'number' ? time : Date.now()) + ulidEncodeRandom(source);
    }

    function ulidToTime(ulid) {
        var text = String(ulid || '').toUpperCase();
        if (text.length < 10) return null;
        var time = 0;
        for (var index = 0; index < 10; index++) {
            var value = CROCKFORD_ALPHABET.indexOf(text.charAt(index));
            if (value === -1) return null;
            time = time * 32 + value;
        }
        return time;
    }

    var PASSWORD_SETS = {
        lower: 'abcdefghijklmnopqrstuvwxyz',
        upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
        digits: '0123456789',
        symbols: '!@#$%^&*()-_=+[]{};:,.?/|~'
    };
    var AMBIGUOUS_CHARS = 'O0Il1|`\'"';

    function passwordPool(options) {
        var settings = options || {};
        var pool = '';
        ['lower', 'upper', 'digits', 'symbols'].forEach(function (key) {
            if (!settings[key]) return;
            var characters = PASSWORD_SETS[key];
            if (settings.noAmbiguous) {
                characters = characters.split('').filter(function (character) {
                    return AMBIGUOUS_CHARS.indexOf(character) === -1;
                }).join('');
            }
            pool += characters;
        });
        return pool || PASSWORD_SETS.lower;
    }

    function generatePassword(options) {
        var settings = options || {};
        var pool = passwordPool(settings);
        var length = parseInt(settings.length, 10) || 16;
        length = Math.max(4, Math.min(256, length));
        var characters = [];
        var index;
        for (index = 0; index < length; index++) characters.push(pool.charAt(randomIntBelow(pool.length)));
        /* Guarantee at least one character from each requested group. */
        var groups = ['lower', 'upper', 'digits', 'symbols'].filter(function (key) {
            return settings[key];
        });
        groups.forEach(function (key, groupIndex) {
            if (groupIndex >= characters.length) return;
            var groupPool = passwordPool(Object.assign({}, settings, {
                lower: key === 'lower', upper: key === 'upper',
                digits: key === 'digits', symbols: key === 'symbols'
            }));
            characters[groupIndex] = groupPool.charAt(randomIntBelow(groupPool.length));
        });
        for (index = characters.length - 1; index > 0; index--) {
            var swap = randomIntBelow(index + 1);
            var temp = characters[index];
            characters[index] = characters[swap];
            characters[swap] = temp;
        }
        return characters.join('');
    }

    function passwordEntropy(password) {
        var text = String(password || '');
        var pool = 0;
        if (/[a-z]/.test(text)) pool += 26;
        if (/[A-Z]/.test(text)) pool += 26;
        if (/[0-9]/.test(text)) pool += 10;
        if (/[^a-zA-Z0-9]/.test(text)) pool += 33;
        var bits = text && pool ? text.length * (Math.log(pool) / Math.LN2) : 0;
        var label = bits >= 100 ? 'Very strong' : bits >= 70 ? 'Strong' : bits >= 45 ? 'Fair' : bits > 0 ? 'Weak' : 'Empty';
        return { bits: Math.round(bits), label: label };
    }

    function secretFromBytes(byteLength, format) {
        var bytes = secureRandomBytes(Math.max(1, Math.min(1024, parseInt(byteLength, 10) || 32)));
        if (format === 'base64url') return encodeBase64Bytes(bytes, true);
        return bytes.map(function (byte) { return (byte + 0x100).toString(16).slice(1); }).join('');
    }

    function parseTimestampInput(value) {
        var text = String(value == null ? '' : value).trim();
        if (!text) return { ms: null, error: '' };
        if (/^-?\d+(?:\.\d+)?$/.test(text)) {
            var number = Number(text);
            if (!isFinite(number)) return { ms: null, error: 'Enter a valid number of seconds or milliseconds.' };
            var ms = Math.abs(number) < 1e11 ? number * 1000 : number;
            if (Math.abs(ms) > 8.64e15) return { ms: null, error: 'That date is outside the supported range.' };
            return { ms: Math.round(ms), error: '' };
        }
        var parsed = Date.parse(text);
        if (isNaN(parsed)) return { ms: null, error: 'Could not read this date. Use an epoch value or an ISO date such as 2026-12-07T10:30:00Z.' };
        return { ms: parsed, error: '' };
    }

    function toLocalDateTimeValue(ms) {
        var date = new Date(ms);
        function pad(value) { return (value < 10 ? '0' : '') + value; }
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
            + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds());
    }

    var TIME_ZONE_OPTIONS = [
        { value: 'UTC', label: 'UTC' },
        { value: 'local', label: 'Local time zone' },
        { value: 'America/New_York', label: 'New York · Eastern' },
        { value: 'America/Chicago', label: 'Chicago · Central' },
        { value: 'America/Denver', label: 'Denver · Mountain' },
        { value: 'America/Los_Angeles', label: 'Los Angeles · Pacific' },
        { value: 'America/Sao_Paulo', label: 'São Paulo' },
        { value: 'Europe/London', label: 'London' },
        { value: 'Europe/Berlin', label: 'Berlin' },
        { value: 'Europe/Paris', label: 'Paris' },
        { value: 'Europe/Moscow', label: 'Moscow' },
        { value: 'Africa/Cairo', label: 'Cairo' },
        { value: 'Africa/Johannesburg', label: 'Johannesburg' },
        { value: 'Asia/Dubai', label: 'Dubai' },
        { value: 'Asia/Kolkata', label: 'Kolkata' },
        { value: 'Asia/Shanghai', label: 'Shanghai' },
        { value: 'Asia/Singapore', label: 'Singapore' },
        { value: 'Asia/Tokyo', label: 'Tokyo' },
        { value: 'Australia/Sydney', label: 'Sydney' },
        { value: 'Pacific/Auckland', label: 'Auckland' }
    ];

    /* ══════════════════════════════════════════════════════════
       ENCODING & SECURITY — UI
       ══════════════════════════════════════════════════════════ */

    var EC_TAB_GRID = {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
        gap: 6, padding: '8px 10px', background: 'var(--bg4)',
        borderBottom: '1px solid var(--border)', flexShrink: 0
    };
    /* Mobile: one swipeable strip instead of a tall wrapping grid. */
    var EC_TAB_STRIP_MOBILE = {
        display: 'flex', flexWrap: 'nowrap', overflowX: 'auto',
        gap: 5, padding: '6px 8px', scrollbarWidth: 'none'
    };
    var EC_TAB = {
        display: 'flex', alignItems: 'center', gap: 7, minHeight: 40, padding: '7px 9px',
        border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg3)',
        color: 'var(--text2)', cursor: 'pointer', fontFamily: 'inherit',
        fontSize: 12, textAlign: 'left', minWidth: 0, transition: '.12s'
    };
    var EC_TAB_HINT = {
        display: 'block', fontSize: 10, color: 'var(--text3)', marginTop: 2,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
    };
    var EC_SCROLL = { flex: 1, minHeight: 0, overflow: 'auto', padding: 12 };
    var EC_CARD = {
        border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)',
        padding: '10px 12px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8
    };
    var EC_TITLE = {
        fontSize: 10.5, fontWeight: 700, color: 'var(--text3)',
        letterSpacing: '.06em', textTransform: 'uppercase'
    };
    var EC_VALUE = {
        fontFamily: MONO, fontSize: 12, color: 'var(--text)', background: 'var(--bg3)',
        border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px',
        whiteSpace: 'pre-wrap', wordBreak: 'break-all', userSelect: 'text'
    };
    var EC_MUTED = { fontSize: 11, color: 'var(--text3)', lineHeight: 1.55 };

    var ENCODING_TOOLS = [
        { id: 'encode', label: 'Encode / Decode', icon: 'ArrowLeftRight', hint: 'Base64 · URL · HTML' },
        { id: 'jwt', label: 'JWT Decoder', icon: 'ShieldCheck', hint: 'Header · payload · expiry' },
        { id: 'hash', label: 'Hash Generator', icon: 'Hash', hint: 'MD5 · SHA-1 · SHA-256' },
        { id: 'generate', label: 'Generators', icon: 'KeyRound', hint: 'UUID · ULID · password' },
        { id: 'time', label: 'Timestamp', icon: 'Clock', hint: 'Epoch ⇄ human date' }
    ];

    function EcTab(props) {
        var active = !!props.active;
        return h('button', {
            type: 'button',
            onClick: props.onClick,
            'aria-pressed': active,
            title: props.hint,
            style: Object.assign({}, EC_TAB, props.compact ? { minHeight: 34, padding: '6px 8px', flexShrink: 0 } : null, active ? {
                borderColor: 'var(--blue)', background: 'var(--blue-dim)', color: 'var(--blue)'
            } : null)
        },
            h(props.Icon, { name: props.icon, size: 15 }),
            h('span', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
                h('span', {
                    style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
                }, props.label),
                h('span', { style: Object.assign({}, EC_TAB_HINT, props.compact ? { display: 'none' } : null) }, props.hint)
            )
        );
    }

    function ecValueRow(props) {
        return h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }
        },
            h('div', { style: Object.assign({}, EC_VALUE, { flex: 1, minWidth: 0 }, props.style || {}) }, props.value),
            h(Btn, {
                Icon: props.Icon, icon: 'Copy', title: 'Copy ' + (props.label || 'value'),
                onClick: function () {
                    copyText(String(props.value || '')).then(function (ok) {
                        if (ok && props.onCopied) props.onCopied(props.label || 'Copied');
                    });
                }
            }, props.copied || 'Copy')
        );
    }

    /* ── Encode / decode ── */

    var ENCODE_MODES = [
        { value: 'base64', label: 'Base64' },
        { value: 'base64url', label: 'Base64 URL-safe' },
        { value: 'url', label: 'URL component' },
        { value: 'html', label: 'HTML entities' }
    ];

    var ENCODE_SAMPLES = {
        base64: 'Daily. keeps your tools close — no uploads, no waiting.',
        base64url: 'https://daily.example/search?q=encoding+%26+security',
        url: 'search term & more/less?ok=yes#note',
        html: '<p class="note">Tom & Jerry\'s "café" &amp; more</p>'
    };

    function EncodeDecodeTool(props) {
        var Icon = props.Icon;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();
        var inputPair = useDraft('daily_es_encode_input', '');
        var input = inputPair[0], setInput = inputPair[1];
        var modePair = useDraft('daily_es_encode_mode', 'base64');
        var mode = modePair[0], setMode = modePair[1];
        var directionPair = useDraft('daily_es_encode_direction', 'encode');
        var direction = directionPair[0], setDirection = directionPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var result = useMemo(function () {
            if (!input) return { output: '', error: '' };
            try {
                var output;
                if (mode === 'base64') output = direction === 'encode' ? encodeBase64Text(input) : decodeBase64Text(input);
                else if (mode === 'base64url') output = direction === 'encode' ? encodeBase64Text(input, true) : decodeBase64Text(input);
                else if (mode === 'url') output = direction === 'encode' ? encodeUrlText(input) : decodeUrlText(input);
                else output = direction === 'encode' ? encodeHtmlText(input) : decodeHtmlText(input);
                return { output: output, error: '' };
            } catch (error) {
                return { output: '', error: errorMessage(error) };
            }
        }, [input, mode, direction]);

        function swap() {
            if (!result.output) return;
            setInput(result.output);
            setDirection(direction === 'encode' ? 'decode' : 'encode');
        }

        return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h('label', { style: LABEL }, 'Format',
                    h(Select, {
                        value: mode, onChange: setMode, title: 'Encoding format',
                        options: ENCODE_MODES,
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h(Btn, {
                    Icon: Icon, icon: 'ArrowRight', primary: direction === 'encode',
                    onClick: function () { setDirection('encode'); }, title: 'Encode the input'
                }, 'Encode'),
                h(Btn, {
                    Icon: Icon, icon: 'ArrowLeft', primary: direction === 'decode',
                    onClick: function () { setDirection('decode'); }, title: 'Decode the input'
                }, 'Decode'),
                h(Btn, {
                    Icon: Icon, icon: 'ArrowLeftRight', onClick: swap,
                    disabled: !result.output, title: 'Use the output as the new input'
                }, 'Swap'),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Copy', onClick: function () {
                            copyText(result.output).then(function (ok) { if (ok) markCopied('Copied'); });
                        }, disabled: !result.output, title: 'Copy output'
                    }, copied || 'Copy'),
                    h(Btn, {
                        Icon: Icon, icon: 'Sparkles',
                        onClick: function () { setInput(ENCODE_SAMPLES[mode] || ''); },
                        title: 'Load sample'
                    }, 'Sample'),
                    h(Btn, {
                        Icon: Icon, icon: 'Trash2',
                        onClick: function () { setInput(''); },
                        title: 'Clear input'
                    })
                )
            ),
            h(ErrorNote, null, result.error),
            h('div', {
                className: 'panel-body',
                style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' }
            },
                h(Pane, {
                    title: direction === 'encode' ? 'Plain input' : 'Encoded input',
                    meta: input.length + ' chars · ' + lineCount(input) + ' lines',
                    border: mobile, vertical: mobile
                },
                    h('textarea', {
                        value: input,
                        onChange: function (event) { setInput(event.target.value); },
                        placeholder: direction === 'encode' ? 'Type or paste text to encode…' : 'Paste encoded text to decode…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': 'Text to encode or decode'
                    })
                ),
                h(Pane, {
                    title: direction === 'encode' ? 'Encoded output' : 'Decoded output',
                    meta: result.output ? result.output.length + ' chars' : '',
                    border: false
                },
                    result.output
                        ? h('pre', { style: PRE, tabIndex: 0 }, result.output)
                        : h(EmptyHint, null,
                            h(Icon, { name: 'ArrowLeftRight', size: 22 }),
                            h('span', null, direction === 'encode' ? 'Encoded output appears here.' : 'Decoded output appears here.'),
                            h('span', { style: { fontSize: 11 } }, 'Everything stays on this device.')
                        )
                )
            ),
            h(Stats, null,
                h('span', null, 'Format: ', h('b', { style: { color: 'var(--text2)' } },
                    (ENCODE_MODES.filter(function (item) { return item.value === mode; })[0] || {}).label || mode)),
                h('span', null, 'Input: ', h('b', { style: { color: 'var(--text2)' } }, formatBytes(byteLength(input)))),
                h('span', null, 'Output: ', h('b', { style: { color: 'var(--text2)' } }, formatBytes(byteLength(result.output)))),
                h('span', { style: { marginLeft: 'auto' } }, 'Runs locally · never uploaded')
            )
        );
    }

    /* ── JWT ── */

    var JWT_STATE_COLORS = {
        good: 'var(--green)', bad: 'var(--red)', warn: 'var(--amber)', info: 'var(--text3)'
    };

    function JwtDecoderTool(props) {
        var Icon = props.Icon;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;
        var inputPair = useDraft('daily_es_jwt_input', '');
        var input = inputPair[0], setInput = inputPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var decoded = useMemo(function () { return decodeJwtToken(input); }, [input]);
        var claims = decoded.ok ? jwtClaims(decoded.payload, Date.now()) : [];

        var json = function (value) {
            try { return JSON.stringify(value, null, 2); } catch (error) { return String(value); }
        };

        return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setInput(buildSampleJwt()); }, title: 'Load a sample token' }, 'Sample'),
                h(Btn, {
                    Icon: Icon, icon: 'Copy', disabled: !decoded.ok,
                    onClick: function () {
                        copyText(json(decoded.payload)).then(function (ok) { if (ok) markCopied('Payload copied'); });
                    }, title: 'Copy decoded payload'
                }, copied || 'Copy payload'),
                h(Btn, {
                    Icon: Icon, icon: 'Copy', disabled: !decoded.ok,
                    onClick: function () {
                        copyText(json(decoded.header)).then(function (ok) { if (ok) markCopied('Header copied'); });
                    }, title: 'Copy decoded header'
                }, 'Copy header'),
                h('div', { style: { marginLeft: 'auto' } },
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); }, title: 'Clear token' })
                )
            ),
            h(WarnNote, null, 'Decoding happens entirely on this device. The signature is displayed but not verified — never trust a token without checking it on your server.'),
            h(ErrorNote, null, decoded.error),
            h('div', { style: EC_SCROLL },
                !input
                    ? h(EmptyHint, null,
                        h(Icon, { name: 'ShieldCheck', size: 22 }),
                        h('span', null, 'Paste a JWT to inspect its header, payload and expiry.'),
                        h('span', { style: { fontSize: 11 } }, 'Three dot-separated parts: header.payload.signature')
                    )
                    : decoded.ok
                        ? h('div', { style: { display: 'grid', gap: 10 } },
                            h('div', {
                                style: {
                                    display: 'grid', gap: 10,
                                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))'
                                }
                            },
                                h('div', { style: EC_CARD },
                                    h('span', { style: EC_TITLE }, 'Header'),
                                    h('pre', { style: Object.assign({}, EC_VALUE, { margin: 0 }) }, json(decoded.header))
                                ),
                                h('div', { style: EC_CARD },
                                    h('span', { style: EC_TITLE }, 'Payload'),
                                    h('pre', { style: Object.assign({}, EC_VALUE, { margin: 0 }) }, json(decoded.payload))
                                )
                            ),
                            h('div', { style: EC_CARD },
                                h('span', { style: EC_TITLE }, 'Time claims'),
                                claims.length
                                    ? claims.map(function (claim) {
                                        return h('div', {
                                            key: claim.key,
                                            style: {
                                                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                                                padding: '5px 0', borderBottom: '1px solid var(--border)'
                                            }
                                        },
                                            h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--text2)', minWidth: 78 } }, claim.label),
                                            h('span', { style: { fontFamily: MONO, fontSize: 11.5, color: 'var(--text3)' } }, claim.seconds),
                                            h('span', { style: { fontSize: 12, color: 'var(--text)', flex: 1, minWidth: 160 } }, claim.date),
                                            h('span', {
                                                style: {
                                                    fontSize: 10.5, fontWeight: 600,
                                                    color: JWT_STATE_COLORS[claim.state] || 'var(--text3)'
                                                }
                                            }, claim.relative)
                                        );
                                    })
                                    : h('span', { style: EC_MUTED }, 'This token has no iat, nbf or exp claims.')
                            ),
                            h('div', { style: EC_CARD },
                                h('span', { style: EC_TITLE }, 'Signature'),
                                h('div', { style: Object.assign({}, EC_VALUE, { opacity: decoded.signature ? 1 : .6 }) },
                                    decoded.signature || '(no signature)'),
                                h('span', { style: EC_MUTED }, 'Signature is shown as-is. Verification is not performed here.')
                            )
                        )
                        : h(EmptyHint, null,
                            h(Icon, { name: 'ShieldCheck', size: 22 }),
                            h('span', null, 'This token could not be decoded.'),
                            h('span', { style: { fontSize: 11 } }, decoded.error || 'Check that the header and payload are valid Base64 URL JSON.')
                        )
            ),
            h(Stats, null,
                h('span', null, 'Parts: ', h('b', { style: { color: 'var(--text2)' } }, input ? input.trim().split('.').length : 0)),
                h('span', null, 'Expiry: ', h('b', {
                    style: {
                        color: claims.filter(function (claim) { return claim.key === 'exp' && claim.state === 'bad'; }).length
                            ? 'var(--red)' : 'var(--green)'
                    }
                }, claims.filter(function (claim) { return claim.key === 'exp'; })[0]
                    ? (claims.filter(function (claim) { return claim.key === 'exp'; })[0].state === 'bad' ? 'Expired' : 'Valid')
                    : 'No exp claim')),
                h('span', { style: { marginLeft: 'auto' } }, 'Local decoding · signature not verified')
            )
        );
    }

    /* ── Hashes ── */

    function HashTool(props) {
        var Icon = props.Icon;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();
        var inputPair = useDraft('daily_es_hash_input', '');
        var input = inputPair[0], setInput = inputPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var hashes = useMemo(function () {
            return [
                { label: 'MD5', value: hashMd5(input), note: '128-bit · legacy, avoid for new systems' },
                { label: 'SHA-1', value: hashSha1(input), note: '160-bit · legacy, avoid for new systems' },
                { label: 'SHA-256', value: hashSha256(input), note: '256-bit · recommended default' }
            ];
        }, [input]);

        return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h('span', { style: LABEL }, 'Hashes update as you type'),
                h('div', { style: { marginLeft: 'auto' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Copy',
                        onClick: function () {
                            copyText(hashes.map(function (item) { return item.label + ': ' + item.value; }).join('\n'))
                                .then(function (ok) { if (ok) markCopied('Copied'); });
                        }, disabled: !input, title: 'Copy every hash'
                    }, copied || 'Copy all'),
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); }, title: 'Clear input' })
                )
            ),
            h('div', {
                className: 'panel-body',
                style: { flex: 1, display: 'flex', flexDirection: mobile ? 'column' : 'row', minHeight: 0, overflow: 'hidden' }
            },
                h(Pane, {
                    title: 'Text to hash', meta: input.length + ' chars · ' + byteLength(input) + ' bytes',
                    border: mobile, vertical: mobile
                },
                    h('textarea', {
                        value: input,
                        onChange: function (event) { setInput(event.target.value); },
                        placeholder: 'Paste text, a token or a password to inspect…',
                        spellCheck: false,
                        style: TEXTAREA,
                        'aria-label': 'Text to hash'
                    })
                ),
                h(Pane, { title: 'Digests', meta: 'Computed locally', border: false },
                    h('div', { style: { flex: 1, overflow: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 10 } },
                        hashes.map(function (item) {
                            return h('div', { key: item.label, style: EC_CARD },
                                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                                    h('span', { style: EC_TITLE }, item.label),
                                    h('span', { style: EC_MUTED }, item.note),
                                    h('span', { style: { marginLeft: 'auto' } },
                                        h(Btn, {
                                            Icon: Icon, icon: 'Copy',
                                            onClick: function () {
                                                copyText(item.value).then(function (ok) { if (ok) markCopied(item.label); });
                                            }, title: 'Copy ' + item.label
                                        }, 'Copy')
                                    )
                                ),
                                h('code', {
                                    style: Object.assign({}, EC_VALUE, {
                                        fontFamily: MONO, fontSize: 11.5, letterSpacing: '.02em'
                                    })
                                }, item.value)
                            );
                        })
                    )
                )
            ),
            h(Stats, null,
                h('span', null, 'Input: ', h('b', { style: { color: 'var(--text2)' } }, formatBytes(byteLength(input)))),
                h('span', null, 'Algorithms: ', h('b', { style: { color: 'var(--text2)' } }, 'MD5 · SHA-1 · SHA-256')),
                h('span', { style: { marginLeft: 'auto' } }, copied ? copied + ' copied' : 'Hashing stays on this device')
            )
        );
    }

    /* ── Generators ── */

    function GeneratorTool(props) {
        var Icon = props.Icon;
        var useState = window.React.useState;
        var mobile = useCompact();
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var uuidPair = useState(function () { return uuidV4(); });
        var uuid = uuidPair[0], setUuid = uuidPair[1];
        var ulidPair = useState(function () { return generateUlid(Date.now()); });
        var ulid = ulidPair[0], setUlid = ulidPair[1];

        var defaultOptions = { length: 20, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: true };
        var optionPair = useState(defaultOptions);
        var passwordOptions = optionPair[0], setPasswordOptions = optionPair[1];
        var passwordPair = useState(function () { return generatePassword(defaultOptions); });
        var password = passwordPair[0], setPassword = passwordPair[1];
        var entropy = passwordEntropy(password);

        var secretPair = useState('hex');
        var secretFormat = secretPair[0], setSecretFormat = secretPair[1];
        var secretBytesPair = useState('32');
        var secretBytes = secretBytesPair[0], setSecretBytes = secretBytesPair[1];
        var secretPairValue = useState(function () { return secretFromBytes(32, 'hex'); });
        var secret = secretPairValue[0], setSecret = secretPairValue[1];

        function setPasswordOption(name, value) {
            setPasswordOptions(function (previous) {
                var next = Object.assign({}, previous);
                next[name] = value;
                return next;
            });
        }

        function regeneratePassword() {
            setPassword(generatePassword(passwordOptions));
        }

        function regenerateSecret() {
            setSecret(secretFromBytes(secretBytes, secretFormat));
        }

        function cycleSecretFormat(format) {
            setSecretFormat(format);
            setSecret(secretFromBytes(secretBytes, format));
        }

        function cycleSecretBytes(bytes) {
            setSecretBytes(bytes);
            setSecret(secretFromBytes(bytes, secretFormat));
        }

        var meterColor = entropy.bits >= 70 ? 'var(--green)'
            : entropy.bits >= 45 ? 'var(--amber)' : 'var(--red)';
        var meterWidth = Math.max(4, Math.min(100, Math.round(entropy.bits / 128 * 100)));

        return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h('span', { style: LABEL }, 'Random values come from your browser’s secure generator'),
                h('div', { style: { marginLeft: 'auto' } },
                    h(Btn, {
                        Icon: Icon, icon: 'Copy',
                        onClick: function () {
                            copyText([uuid, ulid, password, secret].join('\n'))
                                .then(function (ok) { if (ok) markCopied('All values copied'); });
                        }, title: 'Copy generated values'
                    }, copied || 'Copy all')
                )
            ),
            h('div', { style: EC_SCROLL },
                h('div', {
                    style: {
                        display: 'grid', gap: 10,
                        gridTemplateColumns: mobile ? '1fr' : 'repeat(auto-fit, minmax(300px, 1fr))'
                    }
                },
                    /* UUID + ULID */
                    h('div', { style: EC_CARD },
                        h('span', { style: EC_TITLE }, 'Identifiers'),
                        h('label', { style: Object.assign({}, EC_MUTED, { fontWeight: 600 }) }, 'UUID v4'),
                        ecValueRow({ Icon: Icon, value: uuid, label: 'UUID', copied: copied === 'UUID' ? 'Copied' : '', onCopied: markCopied }),
                        h('div', { style: { display: 'flex', gap: 6 } },
                            h(Btn, { Icon: Icon, icon: 'RefreshCw', onClick: function () { setUuid(uuidV4()); } }, 'New UUID')
                        ),
                        h('label', { style: Object.assign({}, EC_MUTED, { fontWeight: 600, marginTop: 4 }) }, 'ULID (sortable, timestamp first)'),
                        ecValueRow({ Icon: Icon, value: ulid, label: 'ULID', copied: copied === 'ULID' ? 'Copied' : '', onCopied: markCopied }),
                        h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
                            h(Btn, { Icon: Icon, icon: 'RefreshCw', onClick: function () { setUlid(generateUlid(Date.now())); } }, 'New ULID'),
                            h('span', { style: EC_MUTED }, 'Time: ', formatDateTime(ulidToTime(ulid), 'UTC'))
                        )
                    ),
                    /* Password */
                    h('div', { style: EC_CARD },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
                            h('span', { style: EC_TITLE }, 'Password / secret'),
                            h('span', {
                                style: {
                                    marginLeft: 'auto', fontSize: 10.5, fontWeight: 700, color: meterColor
                                }
                            }, entropy.label + ' · ' + entropy.bits + ' bits')
                        ),
                        ecValueRow({
                            Icon: Icon, value: password, label: 'password',
                            copied: copied === 'password' ? 'Copied' : '', onCopied: markCopied
                        }),
                        h('div', {
                            style: {
                                height: 5, borderRadius: 4, background: 'var(--bg4)', overflow: 'hidden'
                            }
                        }, h('div', {
                            style: { width: meterWidth + '%', height: '100%', background: meterColor, transition: '.15s' }
                        })),
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                            h('label', { style: LABEL }, 'Length',
                                h('input', {
                                    type: 'number', min: 4, max: 128, value: passwordOptions.length,
                                    onChange: function (event) {
                                        setPasswordOption('length', parseInt(event.target.value, 10) || 16);
                                    },
                                    style: Object.assign({}, INPUT, { width: 68, padding: '4px 6px' })
                                })
                            ),
                            h('input', {
                                type: 'range', min: 4, max: 64, value: Math.min(64, passwordOptions.length),
                                onChange: function (event) { setPasswordOption('length', parseInt(event.target.value, 10)); },
                                'aria-label': 'Password length',
                                style: { flex: 1, minWidth: 90, accentColor: 'var(--blue)' }
                            })
                        ),
                        h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap' } },
                            h(Check, { checked: passwordOptions.lower, onChange: function (value) { setPasswordOption('lower', value); } }, 'a-z'),
                            h(Check, { checked: passwordOptions.upper, onChange: function (value) { setPasswordOption('upper', value); } }, 'A-Z'),
                            h(Check, { checked: passwordOptions.digits, onChange: function (value) { setPasswordOption('digits', value); } }, '0-9'),
                            h(Check, { checked: passwordOptions.symbols, onChange: function (value) { setPasswordOption('symbols', value); } }, '!@#$'),
                            h(Check, {
                                checked: passwordOptions.noAmbiguous,
                                onChange: function (value) { setPasswordOption('noAmbiguous', value); }
                            }, 'No 0/O/1/l')
                        ),
                        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                            h(Btn, { Icon: Icon, icon: 'RefreshCw', primary: true, onClick: regeneratePassword }, 'Generate password'),
                            h(Btn, {
                                Icon: Icon, icon: 'KeyRound', onClick: function () {
                                    setPassword(secretFromBytes(24, 'base64url').slice(0, 32));
                                }, title: 'Generate a random secret instead'
                            }, 'Use secret')
                        ),
                        h('div', { style: { borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 } },
                            h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                                h('span', { style: EC_TITLE }, 'Secret'),
                                h(Select, {
                                    value: secretFormat, onChange: cycleSecretFormat, title: 'Secret format',
                                    options: [{ value: 'hex', label: 'Hex' }, { value: 'base64url', label: 'Base64 URL' }],
                                    style: { width: 'auto', padding: '3px 6px', fontSize: 11 }
                                }),
                                h(Select, {
                                    value: secretBytes, onChange: cycleSecretBytes, title: 'Secret size',
                                    options: [{ value: '16', label: '16 bytes' }, { value: '24', label: '24 bytes' },
                                        { value: '32', label: '32 bytes' }, { value: '64', label: '64 bytes' }],
                                    style: { width: 'auto', padding: '3px 6px', fontSize: 11 }
                                }),
                                h(Btn, { Icon: Icon, icon: 'RefreshCw', onClick: regenerateSecret, title: 'Generate a new secret' }, 'New')
                            ),
                            ecValueRow({
                                Icon: Icon, value: secret, label: 'secret',
                                copied: copied === 'secret' ? 'Copied' : '', onCopied: markCopied
                            })
                        )
                    )
                )
            ),
            h(Stats, null,
                h('span', null, 'Identifiers: ', h('b', { style: { color: 'var(--text2)' } }, 'UUID v4 · ULID')),
                h('span', null, 'Password entropy: ', h('b', { style: { color: meterColor } }, entropy.bits + ' bits')),
                h('span', { style: { marginLeft: 'auto' } }, 'Generated locally · nothing stored')
            )
        );
    }

    /* ── Timestamp ── */

    function TimestampTool(props) {
        var Icon = props.Icon;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();
        var inputPair = useDraft('daily_es_time_input', String(Math.floor(Date.now() / 1000)));
        var input = inputPair[0], setInput = inputPair[1];
        var zonePair = useDraft('daily_es_time_zone', 'UTC');
        var zone = zonePair[0], setZone = zonePair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var parsed = useMemo(function () { return parseTimestampInput(input); }, [input]);
        var ms = parsed.ms;
        var zoneLabel = (TIME_ZONE_OPTIONS.filter(function (option) { return option.value === zone; })[0] || {}).label || zone;

        var rows = ms === null ? [] : [
            { label: 'Epoch seconds', value: String(Math.floor(ms / 1000)) },
            { label: 'Epoch milliseconds', value: String(ms) },
            { label: 'ISO 8601 (UTC)', value: new Date(ms).toISOString() },
            { label: 'Local time', value: formatDateTime(ms) },
            { label: zoneLabel, value: formatDateTime(ms, zone) },
            { label: 'Relative', value: relativeTimeFromNow(ms, Date.now()) }
        ];

        function setFromLocal(value) {
            if (!value) return;
            var time = new Date(value).getTime();
            if (!isNaN(time)) setInput(String(Math.floor(time / 1000)));
        }

        return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h('label', { style: LABEL }, 'Time zone',
                    h(Select, {
                        value: zone, onChange: setZone, title: 'Time zone',
                        options: TIME_ZONE_OPTIONS,
                        style: { width: 'auto', padding: '4px 8px', maxWidth: 220 }
                    })
                ),
                h(Btn, {
                    Icon: Icon, icon: 'Clock', primary: true,
                    onClick: function () { setInput(String(Math.floor(Date.now() / 1000))); },
                    title: 'Use the current time'
                }, 'Now'),
                h(Btn, {
                    Icon: Icon, icon: 'Copy',
                    onClick: function () {
                        copyText(rows.map(function (row) { return row.label + ': ' + row.value; }).join('\n'))
                            .then(function (ok) { if (ok) markCopied('Copied'); });
                    }, disabled: !rows.length, title: 'Copy every representation'
                }, copied || 'Copy all'),
                h('div', { style: { marginLeft: 'auto' } },
                    h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setInput(''); }, title: 'Clear input' })
                )
            ),
            h(ErrorNote, null, parsed.error),
            h('div', { style: EC_SCROLL },
                h('div', {
                    style: {
                        display: 'grid', gap: 10,
                        gridTemplateColumns: mobile ? '1fr' : 'minmax(0, 1fr) minmax(0, 1.1fr)'
                    }
                },
                    h('div', { style: EC_CARD },
                        h('span', { style: EC_TITLE }, 'Input'),
                        h('label', { style: EC_MUTED }, 'Epoch seconds, epoch milliseconds or an ISO date'),
                        h('input', {
                            type: 'text', value: input,
                            onChange: function (event) { setInput(event.target.value); },
                            placeholder: '1765000000 or 2026-12-07T10:30:00Z',
                            spellCheck: false,
                            style: Object.assign({}, INPUT, { width: '100%', fontFamily: MONO })
                        }),
                        h('label', { style: EC_MUTED }, '…or pick a local date and time'),
                        h('input', {
                            type: 'datetime-local', value: ms === null ? '' : toLocalDateTimeValue(ms),
                            onChange: function (event) { setFromLocal(event.target.value); },
                            style: Object.assign({}, INPUT, { width: '100%', fontFamily: MONO })
                        }),
                        h('span', { style: EC_MUTED },
                            'Values below 100,000,000,000 are treated as seconds; larger values as milliseconds.')
                    ),
                    h('div', { style: EC_CARD },
                        h('span', { style: EC_TITLE }, 'Converted'),
                        rows.length
                            ? rows.map(function (row) {
                                return h('div', {
                                    key: row.label,
                                    style: {
                                        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                                        padding: '5px 0', borderBottom: '1px solid var(--border)'
                                    }
                                },
                                    h('span', { style: { fontSize: 11, color: 'var(--text3)', minWidth: 130 } }, row.label),
                                    h('code', {
                                        style: {
                                            fontFamily: MONO, fontSize: 11.5, color: 'var(--text)',
                                            flex: 1, minWidth: 0, wordBreak: 'break-all'
                                        }
                                    }, row.value),
                                    h('button', {
                                        type: 'button',
                                        title: 'Copy ' + row.label,
                                        'aria-label': 'Copy ' + row.label,
                                        onClick: function () {
                                            copyText(row.value).then(function (ok) { if (ok) markCopied(row.label); });
                                        },
                                        style: {
                                            background: 'none', border: 'none', color: 'var(--text3)',
                                            cursor: 'pointer', padding: 2
                                        }
                                    }, h(Icon, { name: 'Copy', size: 12 }))
                                );
                            })
                            : h('span', { style: EC_MUTED }, 'Enter a value to see the converted dates.')
                    )
                ),
                h('div', { style: { marginTop: 10 } },
                    h(InfoNote, null, 'Time-zone conversion uses the browser’s Intl API. The selected zone is display-only and never changes your system clock.')
                )
            ),
            h(Stats, null,
                h('span', null, 'Zone: ', h('b', { style: { color: 'var(--text2)' } }, zoneLabel)),
                ms !== null ? h('span', null, 'ISO: ', h('b', { style: { color: 'var(--text2)' } }, new Date(ms).toISOString())) : null,
                h('span', { style: { marginLeft: 'auto' } }, 'Converted locally')
            )
        );
    }

    function EncodingSecurity(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var mobile = useCompact();
        var valuePair = useDraft('daily_es_tool', 'encode');
        var active = valuePair[0], setActive = valuePair[1];
        window.React.useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'encoding') return;
                if (['encode', 'jwt', 'hash', 'generate', 'time'].indexOf(detail.tab) !== -1) setActive(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);

        function renderTool() {
            if (active === 'jwt') return h(JwtDecoderTool, { Icon: Icon });
            if (active === 'hash') return h(HashTool, { Icon: Icon });
            if (active === 'generate') return h(GeneratorTool, { Icon: Icon });
            if (active === 'time') return h(TimestampTool, { Icon: Icon });
            return h(EncodeDecodeTool, { Icon: Icon });
        }

        return h(Panel, {
            title: 'Encoding & Security', icon: 'ShieldCheck', onClose: onClose,
            initW: 1080, initH: 680, storageKey: 'encodingsecurity'
        },
            h('div', { style: mobile ? Object.assign({}, EC_TAB_GRID, EC_TAB_STRIP_MOBILE) : EC_TAB_GRID, role: 'tablist', 'aria-label': 'Encoding and security tools' },
                ENCODING_TOOLS.map(function (tool) {
                    return h(EcTab, {
                        key: tool.id, Icon: Icon, icon: tool.icon, label: tool.label, hint: tool.hint, compact: mobile,
                        active: active === tool.id,
                        onClick: function () { setActive(tool.id); }
                    });
                })
            ),
            h('div', {
                style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }
            }, renderTool())
        );
    }

    /* ══════════════════════════════════════════════════════════
       FAKE TEST DATA GENERATOR

       Dependency-free generator (in the spirit of Faker.js, but with
       no CDN download) so bulk test data works fully offline, in
       keeping with Daily's offline shell. A seed makes a dataset
       reproducible: the same seed + settings always produce the same
       rows. Credit card numbers are Luhn-valid *test* numbers for
       payment-form testing — never real cards.
       ══════════════════════════════════════════════════════════ */

    var FAKE_FIELD_DEFS = [
        { key: 'id', label: 'ID', group: 'Personal' },
        { key: 'firstName', label: 'First name', group: 'Personal' },
        { key: 'lastName', label: 'Last name', group: 'Personal' },
        { key: 'username', label: 'Username', group: 'Personal' },
        { key: 'email', label: 'Email', group: 'Personal' },
        { key: 'phone', label: 'Phone', group: 'Personal' },
        { key: 'dateOfBirth', label: 'Date of birth', group: 'Personal' },
        { key: 'age', label: 'Age', group: 'Personal' },
        { key: 'streetAddress', label: 'Street address', group: 'Address' },
        { key: 'city', label: 'City', group: 'Address' },
        { key: 'state', label: 'State / region', group: 'Address' },
        { key: 'postalCode', label: 'Postal code / ZIP', group: 'Address' },
        { key: 'country', label: 'Country', group: 'Address' },
        { key: 'company', label: 'Company', group: 'Work & web' },
        { key: 'jobTitle', label: 'Job title', group: 'Work & web' },
        { key: 'website', label: 'Website', group: 'Work & web' },
        { key: 'creditCardNumber', label: 'Credit card number', group: 'Payment (test cards)' },
        { key: 'creditCardType', label: 'Card type', group: 'Payment (test cards)' },
        { key: 'creditCardExpiry', label: 'Card expiry', group: 'Payment (test cards)' },
        { key: 'creditCardCvv', label: 'Card CVV', group: 'Payment (test cards)' }
    ];

    /* Listed in canonical FAKE_FIELD_DEFS order so the opening dataset matches a fresh Generate. */
    var FAKE_DEFAULT_FIELDS = [
        'id', 'firstName', 'lastName', 'username', 'email', 'phone', 'dateOfBirth', 'age',
        'streetAddress', 'city', 'state', 'postalCode', 'country',
        'company', 'jobTitle',
        'creditCardNumber', 'creditCardType', 'creditCardExpiry'
    ];

    var FAKE_FIELD_GROUPS = ['Personal', 'Address', 'Work & web', 'Payment (test cards)'];

    var FAKE_LOCALES = {
        'en-US': {
            label: 'English (US)',
            country: 'United States',
            firstNames: [
                'James', 'Mary', 'John', 'Patricia', 'Robert', 'Jennifer', 'Michael', 'Linda',
                'William', 'Elizabeth', 'David', 'Barbara', 'Richard', 'Susan', 'Joseph', 'Jessica',
                'Thomas', 'Sarah', 'Charles', 'Karen', 'Daniel', 'Nancy', 'Matthew', 'Lisa',
                'Anthony', 'Betty', 'Mark', 'Margaret', 'Donald', 'Sandra', 'Steven', 'Ashley',
                'Paul', 'Kimberly', 'Andrew', 'Emily', 'Joshua', 'Michelle', 'Kevin', 'Amanda',
                'Brian', 'Melissa', 'George', 'Deborah', 'Timothy', 'Rebecca', 'Ronald', 'Laura'
            ],
            lastNames: [
                'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
                'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas',
                'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson', 'White',
                'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson', 'Walker', 'Young',
                'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Hill', 'Flores', 'Green',
                'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell', 'Mitchell', 'Carter'
            ],
            cities: [
                { city: 'New York', state: 'New York' }, { city: 'Los Angeles', state: 'California' },
                { city: 'Chicago', state: 'Illinois' }, { city: 'Houston', state: 'Texas' },
                { city: 'Phoenix', state: 'Arizona' }, { city: 'Philadelphia', state: 'Pennsylvania' },
                { city: 'San Antonio', state: 'Texas' }, { city: 'San Diego', state: 'California' },
                { city: 'Dallas', state: 'Texas' }, { city: 'San Jose', state: 'California' },
                { city: 'Austin', state: 'Texas' }, { city: 'Jacksonville', state: 'Florida' },
                { city: 'Columbus', state: 'Ohio' }, { city: 'Charlotte', state: 'North Carolina' },
                { city: 'Indianapolis', state: 'Indiana' }, { city: 'Seattle', state: 'Washington' },
                { city: 'Denver', state: 'Colorado' }, { city: 'Nashville', state: 'Tennessee' },
                { city: 'Boston', state: 'Massachusetts' }, { city: 'Portland', state: 'Oregon' }
            ],
            streetNames: ['Main', 'Oak', 'Maple', 'Cedar', 'Elm', 'Washington', 'Lincoln', 'Park', 'Hill', 'Sunset', 'River', 'Lake', 'Forest', 'Spring', 'Walnut', 'Chestnut', 'Highland', 'Meadow', 'Harbor', 'Summit'],
            streetSuffixes: ['Street', 'Avenue', 'Road', 'Lane', 'Drive', 'Boulevard', 'Court', 'Place', 'Way', 'Trail']
        },
        'en-GB': {
            label: 'English (UK)',
            country: 'United Kingdom',
            firstNames: [
                'Oliver', 'George', 'Arthur', 'Harry', 'Jack', 'Charlie', 'Noah', 'Alfie',
                'Leo', 'Freddie', 'Archie', 'Oscar', 'Henry', 'Theo', 'Frankie', 'Lucas',
                'Amelia', 'Olivia', 'Isla', 'Ava', 'Evie', 'Ivy', 'Freya', 'Grace',
                'Florence', 'Ella', 'Matilda', 'Sienna', 'Evelyn', 'Willow', 'Harper', 'Lily',
                'Sophia', 'Mia', 'Charlotte', 'Emily', 'Aria', 'Poppy', 'Daisy', 'Maisie'
            ],
            lastNames: [
                'Davies', 'Evans', 'Thomas', 'Roberts', 'Walker', 'Wright', 'Thompson', 'White',
                'Hughes', 'Edwards', 'Green', 'Hall', 'Wood', 'Harris', 'Martin', 'Clarke',
                'Lewis', 'Young', 'Gibson', 'Chapman', 'Hunt', 'Robertson', 'Hunter', 'Kelly',
                'King', 'Harrison', 'Cooper', 'Marshall', 'Ward', 'Fletcher', 'Webb', 'Simpson',
                'Palmer', 'Holmes', 'Richards', 'Coleman'
            ],
            cities: [
                { city: 'London', state: 'Greater London' }, { city: 'Birmingham', state: 'West Midlands' },
                { city: 'Manchester', state: 'Greater Manchester' }, { city: 'Leeds', state: 'West Yorkshire' },
                { city: 'Glasgow', state: 'Scotland' }, { city: 'Edinburgh', state: 'Scotland' },
                { city: 'Cardiff', state: 'Wales' }, { city: 'Belfast', state: 'Northern Ireland' },
                { city: 'Bristol', state: 'South West England' }, { city: 'Liverpool', state: 'North West England' },
                { city: 'Sheffield', state: 'South Yorkshire' }, { city: 'Newcastle', state: 'North East England' },
                { city: 'Brighton', state: 'South East England' }, { city: 'Oxford', state: 'South East England' },
                { city: 'Cambridge', state: 'East of England' }, { city: 'York', state: 'Yorkshire' },
                { city: 'Bath', state: 'South West England' }, { city: 'Norwich', state: 'East of England' },
                { city: 'Exeter', state: 'South West England' }, { city: 'Inverness', state: 'Scotland' }
            ],
            streetNames: ['High', 'Station', 'Church', 'Victoria', 'Albert', 'Queen', 'King', 'Mill', 'Park', 'North', 'South', 'West', 'East', 'London', 'Manchester', 'Abbey', 'Castle', 'Garden', 'Bridge', 'Market'],
            streetSuffixes: ['Road', 'Street', 'Lane', 'Avenue', 'Way', 'Close', 'Drive', 'Crescent', 'Terrace', 'Hill']
        },
        'en-IN': {
            label: 'English (IN)',
            country: 'India',
            firstNames: [
                'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Krishna',
                'Ishaan', 'Rohan', 'Kabir', 'Ananya', 'Aadhya', 'Diya', 'Myra', 'Sara',
                'Priya', 'Aisha', 'Kavya', 'Ishita', 'Sneha', 'Pooja', 'Neha', 'Riya',
                'Meera', 'Divya', 'Nisha', 'Aditi', 'Kiran', 'Vikram', 'Arun', 'Deepak',
                'Lakshmi', 'Rahul', 'Manish', 'Suresh', 'Anita', 'Ramesh', 'Sunita', 'Vijay'
            ],
            lastNames: [
                'Sharma', 'Verma', 'Patel', 'Gupta', 'Singh', 'Kumar', 'Das', 'Nair',
                'Menon', 'Iyer', 'Reddy', 'Rao', 'Chowdhury', 'Banerjee', 'Bose', 'Mishra',
                'Pandey', 'Yadav', 'Tiwari', 'Joshi', 'Kulkarni', 'Patil', 'Desai', 'Mehta',
                'Kapoor', 'Malhotra', 'Chopra', 'Saxena', 'Agarwal', 'Shah', 'Bhatt', 'Trivedi',
                'Pillai', 'Shetty', 'Hegde', 'Kaur'
            ],
            cities: [
                { city: 'Mumbai', state: 'Maharashtra' }, { city: 'Delhi', state: 'Delhi' },
                { city: 'Bengaluru', state: 'Karnataka' }, { city: 'Hyderabad', state: 'Telangana' },
                { city: 'Chennai', state: 'Tamil Nadu' }, { city: 'Kolkata', state: 'West Bengal' },
                { city: 'Pune', state: 'Maharashtra' }, { city: 'Ahmedabad', state: 'Gujarat' },
                { city: 'Jaipur', state: 'Rajasthan' }, { city: 'Lucknow', state: 'Uttar Pradesh' },
                { city: 'Kochi', state: 'Kerala' }, { city: 'Indore', state: 'Madhya Pradesh' },
                { city: 'Surat', state: 'Gujarat' }, { city: 'Nagpur', state: 'Maharashtra' },
                { city: 'Patna', state: 'Bihar' }, { city: 'Bhopal', state: 'Madhya Pradesh' },
                { city: 'Coimbatore', state: 'Tamil Nadu' }, { city: 'Visakhapatnam', state: 'Andhra Pradesh' },
                { city: 'Chandigarh', state: 'Chandigarh' }, { city: 'Guwahati', state: 'Assam' }
            ],
            streetNames: ['MG', 'Main', 'Park', 'Station', 'College', 'Temple', 'Market', 'Gandhi', 'Nehru', 'Lake', 'River', 'Hill', 'Garden', 'Model', 'Civil', 'Industrial', 'University', 'Hospital', 'School', 'Fort'],
            streetSuffixes: ['Road', 'Street', 'Marg', 'Lane', 'Nagar', 'Avenue', 'Circle', 'Chowk', 'Path', 'Extension']
        }
    };

    var FAKE_EMAIL_DOMAINS = ['example.com', 'example.net', 'example.org', 'mail.example.com', 'inbox.example.net'];

    var FAKE_COMPANY_PREFIXES = [
        'Acme', 'Northwind', 'Summit', 'BluePeak', 'NovaTech', 'BrightLine', 'CoreCraft', 'Evergreen',
        'HarborLight', 'PixelForge', 'Silverline', 'UrbanNest', 'GreenField', 'Redwood', 'Lakeshore',
        'Ironclad', 'Wildflower', 'Cascade', 'Pioneer', 'Meridian'
    ];
    var FAKE_COMPANY_SUFFIXES = ['Labs', 'Group', 'Solutions', 'Studio', 'Systems', 'Partners', 'Consulting', 'Industries', 'Technologies', 'Holdings'];
    var FAKE_JOB_TITLES = [
        'Software Engineer', 'Product Manager', 'Data Analyst', 'UX Designer', 'Teacher', 'Nurse',
        'Accountant', 'Marketing Manager', 'Sales Representative', 'Electrician', 'Chef', 'Architect',
        'Pharmacist', 'Management Consultant', 'Customer Support Specialist', 'Civil Engineer',
        'Content Writer', 'Project Coordinator', 'HR Manager', 'Graphic Designer', 'Bank Clerk',
        'Lab Technician', 'Real Estate Agent', 'Operations Manager'
    ];

    var FAKE_CARD_BRANDS = {
        visa: { label: 'Visa', prefixes: ['4'], length: 16, cvvLength: 3 },
        mastercard: { label: 'Mastercard', prefixes: ['51', '52', '53', '54', '55'], length: 16, cvvLength: 3 },
        amex: { label: 'American Express', prefixes: ['34', '37'], length: 15, cvvLength: 4 },
        discover: { label: 'Discover', prefixes: ['6011'], length: 16, cvvLength: 3 }
    };
    var FAKE_CARD_BRAND_KEYS = ['visa', 'mastercard', 'amex', 'discover'];

    /* xmur3 string hash feeding a mulberry32 PRNG — small, fast and stable across browsers. */
    function createSeededRandom(seed) {
        var text = String(seed === null || seed === undefined ? '' : seed);
        var hash = 1779033703 ^ text.length;
        for (var index = 0; index < text.length; index++) {
            hash = Math.imul(hash ^ text.charCodeAt(index), 3432918353);
            hash = hash << 13 | hash >>> 19;
        }
        hash = Math.imul(hash ^ hash >>> 16, 2246822507);
        hash = Math.imul(hash ^ hash >>> 13, 3266489909);
        var state = (hash ^ hash >>> 16) >>> 0;
        return function () {
            state = state + 0x6D2B79F5 | 0;
            var value = Math.imul(state ^ state >>> 15, 1 | state);
            value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
            return ((value ^ value >>> 14) >>> 0) / 4294967296;
        };
    }

    function pad2(value) { return (value < 10 ? '0' : '') + value; }

    function fakePick(rng, list) {
        var index = Math.floor(rng() * list.length);
        if (index < 0) index = 0;
        if (index >= list.length) index = list.length - 1;
        return list[index];
    }

    function fakeInt(rng, min, max) {
        var value = min + Math.floor(rng() * (max - min + 1));
        return Math.min(max, Math.max(min, value));
    }

    function fakeDigitString(rng, count) {
        var out = '';
        for (var index = 0; index < count; index++) out += Math.floor(rng() * 10);
        return out;
    }

    function fakeSlug(value) {
        var text = String(value || '');
        if (text.normalize) text = text.normalize('NFD');
        return text.toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    function fakeFieldLabel(key) {
        for (var index = 0; index < FAKE_FIELD_DEFS.length; index++) {
            if (FAKE_FIELD_DEFS[index].key === key) return FAKE_FIELD_DEFS[index].label;
        }
        return key;
    }

    function luhnCheckDigit(payload) {
        var digits = String(payload || '');
        var sum = 0;
        var doubleDigit = true;
        for (var index = digits.length - 1; index >= 0; index--) {
            var digit = parseInt(digits.charAt(index), 10);
            if (isNaN(digit)) continue;
            if (doubleDigit) { digit *= 2; if (digit > 9) digit -= 9; }
            sum += digit;
            doubleDigit = !doubleDigit;
        }
        return String((10 - (sum % 10)) % 10);
    }

    function isLuhnValid(number) {
        var digits = String(number || '').replace(/\D/g, '');
        if (!digits) return false;
        var sum = 0;
        var doubleDigit = false;
        for (var index = digits.length - 1; index >= 0; index--) {
            var digit = parseInt(digits.charAt(index), 10);
            if (doubleDigit) { digit *= 2; if (digit > 9) digit -= 9; }
            sum += digit;
            doubleDigit = !doubleDigit;
        }
        return sum % 10 === 0;
    }

    function generateTestCreditCard(rng, brand, baseYear) {
        var randomFn = typeof rng === 'function' ? rng : Math.random;
        var requested = brand;
        if (typeof rng === 'string') {
            requested = rng;
            randomFn = Math.random;
            if (typeof brand === 'number') baseYear = brand;
        }
        var key = FAKE_CARD_BRANDS[requested] ? requested : fakePick(randomFn, FAKE_CARD_BRAND_KEYS);
        var spec = FAKE_CARD_BRANDS[key];
        var filled = fakePick(randomFn, spec.prefixes);
        while (filled.length < spec.length - 1) filled += String(Math.floor(randomFn() * 10));
        var number = filled + luhnCheckDigit(filled);
        var yearBase = typeof baseYear === 'number' && isFinite(baseYear) ? baseYear : new Date().getFullYear();
        var expiryMonth = fakeInt(randomFn, 1, 12);
        var expiryYear = yearBase + fakeInt(randomFn, 1, 5);
        var cvv = '';
        while (cvv.length < spec.cvvLength) cvv += String(Math.floor(randomFn() * 10));
        return {
            brand: key,
            type: spec.label,
            number: number,
            expiry: pad2(expiryMonth) + '/' + pad2(expiryYear % 100),
            cvv: cvv
        };
    }

    function normalizeFakeOptions(options) {
        var settings = options || {};
        var localeKey = FAKE_LOCALES[settings.locale] ? settings.locale : 'en-US';
        var requestedFields = Array.isArray(settings.fields) && settings.fields.length ? settings.fields : FAKE_DEFAULT_FIELDS;
        var fields = [];
        FAKE_FIELD_DEFS.forEach(function (def) {
            if (requestedFields.indexOf(def.key) !== -1) fields.push(def.key);
        });
        if (!fields.length) fields = FAKE_DEFAULT_FIELDS.slice();
        var rowCount = parseInt(settings.rowCount, 10);
        if (isNaN(rowCount)) rowCount = 25;
        rowCount = Math.max(1, Math.min(10000, rowCount));
        var brand = (settings.cardBrand === 'any' || FAKE_CARD_BRANDS[settings.cardBrand]) ? settings.cardBrand : 'any';
        var seed = settings.seed === undefined || settings.seed === null ? '' : String(settings.seed);
        var rng;
        if (typeof settings.rng === 'function') rng = settings.rng;
        else if (seed.trim() !== '') rng = createSeededRandom(seed);
        else rng = Math.random;
        var unique = settings.unique !== undefined ? !!settings.unique
            : (settings.uniqueEmails !== undefined ? !!settings.uniqueEmails : true);
        var nowMs;
        if (typeof settings.now === 'number' && isFinite(settings.now)) nowMs = settings.now;
        else if (settings.now && typeof settings.now.getTime === 'function') nowMs = settings.now.getTime();
        else if (settings.now) {
            var parsed = Date.parse(settings.now);
            nowMs = isNaN(parsed) ? Date.now() : parsed;
        } else nowMs = Date.now();
        return {
            fields: fields,
            rowCount: rowCount,
            locale: localeKey,
            cardBrand: brand,
            seed: seed,
            rng: rng,
            unique: unique,
            idType: settings.idType === 'sequential' ? 'sequential' : 'uuid',
            now: nowMs
        };
    }

    function fakePhone(rng, localeKey) {
        if (localeKey === 'en-GB') {
            var gbDigits = '7' + fakeDigitString(rng, 9);
            return '+44 ' + gbDigits.slice(0, 4) + ' ' + gbDigits.slice(4, 7) + ' ' + gbDigits.slice(7);
        }
        if (localeKey === 'en-IN') {
            var mobile = String(fakeInt(rng, 6, 9)) + fakeDigitString(rng, 4);
            return '+91 ' + mobile + ' ' + fakeDigitString(rng, 5);
        }
        var area = String(fakeInt(rng, 2, 9)) + fakeDigitString(rng, 2);
        var exchange = String(fakeInt(rng, 2, 9)) + fakeDigitString(rng, 2);
        return '+1 (' + area + ') ' + exchange + '-' + fakeDigitString(rng, 4);
    }

    function fakePostalCode(rng, localeKey) {
        if (localeKey === 'en-GB') {
            var pattern = fakePick(rng, ['AA9 9AA', 'A99 9AA', 'AA99 9AA', 'A9 9AA', 'AA9A 9AA']);
            var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
            var out = '';
            for (var index = 0; index < pattern.length; index++) {
                var character = pattern.charAt(index);
                if (character === 'A') out += letters.charAt(fakeInt(rng, 0, 25));
                else if (character === '9') out += String(Math.floor(rng() * 10));
                else out += character;
            }
            return out;
        }
        if (localeKey === 'en-IN') return String(fakeInt(rng, 1, 9)) + fakeDigitString(rng, 5);
        return String(fakeInt(rng, 1, 9)) + fakeDigitString(rng, 4);
    }

    function fakeFormatDateUTC(date) {
        return date.getUTCFullYear() + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate());
    }

    function fakeDateOfBirth(rng, nowMs) {
        var base = new Date(nowMs);
        var ageYears = fakeInt(rng, 18, 80);
        var dob = new Date(Date.UTC(base.getUTCFullYear() - ageYears, base.getUTCMonth(), base.getUTCDate()));
        dob.setUTCDate(dob.getUTCDate() - fakeInt(rng, 0, 364));
        return fakeFormatDateUTC(dob);
    }

    function fakeAge(dateOfBirth, nowMs) {
        var parts = String(dateOfBirth || '').split('-');
        if (parts.length !== 3) return null;
        var now = new Date(nowMs);
        var age = now.getUTCFullYear() - parseInt(parts[0], 10);
        var monthDiff = (now.getUTCMonth() + 1) - parseInt(parts[1], 10);
        if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < parseInt(parts[2], 10))) age -= 1;
        return age;
    }

    function fakeUuidFromRng(rng) {
        var bytes = [];
        for (var index = 0; index < 16; index++) bytes.push(Math.floor(rng() * 256));
        return uuidV4(bytes);
    }

    function fakeEmailParts(rng, firstName, lastName) {
        var first = fakeSlug(firstName);
        var last = fakeSlug(lastName);
        var style = fakeInt(rng, 1, 4);
        var local;
        if (style === 2) local = first + '_' + last;
        else if (style === 3) local = first.charAt(0) + last;
        else if (style === 4) local = first + '.' + last + String(fakeInt(rng, 2, 99));
        else local = first + '.' + last;
        return { local: local, domain: fakePick(rng, FAKE_EMAIL_DOMAINS) };
    }

    function fakeUsername(rng, firstName, lastName) {
        var first = fakeSlug(firstName);
        var last = fakeSlug(lastName);
        var style = fakeInt(rng, 1, 3);
        if (style === 2) return first + '_' + last;
        if (style === 3) return first + last + String(fakeInt(rng, 2, 99));
        return first + '.' + last;
    }

    /*
     * Every underlying value is generated in a fixed order for each row, then
     * projected onto the selected fields. That keeps a person's email, card
     * etc. stable when the same seed is reused with a different field subset.
     */
    function generateFakeData(options) {
        var settings = normalizeFakeOptions(options);
        var locale = FAKE_LOCALES[settings.locale];
        var referenceYear = new Date(settings.now).getUTCFullYear();
        var rng = settings.rng;
        var seenEmails = Object.create(null);
        var seenUsernames = Object.create(null);
        var rows = [];

        for (var index = 0; index < settings.rowCount; index++) {
            var firstName = fakePick(rng, locale.firstNames);
            var lastName = fakePick(rng, locale.lastNames);
            var place = fakePick(rng, locale.cities);
            var emailParts = fakeEmailParts(rng, firstName, lastName);
            var username = fakeUsername(rng, firstName, lastName);
            var phone = fakePhone(rng, settings.locale);
            var dateOfBirth = fakeDateOfBirth(rng, settings.now);
            var streetAddress = String(fakeInt(rng, 1, 9999)) + ' ' + fakePick(rng, locale.streetNames) + ' ' + fakePick(rng, locale.streetSuffixes);
            var postalCode = fakePostalCode(rng, settings.locale);
            var company = fakePick(rng, FAKE_COMPANY_PREFIXES) + ' ' + fakePick(rng, FAKE_COMPANY_SUFFIXES);
            var jobTitle = fakePick(rng, FAKE_JOB_TITLES);
            var card = generateTestCreditCard(rng, settings.cardBrand, referenceYear);
            var id = settings.idType === 'sequential' ? String(index + 1) : fakeUuidFromRng(rng);

            var values = {
                id: id,
                firstName: firstName,
                lastName: lastName,
                username: username,
                email: emailParts.local + '@' + emailParts.domain,
                phone: phone,
                dateOfBirth: dateOfBirth,
                age: fakeAge(dateOfBirth, settings.now),
                streetAddress: streetAddress,
                city: place.city,
                state: place.state,
                postalCode: postalCode,
                country: locale.country,
                company: company,
                jobTitle: jobTitle,
                website: 'https://www.' + fakeSlug(company) + '.example',
                creditCardNumber: card.number,
                creditCardType: card.type,
                creditCardExpiry: card.expiry,
                creditCardCvv: card.cvv
            };

            var row = {};
            settings.fields.forEach(function (key) { row[key] = values[key]; });

            if (settings.unique) {
                if (row.email) {
                    var emailCounter = 2;
                    var emailLocal = emailParts.local;
                    while (seenEmails[row.email]) {
                        row.email = emailLocal + emailCounter + '@' + emailParts.domain;
                        emailCounter += 1;
                    }
                    seenEmails[row.email] = true;
                }
                if (row.username) {
                    var baseUsername = username;
                    var userCounter = 2;
                    while (seenUsernames[row.username]) {
                        row.username = baseUsername + userCounter;
                        userCounter += 1;
                    }
                    seenUsernames[row.username] = true;
                }
            }

            rows.push(row);
        }
        return rows;
    }

    function fakeCsvCell(value) {
        if (value === null || value === undefined) return '';
        var text = String(value);
        return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    }

    function rowsToCsv(rows, fields) {
        var list = Array.isArray(rows) ? rows : [];
        var keys = Array.isArray(fields) && fields.length ? fields.slice() : (list[0] ? Object.keys(list[0]) : []);
        if (!keys.length) return '';
        var lines = [keys.map(fakeCsvCell).join(',')];
        list.forEach(function (row) {
            lines.push(keys.map(function (key) { return fakeCsvCell(row ? row[key] : ''); }).join(','));
        });
        return lines.join('\n');
    }

    function rowsToJson(rows, pretty) {
        return JSON.stringify(Array.isArray(rows) ? rows : [], null, pretty === false ? 0 : 2);
    }

    /* ══════════════════════════════════════════════════════════
       FAKE TEST DATA — SCHEMA-DRIVEN GENERATION

       Paste a JSON Schema (draft-07 / 2020-12 subset: objects,
       arrays, enums, formats, bounds, lengths, simple patterns and
       internal $refs) or plain sample JSON, and rows are generated
       in exactly that structure. Property names act as hints
       (email -> a fake email, age -> 18-80, ...), with sibling
       first/last names reused so a row's email matches its person.
       ══════════════════════════════════════════════════════════ */

    var FAKE_SCHEMA_TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];
    var FAKE_KNOWN_FORMATS = ['email', 'date', 'date-time', 'time', 'uuid', 'guid', 'uri', 'url', 'hostname', 'ipv4', 'ipv6', 'phone', 'credit-card', 'creditcard', 'password', 'byte', 'binary', 'regex'];
    var FAKE_SCHEMA_KEYS = ['$schema', '$id', '$ref', '$defs', 'definitions', 'type', 'title', 'description', 'properties', 'required', 'items', 'prefixItems', 'additionalProperties', 'patternProperties', 'enum', 'const', 'format', 'minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', 'anyOf', 'oneOf', 'allOf', 'not', 'default', 'examples'];
    var FAKE_WORDS = ['river', 'summit', 'harbor', 'meadow', 'cedar', 'amber', 'birch', 'cascade', 'delta', 'ember', 'field', 'grove', 'harvest', 'island', 'juniper', 'keel', 'lakeside', 'maple', 'north', 'onyx', 'prairie', 'quartz', 'ridge', 'sierra', 'tundra', 'upland', 'valley', 'willow', 'yonder', 'zephyr', 'alpha', 'beacon', 'cobalt', 'dune', 'elm', 'fjord'];
    var FAKE_STATUSES = ['active', 'pending', 'completed', 'inactive', 'draft'];

    var FAKE_SCHEMA_EXAMPLE = JSON.stringify({
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        required: ['id', 'firstName', 'lastName', 'email', 'age', 'address', 'tags', 'orders'],
        properties: {
            id: { type: 'integer', minimum: 1 },
            firstName: { type: 'string', minLength: 2, maxLength: 20 },
            lastName: { type: 'string' },
            email: { type: 'string', format: 'email' },
            age: { type: 'integer', minimum: 18, maximum: 80 },
            address: {
                type: 'object',
                required: ['city', 'postalCode', 'country'],
                properties: {
                    street: { type: 'string' },
                    city: { type: 'string' },
                    postalCode: { type: 'string' },
                    country: { type: 'string', enum: ['United States', 'United Kingdom', 'India'] }
                }
            },
            tags: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: ['alpha', 'beta', 'urgent', 'reviewed'] } },
            orders: {
                type: 'array', minItems: 1, maxItems: 2,
                items: {
                    type: 'object',
                    properties: {
                        orderId: { type: 'string', format: 'uuid' },
                        total: { type: 'number', minimum: 0, maximum: 500 },
                        status: { type: 'string', enum: ['pending', 'paid', 'shipped'] }
                    }
                }
            },
            newsletter: { type: 'boolean' }
        }
    }, null, 2);

    var FAKE_SAMPLE_EXAMPLE = JSON.stringify({
        id: 1,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        phone: '+1 (555) 010-1234',
        age: 36,
        address: { street: '12 Analytical Way', city: 'London', postalCode: 'SW1A 1AA', country: 'United Kingdom' },
        tags: ['math', 'code'],
        active: true,
        score: 9.5
    }, null, 2);

    function fakeClone(value) {
        if (value === null || typeof value !== 'object') return value;
        try { return JSON.parse(JSON.stringify(value)); } catch (e) { return value; }
    }

    function fakeIsPlainObject(value) {
        return !!value && typeof value === 'object' && !Array.isArray(value);
    }

    function fakeNameTokens(name) {
        var spaced = String(name || '')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .replace(/[^A-Za-z0-9]+/g, ' ')
            .toLowerCase();
        return spaced.split(/\s+/).filter(function (token) { return !!token; });
    }

    function fakeHintForName(name) {
        var tokens = fakeNameTokens(name);
        var compact = tokens.join('');
        function has(token) { return tokens.indexOf(token) !== -1; }
        if (has('email')) return 'email';
        if (compact === 'firstname' || compact === 'givenname' || compact === 'forename') return 'firstName';
        if (compact === 'lastname' || compact === 'surname' || compact === 'familyname') return 'lastName';
        if (compact === 'fullname' || compact === 'displayname' || (has('full') && has('name'))) return 'fullName';
        if (has('username') || has('handle')) return 'username';
        if (has('phone') || has('mobile') || has('telephone')) return 'phone';
        if (compact === 'dateofbirth' || compact === 'dob' || compact === 'birthdate' || compact === 'birthday') return 'dateOfBirth';
        if (has('password') || has('passwd')) return 'password';
        if (compact === 'creditcard' || compact === 'creditcardnumber' || compact === 'cardnumber' || compact === 'ccnumber') return 'creditCard';
        if (has('cvv') || has('cvc')) return 'cvv';
        if (compact === 'cardexpiry' || compact === 'expiry' || compact === 'expires' || compact === 'expiration') return 'expiry';
        if (compact === 'streetaddress' || compact === 'address1' || compact === 'address2' || has('street')) return 'streetAddress';
        if (has('city') || has('town')) return 'city';
        if (compact === 'postalcode' || compact === 'pincode' || compact === 'zipcode' || compact === 'postcode' || has('zip') || (has('postal') && has('code'))) return 'postalCode';
        if (has('country')) return 'country';
        if (has('state') || has('region') || has('province') || has('county')) return 'state';
        if (has('company') || has('organisation') || has('organization') || has('employer')) return 'company';
        if (compact === 'jobtitle' || compact === 'occupation' || tokens[0] === 'job') return 'jobTitle';
        if (has('website') || has('url') || has('link') || has('homepage')) return 'website';
        if (has('uuid') || has('guid')) return 'uuid';
        if (tokens.length === 1 && tokens[0] === 'id') return 'id';
        if (has('age')) return 'age';
        if (has('salary') || has('wage') || has('income')) return 'salary';
        if (has('price') || has('amount') || has('cost') || has('total') || has('fee') || has('balance')) return 'money';
        if (has('quantity') || has('qty') || has('count') || has('stock')) return 'count';
        if (has('rating') || has('score')) return 'rating';
        if (has('year')) return 'year';
        if (has('status')) return 'status';
        if (tokens[0] === 'is' || tokens[0] === 'has' || tokens[0] === 'can' || has('active') || has('enabled')) return 'boolean';
        if (has('description') || has('summary') || has('comment') || has('message') || has('content') || has('body')) return 'sentence';
        if (has('title')) return 'title';
        if (has('name')) return 'fullName';
        if (has('code')) return 'code';
        if (has('address')) return 'streetAddress';
        return '';
    }

    function resolveFakeRef(root, ref) {
        if (typeof ref !== 'string' || ref.charAt(0) !== '#') return null;
        if (ref === '#') return root;
        if (ref.slice(0, 2) !== '#/') return null;
        var parts = ref.slice(2).split('/');
        var current = root;
        for (var index = 0; index < parts.length; index++) {
            var part = parts[index].replace(/~1/g, '/').replace(/~0/g, '~');
            try { part = decodeURIComponent(part); } catch (e) { /* keep raw part */ }
            if (current === null || typeof current !== 'object') return null;
            current = current[part];
            if (current === undefined) return null;
        }
        return current;
    }

    function fakeStringFromPattern(pattern, rng) {
        var source = String(pattern || '');
        var pos = 0;
        function fail() { throw new Error('Unsupported regex pattern: ' + source); }
        function peek() { return pos < source.length ? source.charAt(pos) : ''; }
        function parseAlternation() {
            var branches = [parseSequence()];
            while (peek() === '|') { pos += 1; branches.push(parseSequence()); }
            if (branches.length === 1) return branches[0];
            return function () { return fakePick(rng, branches)(); };
        }
        function parseSequence() {
            var parts = [];
            while (pos < source.length && peek() !== '|' && peek() !== ')') parts.push(parseRepeated());
            return function () {
                var out = '';
                parts.forEach(function (part) { out += part(); });
                return out;
            };
        }
        function parseRepeated() {
            var atom = parseAtom();
            var min = 1, max = 1, quantified = false;
            var ch = peek();
            if (ch === '*') { pos += 1; min = 0; max = 3; quantified = true; }
            else if (ch === '+') { pos += 1; min = 1; max = 3; quantified = true; }
            else if (ch === '?') { pos += 1; min = 0; max = 1; quantified = true; }
            else if (ch === '{') {
                var match = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(pos));
                if (match) {
                    pos += match[0].length;
                    min = parseInt(match[1], 10);
                    max = match[3] === undefined ? min : (match[3] === '' ? min + 3 : parseInt(match[3], 10));
                    if (max < min) max = min;
                    quantified = true;
                }
            }
            if (quantified && peek() === '?') pos += 1; /* lazy marker */
            return function () {
                var count = fakeInt(rng, min, max);
                var out = '';
                for (var index = 0; index < count; index++) out += atom();
                return out;
            };
        }
        function parseEscapeAtom() {
            var e = source.charAt(pos);
            if (!e) fail();
            pos += 1;
            switch (e) {
                case 'd': return function () { return String(fakeInt(rng, 0, 9)); };
                case 'D': return function () { return fakePick(rng, 'abcdefghijklmnopqrstuvwxyz'); };
                case 'w': return function () { return fakePick(rng, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'); };
                case 'W': return function () { return fakePick(rng, ' -_@#'); };
                case 's': return function () { return fakePick(rng, ' \t'); };
                case 'S': return function () { return fakePick(rng, 'abcdefghijklmnopqrstuvwxyz'); };
                case 'b': case 'B': case 'A': case 'z': case 'G': return function () { return ''; };
                case 'n': return function () { return '\n'; };
                case 'r': return function () { return '\r'; };
                case 't': return function () { return '\t'; };
                case 'f': return function () { return '\f'; };
                case 'v': return function () { return '\v'; };
                case '0': return function () { return '\0'; };
                case 'x': {
                    var hex = source.slice(pos, pos + 2);
                    if (!/^[0-9a-f]{2}$/i.test(hex)) fail();
                    pos += 2;
                    var code = parseInt(hex, 16);
                    return function () { return String.fromCharCode(code); };
                }
                case 'u': {
                    if (source.charAt(pos) === '{') {
                        var endBrace = source.indexOf('}', pos);
                        if (endBrace === -1) fail();
                        var cp = parseInt(source.slice(pos + 1, endBrace), 16);
                        if (isNaN(cp)) fail();
                        pos = endBrace + 1;
                        return function () { return String.fromCharCode(cp); };
                    }
                    var hex4 = source.slice(pos, pos + 4);
                    if (!/^[0-9a-f]{4}$/i.test(hex4)) fail();
                    pos += 4;
                    var code4 = parseInt(hex4, 16);
                    return function () { return String.fromCharCode(code4); };
                }
                default:
                    if (e >= '1' && e <= '9') fail(); /* backreference unsupported */
                    return function () { return e; };
            }
        }
        function parseClassChar() {
            var ch = source.charAt(pos);
            if (!ch) fail();
            if (ch !== '\\') { pos += 1; return ch; }
            pos += 1;
            var e = source.charAt(pos);
            if (!e) fail();
            pos += 1;
            if (e === 'n') return '\n';
            if (e === 'r') return '\r';
            if (e === 't') return '\t';
            if (e === 'f') return '\f';
            if (e === 'v') return '\v';
            if (e === '0') return '\0';
            if (e === 'x') {
                var hex = source.slice(pos, pos + 2);
                if (!/^[0-9a-f]{2}$/i.test(hex)) fail();
                pos += 2;
                return String.fromCharCode(parseInt(hex, 16));
            }
            if (e === 'u') {
                var hex4 = source.slice(pos, pos + 4);
                if (!/^[0-9a-f]{4}$/i.test(hex4)) fail();
                pos += 4;
                return String.fromCharCode(parseInt(hex4, 16));
            }
            if (e === 'd' || e === 'w' || e === 's' || e === 'D' || e === 'W' || e === 'S') fail();
            return e;
        }
        function parseClass() {
            var negated = false;
            if (peek() === '^') { negated = true; pos += 1; }
            var chars = [];
            var seen = Object.create(null);
            function addChar(c) { if (!seen[c]) { seen[c] = true; chars.push(c); } }
            function addPool(pool) { pool.split('').forEach(addChar); }
            var first = true;
            var closed = false;
            while (pos < source.length) {
                var ch = source.charAt(pos);
                if (ch === ']' && !first) { pos += 1; closed = true; break; }
                first = false;
                if (ch === '\\') {
                    var cleared = source.charAt(pos + 1);
                    if (cleared === 'd') { pos += 2; addPool('0123456789'); continue; }
                    if (cleared === 'w') { pos += 2; addPool('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'); continue; }
                    if (cleared === 's') { pos += 2; addPool(' \t\n\r'); continue; }
                    if (cleared === 'D' || cleared === 'S') { pos += 2; addPool('abcdefghijklmnopqrstuvwxyz'); continue; }
                    if (cleared === 'W') { pos += 2; addPool(' -_@#'); continue; }
                }
                var startChar = parseClassChar();
                if (peek() === '-' && pos + 1 < source.length && source.charAt(pos + 1) !== ']') {
                    pos += 1; /* range dash */
                    var endChar = parseClassChar();
                    var startCode = startChar.charCodeAt(0);
                    var endCode = endChar.charCodeAt(0);
                    for (var code = startCode; code <= endCode && code < startCode + 512; code++) addChar(String.fromCharCode(code));
                } else {
                    addChar(startChar);
                }
            }
            if (!closed) fail();
            if (negated) {
                var filtered = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,_-@#'.split('').filter(function (c) { return !seen[c]; });
                if (!filtered.length) fail();
                return function () { return fakePick(rng, filtered); };
            }
            if (!chars.length) fail();
            return function () { return fakePick(rng, chars); };
        }
        function parseAtom() {
            var ch = source.charAt(pos);
            if (!ch) fail();
            pos += 1;
            if (ch === '(') {
                if (source.slice(pos, pos + 2) === '?:') {
                    pos += 2;
                } else if (source.slice(pos, pos + 2) === '?=' || source.slice(pos, pos + 2) === '?!' || source.slice(pos, pos + 2) === '?<' && (source.charAt(pos + 2) === '=' || source.charAt(pos + 2) === '!')) {
                    fail();
                } else if (source.charAt(pos) === '?' && source.charAt(pos + 1) === '<') {
                    var closeName = source.indexOf('>', pos);
                    if (closeName === -1) fail();
                    pos = closeName + 1;
                } else if (source.charAt(pos) === '?') {
                    var flagEnd = pos + 1;
                    while (flagEnd < source.length && /[a-z-]/i.test(source.charAt(flagEnd))) flagEnd += 1;
                    if (source.charAt(flagEnd) === ':') pos = flagEnd + 1;
                    else fail();
                }
                var inner = parseAlternation();
                if (peek() !== ')') fail();
                pos += 1;
                return inner;
            }
            if (ch === '[') return parseClass();
            if (ch === '.') return function () { return fakePick(rng, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_'); };
            if (ch === '^' || ch === '$') return function () { return ''; };
            if (ch === '\\') return parseEscapeAtom();
            return function () { return ch; };
        }
        var generator = parseAlternation();
        if (pos < source.length) fail();
        return generator();
    }

    function fakePasswordFromRng(rng, length) {
        var letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
        var pool = letters + '0123456789!@#$%^&*';
        var out = '';
        for (var index = 0; index < length; index++) out += fakePick(rng, pool);
        out = String(fakeInt(rng, 0, 9)) + out.slice(1);
        out = out.slice(0, length - 1) + fakePick(rng, letters);
        return out;
    }

    function fakeSentence(rng) {
        var count = fakeInt(rng, 6, 10);
        var words = [];
        for (var index = 0; index < count; index++) words.push(fakePick(rng, FAKE_WORDS));
        var text = words.join(' ');
        return text.charAt(0).toUpperCase() + text.slice(1) + '.';
    }

    function fakeTitleWords(rng) {
        var count = fakeInt(rng, 2, 4);
        var words = [];
        for (var index = 0; index < count; index++) {
            var word = fakePick(rng, FAKE_WORDS);
            words.push(word.charAt(0).toUpperCase() + word.slice(1));
        }
        return words.join(' ');
    }

    function fakeRandomDateText(rng, nowMs, format) {
        if (format === 'time') {
            return pad2(fakeInt(rng, 0, 23)) + ':' + pad2(fakeInt(rng, 0, 59)) + ':' + pad2(fakeInt(rng, 0, 59));
        }
        var start = Date.UTC(2000, 0, 1);
        var ms = start + Math.floor(rng() * Math.max(1, nowMs - start));
        var date = new Date(ms);
        if (format === 'date-time') return date.toISOString();
        return fakeFormatDateUTC(date);
    }

    function fakeStringForHint(hint, ctx, siblings) {
        var rng = ctx.rng;
        var locale = ctx.locale;
        switch (hint) {
            case 'email': {
                var firstName = (siblings && siblings.firstName) || fakePick(rng, locale.firstNames);
                var lastName = (siblings && siblings.lastName) || fakePick(rng, locale.lastNames);
                var parts = fakeEmailParts(rng, firstName, lastName);
                return parts.local + '@' + parts.domain;
            }
            case 'firstName': return (siblings && siblings.firstName) || fakePick(rng, locale.firstNames);
            case 'lastName': return (siblings && siblings.lastName) || fakePick(rng, locale.lastNames);
            case 'fullName': {
                var fn = (siblings && siblings.firstName) || fakePick(rng, locale.firstNames);
                var ln = (siblings && siblings.lastName) || fakePick(rng, locale.lastNames);
                return fn + ' ' + ln;
            }
            case 'username': {
                var uf = (siblings && siblings.firstName) || fakePick(rng, locale.firstNames);
                var ul = (siblings && siblings.lastName) || fakePick(rng, locale.lastNames);
                return fakeUsername(rng, uf, ul);
            }
            case 'phone': return fakePhone(rng, ctx.localeKey);
            case 'dateOfBirth': return fakeDateOfBirth(rng, ctx.now);
            case 'password': return fakePasswordFromRng(rng, 14);
            case 'creditCard': {
                var card = generateTestCreditCard(rng, ctx.cardBrand, new Date(ctx.now).getUTCFullYear());
                return card.number;
            }
            case 'cvv': return fakeDigitString(rng, 3);
            case 'expiry': {
                var expiryCard = generateTestCreditCard(rng, ctx.cardBrand, new Date(ctx.now).getUTCFullYear());
                return expiryCard.expiry;
            }
            case 'streetAddress':
                return String(fakeInt(rng, 1, 9999)) + ' ' + fakePick(rng, locale.streetNames) + ' ' + fakePick(rng, locale.streetSuffixes);
            case 'city': return fakePick(rng, locale.cities).city;
            case 'state': return fakePick(rng, locale.cities).state;
            case 'postalCode': return fakePostalCode(rng, ctx.localeKey);
            case 'country': return locale.country;
            case 'company': return fakePick(rng, FAKE_COMPANY_PREFIXES) + ' ' + fakePick(rng, FAKE_COMPANY_SUFFIXES);
            case 'jobTitle': return fakePick(rng, FAKE_JOB_TITLES);
            case 'website': return 'https://www.' + fakePick(rng, FAKE_WORDS) + '.example';
            case 'uuid': return fakeUuidFromRng(rng);
            case 'sentence': return fakeSentence(rng);
            case 'title': return fakeTitleWords(rng);
            case 'status': return fakePick(rng, FAKE_STATUSES);
            case 'code': {
                var codeChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
                var code = '';
                for (var ci = 0; ci < 8; ci++) code += fakePick(rng, codeChars);
                return code;
            }
            default: return '';
        }
    }

    function fakeStringForFormat(format, ctx, siblings) {
        var rng = ctx.rng;
        switch (format) {
            case 'email': return fakeStringForHint('email', ctx, siblings);
            case 'date': return fakeRandomDateText(rng, ctx.now, 'date');
            case 'date-time': return fakeRandomDateText(rng, ctx.now, 'date-time');
            case 'time': return fakeRandomDateText(rng, ctx.now, 'time');
            case 'uuid': case 'guid': return fakeUuidFromRng(rng);
            case 'uri': case 'url': return 'https://www.' + fakePick(rng, FAKE_WORDS) + '.example/' + fakePick(rng, FAKE_WORDS);
            case 'hostname': return fakePick(rng, FAKE_WORDS) + '.example';
            case 'ipv4': return [fakeInt(rng, 0, 255), fakeInt(rng, 0, 255), fakeInt(rng, 0, 255), fakeInt(rng, 0, 255)].join('.');
            case 'ipv6': {
                var groups = [];
                for (var gi = 0; gi < 8; gi++) groups.push(Math.floor(rng() * 65536).toString(16));
                return groups.join(':');
            }
            case 'phone': return fakePhone(rng, ctx.localeKey);
            case 'credit-card': case 'creditcard': {
                var card = generateTestCreditCard(rng, ctx.cardBrand, new Date(ctx.now).getUTCFullYear());
                return card.number;
            }
            case 'password': return fakePasswordFromRng(rng, 14);
            case 'byte': case 'binary': {
                var alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
                var out = '';
                for (var bi = 0; bi < 16; bi++) out += fakePick(rng, alphabet);
                return out;
            }
            default: return null;
        }
    }

    function generateFakeString(schema, ctx, hint, siblings) {
        var rng = ctx.rng;
        if (typeof schema.pattern === 'string' && schema.pattern) {
            var regex = null;
            try { regex = new RegExp(schema.pattern); } catch (e) { regex = null; }
            if (regex) {
                for (var attempt = 0; attempt < 10; attempt++) {
                    try {
                        var candidate = fakeStringFromPattern(schema.pattern, rng);
                        if (regex.test(candidate)) return candidate;
                    } catch (e) { break; }
                }
            }
        }
        var text = null;
        if (typeof schema.format === 'string') text = fakeStringForFormat(schema.format, ctx, siblings);
        if (text === null && hint) {
            var hinted = fakeStringForHint(hint, ctx, siblings);
            if (hinted) text = hinted;
        }
        if (text === null) {
            var count = fakeInt(rng, 2, 3);
            var words = [];
            for (var wi = 0; wi < count; wi++) words.push(fakePick(rng, FAKE_WORDS));
            text = words.join(' ');
        }
        if (typeof schema.minLength === 'number') {
            while (text.length < schema.minLength) text += fakePick(rng, 'abcdefghijklmnopqrstuvwxyz');
        }
        if (typeof schema.maxLength === 'number' && text.length > schema.maxLength) {
            text = text.slice(0, Math.max(0, schema.maxLength));
        }
        return text;
    }

    function generateFakeNumber(schema, ctx, hint, isInteger) {
        var rng = ctx.rng;
        var min = typeof schema.minimum === 'number' ? schema.minimum : undefined;
        var max = typeof schema.maximum === 'number' ? schema.maximum : undefined;
        if (typeof schema.exclusiveMinimum === 'number') min = min === undefined ? schema.exclusiveMinimum : Math.max(min, schema.exclusiveMinimum);
        if (typeof schema.exclusiveMaximum === 'number') max = max === undefined ? schema.exclusiveMaximum : Math.min(max, schema.exclusiveMaximum);
        var minExclusive = schema.exclusiveMinimum === true;
        var maxExclusive = schema.exclusiveMaximum === true;
        var multiple = typeof schema.multipleOf === 'number' && schema.multipleOf > 0 ? schema.multipleOf : null;

        if (hint === 'id' && isInteger && !multiple) {
            var idMin = min === undefined ? 1 : Math.ceil(minExclusive ? min + 1 : min);
            var candidate = idMin + ctx.rowIndex;
            if (max !== undefined && candidate > max) {
                var range = Math.floor(max) - idMin + 1;
                candidate = range > 0 ? idMin + ((candidate - idMin) % range) : idMin;
            }
            return candidate;
        }

        var defMin = 0, defMax = 1000;
        if (hint === 'age') { defMin = 18; defMax = 80; }
        else if (hint === 'salary') { defMin = 10000; defMax = 250000; }
        else if (hint === 'money') { defMin = 1; defMax = isInteger ? 1000 : 999.99; }
        else if (hint === 'count') { defMin = 1; defMax = 100; }
        else if (hint === 'rating') { defMin = isInteger ? 1 : 0; defMax = 5; }
        else if (hint === 'year') { defMin = 1970; defMax = new Date(ctx.now).getUTCFullYear(); }
        if (min === undefined) min = defMin;
        if (max === undefined) max = defMax;
        var step = multiple || (isInteger ? 1 : 0.01);
        if (minExclusive) min += step;
        if (maxExclusive) max -= step;
        if (max < min) max = min;

        if (multiple) {
            var steps = Math.floor((max - min) / multiple + 1e-9);
            var value = min + fakeInt(rng, 0, Math.max(0, steps)) * multiple;
            value = Math.round(value * 1e10) / 1e10;
            return isInteger ? Math.round(value) : value;
        }
        if (isInteger) return fakeInt(rng, Math.ceil(min), Math.floor(max));
        var decimals = hint === 'rating' ? 1 : 2;
        var factor = Math.pow(10, decimals);
        return Math.round((min + rng() * (max - min)) * factor) / factor;
    }

    function mergeFakeSchemas(branches, ctx) {
        var merged = {};
        var properties = {};
        var required = [];
        branches.forEach(function (branch) {
            var resolved = branch;
            var guard = 0;
            while (resolved && typeof resolved === 'object' && typeof resolved.$ref === 'string' && guard < 10) {
                resolved = resolveFakeRef(ctx.root, resolved.$ref);
                guard += 1;
            }
            if (!fakeIsPlainObject(resolved)) return;
            Object.keys(resolved).forEach(function (key) {
                if (key === 'properties' || key === 'required' || key === 'allOf') return;
                if (merged[key] === undefined) merged[key] = resolved[key];
            });
            if (resolved.properties) {
                Object.keys(resolved.properties).forEach(function (prop) {
                    if (!properties[prop]) properties[prop] = resolved.properties[prop];
                });
            }
            if (Array.isArray(resolved.required)) {
                resolved.required.forEach(function (req) { if (required.indexOf(req) === -1) required.push(req); });
            }
        });
        if (Object.keys(properties).length) { merged.properties = properties; if (merged.type === undefined) merged.type = 'object'; }
        if (required.length) merged.required = required;
        return merged;
    }

    function generateFromSchema(schema, ctx, hint, siblings, depth) {
        if (depth > 20) return null;
        if (schema === true) return fakePick(ctx.rng, FAKE_WORDS);
        if (schema === false || schema === null || typeof schema !== 'object') return null;
        if (typeof schema.$ref === 'string') {
            var target = resolveFakeRef(ctx.root, schema.$ref);
            if (!target) throw new Error('Unresolved $ref "' + schema.$ref + '".');
            return generateFromSchema(target, ctx, hint, siblings, depth + 1);
        }
        if (Array.isArray(schema.enum) && schema.enum.length) return fakeClone(fakePick(ctx.rng, schema.enum));
        if ('const' in schema) return fakeClone(schema.const);
        if (Array.isArray(schema.oneOf) && schema.oneOf.length) return generateFromSchema(fakePick(ctx.rng, schema.oneOf), ctx, hint, siblings, depth + 1);
        if (Array.isArray(schema.anyOf) && schema.anyOf.length) return generateFromSchema(fakePick(ctx.rng, schema.anyOf), ctx, hint, siblings, depth + 1);
        if (Array.isArray(schema.allOf) && schema.allOf.length) {
            return generateFromSchema(mergeFakeSchemas(schema.allOf, ctx), ctx, hint, siblings, depth + 1);
        }

        /* `hint` arrives as the raw property name; normalise it to a hint category here. */
        var hintCategory = fakeHintForName(hint);
        var type = null;
        if (Array.isArray(schema.type)) {
            var validTypes = schema.type.filter(function (entry) { return FAKE_SCHEMA_TYPES.indexOf(entry) !== -1; });
            type = validTypes.length ? fakePick(ctx.rng, validTypes) : null;
        } else if (typeof schema.type === 'string' && FAKE_SCHEMA_TYPES.indexOf(schema.type) !== -1) {
            type = schema.type;
        }
        if (!type) {
            if (schema.properties || schema.additionalProperties) type = 'object';
            else if (schema.items || schema.prefixItems) type = 'array';
            else if (schema.format || schema.pattern || typeof schema.minLength === 'number') type = 'string';
            else if (typeof schema.minimum === 'number' || typeof schema.maximum === 'number') type = (hintCategory === 'age' || hintCategory === 'count' || hintCategory === 'year' || hintCategory === 'id') ? 'integer' : 'number';
            else if ('default' in schema) return fakeClone(schema.default);
            else if (hintCategory === 'boolean') type = 'boolean';
            else if (hintCategory === 'age' || hintCategory === 'count' || hintCategory === 'year' || hintCategory === 'id') type = 'integer';
            else if (hintCategory === 'money' || hintCategory === 'salary' || hintCategory === 'rating') type = 'number';
            else type = 'string';
        }

        if (type === 'null') return null;
        if (type === 'boolean') return ctx.rng() < 0.5;
        if (type === 'integer') return generateFakeNumber(schema, ctx, hintCategory, true);
        if (type === 'number') return generateFakeNumber(schema, ctx, hintCategory, false);
        if (type === 'string') return generateFakeString(schema, ctx, hintCategory, siblings);

        if (type === 'array') {
            var tuple = Array.isArray(schema.items) ? schema.items : (Array.isArray(schema.prefixItems) ? schema.prefixItems : null);
            var itemSchema = schema.items && !Array.isArray(schema.items) ? schema.items : null;
            var minItems = typeof schema.minItems === 'number' ? schema.minItems : (tuple ? tuple.length : 1);
            var maxItems = typeof schema.maxItems === 'number' ? schema.maxItems : (tuple ? tuple.length : minItems + 2);
            if (maxItems < minItems) maxItems = minItems;
            var count = fakeInt(ctx.rng, minItems, maxItems);
            var result = [];
            var seenValues = Object.create(null);
            var guardCount = 0;
            while (result.length < count && guardCount < count * 20 + 20) {
                guardCount += 1;
                var itemHint = hint;
                var eachSchema = itemSchema;
                if (tuple) {
                    var tupleIndex = result.length < tuple.length ? result.length : tuple.length - 1;
                    eachSchema = tuple[tupleIndex] || itemSchema || { type: 'string' };
                }
                if (!eachSchema) eachSchema = { type: 'string' };
                var item = generateFromSchema(eachSchema, ctx, itemHint, null, depth + 1);
                if (schema.uniqueItems) {
                    var key = JSON.stringify(item);
                    if (seenValues[key]) continue;
                    seenValues[key] = true;
                }
                result.push(item);
            }
            return result;
        }

        /* object */
        var properties = fakeIsPlainObject(schema.properties) ? schema.properties : {};
        var objectSiblings = {};
        var firstKey = null, lastKey = null;
        Object.keys(properties).forEach(function (key) {
            var propertyHint = fakeHintForName(key);
            if (propertyHint === 'firstName' && !firstKey) firstKey = key;
            if (propertyHint === 'lastName' && !lastKey) lastKey = key;
        });
        /* Generate sibling names once so email/username/full-name match this row's person. */
        var generatedFirst = null, generatedLast = null;
        if (firstKey) {
            var firstGenerated = generateFromSchema(properties[firstKey], ctx, firstKey, objectSiblings, depth + 1);
            if (typeof firstGenerated === 'string') { generatedFirst = firstGenerated; objectSiblings.firstName = firstGenerated; }
        }
        if (lastKey) {
            var lastGenerated = generateFromSchema(properties[lastKey], ctx, lastKey, objectSiblings, depth + 1);
            if (typeof lastGenerated === 'string') { generatedLast = lastGenerated; objectSiblings.lastName = lastGenerated; }
        }
        var objectResult = {};
        Object.keys(properties).forEach(function (key) {
            if (key === firstKey && generatedFirst !== null) { objectResult[key] = generatedFirst; return; }
            if (key === lastKey && generatedLast !== null) { objectResult[key] = generatedLast; return; }
            objectResult[key] = generateFromSchema(properties[key], ctx, key, objectSiblings, depth + 1);
        });
        if (!Object.keys(properties).length && fakeIsPlainObject(schema.additionalProperties)) {
            objectResult.key1 = generateFromSchema(schema.additionalProperties, ctx, '', objectSiblings, depth + 1);
            objectResult.key2 = generateFromSchema(schema.additionalProperties, ctx, '', objectSiblings, depth + 1);
        }
        if (typeof schema.minProperties === 'number') {
            var extraIndex = 1;
            while (Object.keys(objectResult).length < schema.minProperties) {
                var extraKey = 'additional' + extraIndex;
                extraIndex += 1;
                if (objectResult[extraKey] !== undefined) continue;
                objectResult[extraKey] = fakeIsPlainObject(schema.additionalProperties)
                    ? generateFromSchema(schema.additionalProperties, ctx, extraKey, objectSiblings, depth + 1)
                    : fakePick(ctx.rng, FAKE_WORDS);
            }
        }
        if (typeof schema.maxProperties === 'number' && Object.keys(objectResult).length > schema.maxProperties) {
            var kept = {};
            Object.keys(objectResult).slice(0, Math.max(0, schema.maxProperties)).forEach(function (key) { kept[key] = objectResult[key]; });
            objectResult = kept;
        }
        return objectResult;
    }

    function generateFakeDataFromSchema(schema, options) {
        var settings = normalizeFakeOptions(options || {});
        var root = (options && options.root) || schema;
        var rows = [];
        var seenEmails = Object.create(null);
        var seenUsernames = Object.create(null);
        var seenIds = Object.create(null);
        for (var index = 0; index < settings.rowCount; index++) {
            var ctx = {
                rng: settings.rng,
                localeKey: settings.locale,
                locale: FAKE_LOCALES[settings.locale],
                now: settings.now,
                root: root,
                cardBrand: settings.cardBrand,
                rowIndex: index
            };
            var row = generateFromSchema(schema, ctx, '', null, 0);
            if (settings.unique && fakeIsPlainObject(row)) {
                ['email', 'username', 'id'].forEach(function (key) {
                    var value = row[key];
                    if (typeof value !== 'string') return;
                    var seen = key === 'email' ? seenEmails : (key === 'username' ? seenUsernames : seenIds);
                    var counter = 2;
                    var candidate = value;
                    while (seen[candidate]) {
                        if (key === 'email' && candidate.indexOf('@') !== -1) {
                            var at = value.indexOf('@');
                            candidate = value.slice(0, at) + counter + value.slice(at);
                        } else {
                            candidate = value + counter;
                        }
                        counter += 1;
                    }
                    seen[candidate] = true;
                    row[key] = candidate;
                });
            }
            rows.push(row);
        }
        return rows;
    }

    function detectFakeStringFormat(value) {
        var text = String(value);
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return 'email';
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)) return 'uuid';
        var digitsOnly = text.replace(/[\s-]/g, '');
        if (/^\d{13,19}$/.test(digitsOnly) && isLuhnValid(digitsOnly)) return 'credit-card';
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return 'date-time';
        if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'date';
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(text)) return 'time';
        if (/^https?:\/\/\S+$/.test(text)) return 'uri';
        if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return 'ipv4';
        if (/^\+?[\d\s()-]{7,}$/.test(text) && text.replace(/\D/g, '').length >= 7) return 'phone';
        return '';
    }

    function inferFakeSchema(value, depth) {
        if (depth > 20) return { type: 'string' };
        if (value === null) return { type: 'null' };
        if (Array.isArray(value)) {
            if (!value.length) return { type: 'array', items: { type: 'string' }, minItems: 0, maxItems: 0 };
            return { type: 'array', items: inferFakeSchema(value[0], depth + 1), minItems: 1, maxItems: 5 };
        }
        if (typeof value === 'object') {
            var properties = {};
            Object.keys(value).forEach(function (key) { properties[key] = inferFakeSchema(value[key], depth + 1); });
            return { type: 'object', properties: properties, required: Object.keys(value) };
        }
        if (typeof value === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
        if (typeof value === 'boolean') return { type: 'boolean' };
        var format = detectFakeStringFormat(value);
        var schema = { type: 'string' };
        if (format) schema.format = format;
        return schema;
    }

    function looksLikeJsonSchema(value) {
        if (!fakeIsPlainObject(value)) return false;
        if (value.$schema || value.$ref || value.properties || value.items || value.enum || ('const' in value) || value.anyOf || value.oneOf || value.allOf || value.$defs || value.definitions) return true;
        if (!('type' in value)) return false;
        return Object.keys(value).every(function (key) { return FAKE_SCHEMA_KEYS.indexOf(key) !== -1; });
    }

    function validateFakeSchemaNode(node, root, path, errors, warnings, depth) {
        function warn(message) { if (warnings.indexOf(message) === -1) warnings.push(message); }
        if (depth > 40) { errors.push('Schema is nested too deeply at "' + path + '".'); return; }
        if (typeof node === 'boolean') return;
        if (!fakeIsPlainObject(node)) { errors.push('Schema at "' + path + '" must be an object.'); return; }
        if (typeof node.$ref === 'string') {
            if (!resolveFakeRef(root, node.$ref)) errors.push('Unresolved $ref "' + node.$ref + '" at "' + path + '".');
            return;
        }
        if (node.type !== undefined) {
            var types = Array.isArray(node.type) ? node.type : [node.type];
            types.forEach(function (entry) {
                if (FAKE_SCHEMA_TYPES.indexOf(entry) === -1) errors.push('Unknown type "' + entry + '" at "' + path + '".');
            });
        }
        if (Array.isArray(node.enum) && !node.enum.length) errors.push('Empty enum at "' + path + '".');
        if (typeof node.minimum === 'number' && typeof node.maximum === 'number' && node.minimum > node.maximum) errors.push('minimum is greater than maximum at "' + path + '".');
        if (typeof node.minLength === 'number' && typeof node.maxLength === 'number' && node.minLength > node.maxLength) errors.push('minLength is greater than maxLength at "' + path + '".');
        if (typeof node.minItems === 'number' && typeof node.maxItems === 'number' && node.minItems > node.maxItems) errors.push('minItems is greater than maxItems at "' + path + '".');
        if (typeof node.format === 'string' && FAKE_KNOWN_FORMATS.indexOf(node.format) === -1) warn('Unknown format "' + node.format + '" at "' + path + '" will be treated as a plain string.');
        if (typeof node.pattern === 'string') {
            var regex = null;
            try { regex = new RegExp(node.pattern); } catch (e) { errors.push('Invalid pattern at "' + path + '": ' + errorMessage(e)); }
            if (regex) {
                var rng = createSeededRandom('fake-pattern-check');
                var matched = false;
                for (var attempt = 0; attempt < 20 && !matched; attempt++) {
                    try {
                        if (regex.test(fakeStringFromPattern(node.pattern, rng))) matched = true;
                    } catch (e) { break; }
                }
                if (!matched) warn('Pattern at "' + path + '" could not be generated reliably; values may not match it.');
            }
        }
        function recurse(child, childPath) { validateFakeSchemaNode(child, root, childPath, errors, warnings, depth + 1); }
        if (fakeIsPlainObject(node.properties)) Object.keys(node.properties).forEach(function (key) { recurse(node.properties[key], path + '.' + key); });
        if (node.items && typeof node.items === 'object') {
            if (Array.isArray(node.items)) node.items.forEach(function (entry, idx) { recurse(entry, path + '.items[' + idx + ']'); });
            else recurse(node.items, path + '.items');
        }
        if (Array.isArray(node.prefixItems)) node.prefixItems.forEach(function (entry, idx) { recurse(entry, path + '.prefixItems[' + idx + ']'); });
        ['anyOf', 'oneOf', 'allOf'].forEach(function (key) {
            if (Array.isArray(node[key])) node[key].forEach(function (entry, idx) { recurse(entry, path + '.' + key + '[' + idx + ']'); });
        });
        if (fakeIsPlainObject(node.$defs)) Object.keys(node.$defs).forEach(function (key) { recurse(node.$defs[key], path + '.$defs.' + key); });
        if (fakeIsPlainObject(node.definitions)) Object.keys(node.definitions).forEach(function (key) { recurse(node.definitions[key], path + '.definitions.' + key); });
        if (node.additionalProperties && typeof node.additionalProperties === 'object') recurse(node.additionalProperties, path + '.additionalProperties');
        if (node.not && typeof node.not === 'object') recurse(node.not, path + '.not');
    }

    function prepareFakeSchema(text) {
        var raw = String(text || '').trim();
        if (!raw) return { ok: false, error: 'Paste a JSON Schema or sample JSON to generate matching rows.', warnings: [], schema: null, source: 'schema' };
        var parsed;
        try { parsed = JSON.parse(raw); } catch (e) { return { ok: false, error: 'Invalid JSON: ' + errorMessage(e), warnings: [], schema: null, source: 'schema' }; }
        var schema, source;
        if (Array.isArray(parsed)) {
            source = 'sample';
            schema = parsed.length ? inferFakeSchema(parsed[0], 0) : { type: 'array', items: { type: 'string' }, minItems: 0, maxItems: 0 };
        } else if (looksLikeJsonSchema(parsed)) {
            source = 'schema';
            schema = parsed;
        } else {
            source = 'sample';
            schema = inferFakeSchema(parsed, 0);
        }
        var errors = [], warnings = [];
        validateFakeSchemaNode(schema, schema, '$', errors, warnings, 0);
        if (errors.length) return { ok: false, error: errors.join('\n'), warnings: warnings, schema: schema, source: source };
        return { ok: true, error: '', warnings: warnings, schema: schema, source: source };
    }

    function schemaLeafPaths(schema, root) {
        var paths = [];
        var seen = Object.create(null);
        function add(path) {
            var key = path || 'value';
            if (!seen[key]) { seen[key] = true; paths.push(key); }
        }
        function walk(node, path, depth) {
            if (depth > 20 || node === null || typeof node !== 'object') { add(path); return; }
            if (typeof node.$ref === 'string') {
                var target = resolveFakeRef(root || schema, node.$ref);
                if (target) walk(target, path, depth + 1);
                else add(path);
                return;
            }
            if (Array.isArray(node.oneOf) && node.oneOf.length) { walk(node.oneOf[0], path, depth + 1); return; }
            if (Array.isArray(node.anyOf) && node.anyOf.length) { walk(node.anyOf[0], path, depth + 1); return; }
            if (Array.isArray(node.allOf) && node.allOf.length) {
                var merged = mergeFakeSchemas(node.allOf, { root: root || schema });
                walk(merged, path, depth + 1);
                return;
            }
            if (fakeIsPlainObject(node.properties) && Object.keys(node.properties).length) {
                Object.keys(node.properties).forEach(function (key) {
                    walk(node.properties[key], path ? path + '.' + key : key, depth + 1);
                });
                return;
            }
            if (node.items && !Array.isArray(node.items)) { walk(node.items, path + '[]', depth + 1); return; }
            add(path);
        }
        walk(schema, '', 0);
        return paths;
    }

    function flattenFakeRows(rows) {
        var fields = [];
        var seen = Object.create(null);
        var out = [];
        function add(flat, path, value) {
            if (!seen[path]) { seen[path] = true; fields.push(path); }
            flat[path] = value;
        }
        function walk(flat, value, path) {
            if (Array.isArray(value)) {
                if (!value.length) { add(flat, path || 'value', ''); return; }
                var hasObject = value.some(function (entry) { return entry !== null && typeof entry === 'object'; });
                if (!hasObject) { add(flat, path || 'value', JSON.stringify(value)); return; }
                value.forEach(function (entry, index) { walk(flat, entry, path ? path + '.' + index : String(index)); });
                return;
            }
            if (fakeIsPlainObject(value)) {
                var keys = Object.keys(value);
                if (!keys.length) { add(flat, path || 'value', ''); return; }
                keys.forEach(function (key) { walk(flat, value[key], path ? path + '.' + key : key); });
                return;
            }
            add(flat, path || 'value', value);
        }
        (Array.isArray(rows) ? rows : []).forEach(function (row) {
            var flat = {};
            walk(flat, row, '');
            out.push(flat);
        });
        return { rows: out, fields: fields };
    }

    /* ══════════════════════════════════════════════════════════
       FAKE TEST DATA GENERATOR — UI
       ══════════════════════════════════════════════════════════ */

    var FAKE_TABLE = {
        borderCollapse: 'collapse', minWidth: '100%', fontSize: 11.5,
        fontFamily: MONO, color: 'var(--text)'
    };
    var FAKE_TH = {
        position: 'sticky', top: 0, zIndex: 1, background: 'var(--bg4)', color: 'var(--text2)',
        textAlign: 'left', padding: '6px 10px', borderBottom: '1px solid var(--border)',
        whiteSpace: 'nowrap', fontFamily: 'inherit', fontSize: 10.5,
        letterSpacing: '.04em', textTransform: 'uppercase'
    };
    var FAKE_TD = { padding: '5px 10px', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', verticalAlign: 'top' };
    var FAKE_ROW_PRESETS = ['10', '25', '50', '100', '500', '1000'];
    var FAKE_PREVIEW_ROWS = 25;

    var FAKE_LOCALE_OPTIONS = [
        { value: 'en-US', label: 'English (US)' },
        { value: 'en-GB', label: 'English (UK)' },
        { value: 'en-IN', label: 'English (IN)' }
    ];
    var FAKE_CARD_OPTIONS = [
        { value: 'any', label: 'Any card' },
        { value: 'visa', label: 'Visa' },
        { value: 'mastercard', label: 'Mastercard' },
        { value: 'amex', label: 'American Express' },
        { value: 'discover', label: 'Discover' }
    ];
    var FAKE_ID_OPTIONS = [
        { value: 'uuid', label: 'UUID' },
        { value: 'sequential', label: '1, 2, 3…' }
    ];

    function defaultFakeFields() {
        var fields = {};
        FAKE_FIELD_DEFS.forEach(function (def) { fields[def.key] = FAKE_DEFAULT_FIELDS.indexOf(def.key) !== -1; });
        return fields;
    }

    function FakeTestDataGenerator(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var useMemo = window.React.useMemo;

        var countPair = useDraft('daily_fake_count', '25');
        var count = countPair[0], setCount = countPair[1];
        var localePair = useDraft('daily_fake_locale', 'en-US');
        var locale = localePair[0], setLocale = localePair[1];
        var brandPair = useDraft('daily_fake_brand', 'any');
        var brand = brandPair[0], setBrand = brandPair[1];
        var seedPair = useDraft('daily_fake_seed', 'daily-demo');
        var seed = seedPair[0], setSeed = seedPair[1];
        var idTypePair = useDraft('daily_fake_idtype', 'uuid');
        var idType = idTypePair[0], setIdType = idTypePair[1];
        var modePair = useDraft('daily_fake_mode', 'fields');
        var mode = modePair[0], setMode = modePair[1];
        window.React.useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'fakedata') return;
                if (detail.tab === 'fields' || detail.tab === 'schema') setMode(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);
        var schemaPair = useDraft('daily_fake_schema', '');
        var schemaText = schemaPair[0], setSchemaText = schemaPair[1];

        var fieldsPair = useState(defaultFakeFields);
        var fields = fieldsPair[0], setFields = fieldsPair[1];
        var uniquePair = useState(true);
        var uniqueValues = uniquePair[0], setUniqueValues = uniquePair[1];
        var prettyPair = useState(true);
        var prettyJson = prettyPair[0], setPrettyJson = prettyPair[1];
        var viewPair = useState('table');
        var view = viewPair[0], setView = viewPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var prepared = useMemo(function () {
            return mode === 'schema'
                ? prepareFakeSchema(schemaText)
                : { ok: true, error: '', warnings: [], schema: null, source: 'schema' };
        }, [mode, schemaText]);
        var schemaFieldCount = useMemo(function () {
            return prepared.ok && prepared.schema ? schemaLeafPaths(prepared.schema, prepared.schema).length : 0;
        }, [prepared]);

        function selectedKeys() {
            var keys = [];
            FAKE_FIELD_DEFS.forEach(function (def) { if (fields[def.key]) keys.push(def.key); });
            return keys;
        }

        function buildOptions() {
            return {
                rowCount: parseInt(count, 10) || 25,
                locale: locale,
                cardBrand: brand,
                fields: selectedKeys(),
                seed: seed,
                unique: uniqueValues,
                idType: idType,
                pretty: prettyJson,
                mode: mode === 'schema' ? 'schema' : 'fields',
                schema: mode === 'schema' ? schemaText : ''
            };
        }

        var datasetPair = useState(function () {
            var options = buildOptions();
            if (!FAKE_LOCALES[options.locale]) options.locale = 'en-US';
            var rows = null;
            var datasetMode = 'fields';
            var initialSchemaFields = 0;
            if (options.mode === 'schema') {
                var prep = prepareFakeSchema(options.schema);
                if (prep.ok) {
                    rows = generateFakeDataFromSchema(prep.schema, Object.assign({}, options, { root: prep.schema }));
                    datasetMode = 'schema';
                    initialSchemaFields = schemaLeafPaths(prep.schema, prep.schema).length;
                }
            }
            if (!rows) {
                if (!options.fields.length) options.fields = FAKE_DEFAULT_FIELDS.slice();
                rows = generateFakeData(options);
                datasetMode = 'fields';
            }
            return {
                rows: rows,
                fields: options.fields.slice(),
                locale: options.locale,
                seed: options.seed,
                mode: datasetMode,
                schemaFields: initialSchemaFields,
                fingerprint: JSON.stringify(options)
            };
        });
        var dataset = datasetPair[0], setDataset = datasetPair[1];

        var currentOptions = buildOptions();
        var stale = dataset.fingerprint !== JSON.stringify(currentOptions);
        var isSchemaDataset = dataset.mode === 'schema';
        var hasCardField = currentOptions.fields.some(function (key) { return key.indexOf('creditCard') === 0; })
            || (mode === 'schema' && /credit-?card/i.test(schemaText));
        var canGenerate = mode === 'schema' ? prepared.ok : currentOptions.fields.length > 0;
        var errorText = mode === 'schema'
            ? prepared.error
            : (currentOptions.fields.length ? '' : 'Select at least one field to generate data.');
        var warnParts = [];
        if (hasCardField) warnParts.push('Credit card numbers are Luhn-valid test numbers generated locally for payment-form testing. They are not real cards — never use them for payments.');
        if (mode === 'schema' && prepared.ok && prepared.warnings.length) warnParts.push(prepared.warnings.slice(0, 3).join(' '));
        var warnText = warnParts.join(' ');
        var previewRows = dataset.rows.slice(0, FAKE_PREVIEW_ROWS);
        var previewFlat = flattenFakeRows(previewRows);
        var displayFields = isSchemaDataset ? previewFlat.fields : dataset.fields;
        var displayRows = isSchemaDataset ? previewFlat.rows : previewRows;
        var rawPreview = view === 'csv'
            ? (isSchemaDataset ? rowsToCsv(previewFlat.rows, previewFlat.fields) : rowsToCsv(previewRows, dataset.fields))
            : rowsToJson(previewRows, prettyJson);

        function generate() {
            var options = buildOptions();
            if (options.mode === 'schema') {
                if (!prepared.ok) return;
                setDataset({
                    rows: generateFakeDataFromSchema(prepared.schema, Object.assign({}, options, { root: prepared.schema })),
                    fields: options.fields.slice(),
                    locale: options.locale,
                    seed: options.seed,
                    mode: 'schema',
                    schemaFields: schemaFieldCount,
                    fingerprint: JSON.stringify(options)
                });
                return;
            }
            if (!options.fields.length) return;
            setDataset({
                rows: generateFakeData(options),
                fields: options.fields.slice(),
                locale: options.locale,
                seed: options.seed,
                mode: 'fields',
                schemaFields: 0,
                fingerprint: JSON.stringify(options)
            });
        }

        function toggleField(key, value) {
            setFields(function (previous) {
                var next = Object.assign({}, previous);
                next[key] = value;
                return next;
            });
        }

        function setAllFields(value) {
            var next = {};
            FAKE_FIELD_DEFS.forEach(function (def) { next[def.key] = value; });
            setFields(next);
        }

        function exportText(format) {
            if (!dataset.rows.length) return '';
            if (format === 'csv') {
                if (isSchemaDataset) {
                    var flat = flattenFakeRows(dataset.rows);
                    return rowsToCsv(flat.rows, flat.fields);
                }
                return rowsToCsv(dataset.rows, dataset.fields);
            }
            return rowsToJson(dataset.rows, prettyJson);
        }

        function copyExport() {
            copyText(exportText(view === 'csv' ? 'csv' : 'json')).then(function (ok) { if (ok) markCopied('Copied'); });
        }

        var localeLabel = (FAKE_LOCALES[dataset.locale] || {}).label || dataset.locale;

        return h(Panel, {
            title: 'Fake Test Data Generator', icon: 'Dices', onClose: onClose,
            initW: 1080, initH: 680, storageKey: 'fakedata'
        },
            h('div', { style: TOOLBAR },
                h('label', { style: LABEL }, 'Mode',
                    h(Select, {
                        value: mode === 'schema' ? 'schema' : 'fields', onChange: setMode,
                        title: 'Field picker, or generate rows matching your own JSON Schema / sample structure',
                        options: [{ value: 'fields', label: 'Field picker' }, { value: 'schema', label: 'Custom schema' }],
                        style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'Rows',
                    h('input', {
                        type: 'number', min: 1, max: 10000, value: count,
                        onChange: function (event) { setCount(event.target.value); },
                        title: 'Number of rows to generate (1–10000)',
                        'aria-label': 'Number of rows',
                        style: Object.assign({}, INPUT, { width: 72, padding: '4px 6px', fontFamily: MONO })
                    })
                ),
                FAKE_ROW_PRESETS.map(function (preset) {
                    return h(Btn, {
                        key: preset, Icon: Icon, icon: 'List',
                        primary: String(count) === preset,
                        onClick: function () { setCount(preset); },
                        title: 'Generate ' + preset + ' rows',
                        style: { padding: '4px 8px' }
                    }, preset);
                }),
                h('label', { style: LABEL }, 'Locale',
                    h(Select, {
                        value: locale, onChange: setLocale, title: 'Name, address and phone locale',
                        options: FAKE_LOCALE_OPTIONS, style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'Card',
                    h(Select, {
                        value: brand, onChange: setBrand, title: 'Credit card brand',
                        options: FAKE_CARD_OPTIONS, style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'ID',
                    h(Select, {
                        value: idType, onChange: setIdType, title: 'ID style',
                        options: FAKE_ID_OPTIONS, style: { width: 'auto', padding: '4px 8px' }
                    })
                ),
                h('label', { style: LABEL }, 'Seed',
                    h('input', {
                        type: 'text', value: seed,
                        onChange: function (event) { setSeed(event.target.value); },
                        placeholder: 'blank = random',
                        spellCheck: false,
                        title: 'Same seed + settings = same rows. Leave blank for random data.',
                        'aria-label': 'Random seed',
                        style: Object.assign({}, INPUT, { width: 124, padding: '4px 8px', fontFamily: MONO })
                    })
                ),
                h(Btn, {
                    Icon: Icon, icon: 'RefreshCw', primary: true, onClick: generate,
                    disabled: !canGenerate, title: 'Generate data with the current settings'
                }, 'Generate'),
                h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap' } },
                    h(Btn, { Icon: Icon, icon: 'Copy', onClick: copyExport, disabled: !dataset.rows.length, title: 'Copy ' + (view === 'csv' ? 'CSV' : 'JSON') }, copied || 'Copy'),
                    h(Btn, {
                        Icon: Icon, icon: 'Download', disabled: !dataset.rows.length,
                        onClick: function () { downloadText(exportText('csv'), 'fake-test-data.csv', 'text/csv'); },
                        title: 'Download all rows as CSV'
                    }, 'CSV'),
                    h(Btn, {
                        Icon: Icon, icon: 'Download', disabled: !dataset.rows.length,
                        onClick: function () { downloadText(exportText('json'), 'fake-test-data.json', 'application/json'); },
                        title: 'Download all rows as JSON'
                    }, 'JSON')
                )
            ),
            h(ErrorNote, null, errorText),
            h(WarnNote, null, warnText),
            h('div', {
                style: {
                    padding: '8px 10px', borderBottom: '1px solid var(--border)', background: 'var(--bg2)',
                    display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0
                }
            },
                mode === 'schema'
                    ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                            h('span', { style: EC_TITLE }, 'Schema'),
                            h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setSchemaText(FAKE_SCHEMA_EXAMPLE); }, title: 'Load a sample JSON Schema', style: { padding: '3px 8px' } }, 'Sample schema'),
                            h(Btn, { Icon: Icon, icon: 'Braces', onClick: function () { setSchemaText(FAKE_SAMPLE_EXAMPLE); }, title: 'Load sample JSON — the schema is inferred from its structure', style: { padding: '3px 8px' } }, 'Sample data'),
                            h(Btn, { Icon: Icon, icon: 'Trash2', onClick: function () { setSchemaText(''); }, title: 'Clear schema', style: { padding: '3px 8px' } }, 'Clear'),
                            h('span', { style: { marginLeft: 'auto', fontSize: 11, color: prepared.ok ? 'var(--text3)' : 'var(--red)' } },
                                prepared.ok
                                    ? schemaFieldCount + ' fields · ' + (prepared.source === 'schema' ? 'JSON Schema' : 'inferred from sample')
                                    : 'Invalid schema')
                        ),
                        h('textarea', {
                            value: schemaText,
                            onChange: function (event) { setSchemaText(event.target.value); },
                            placeholder: 'Paste a JSON Schema…\n\n{ "type": "object", "properties": { "email": { "type": "string", "format": "email" } } }\n\n…or paste sample JSON (e.g. one record) and Daily infers the same structure.',
                            spellCheck: false,
                            'aria-label': 'JSON Schema or sample JSON',
                            style: {
                                width: '100%', height: 132, boxSizing: 'border-box', background: 'var(--bg3)',
                                border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px',
                                fontSize: 11.5, fontFamily: MONO, color: 'var(--text)', resize: 'vertical', outline: 'none'
                            }
                        }),
                        h('span', { style: EC_MUTED },
                            'Supports nested objects and arrays, enums, formats (email, uuid, date-time, phone…), numeric bounds, string lengths, patterns and internal $refs. JSON export keeps the exact structure; CSV flattens it with dot paths.')
                    )
                    : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                            h('span', { style: EC_TITLE }, 'Fields'),
                            h(Btn, { Icon: Icon, icon: 'Check', onClick: function () { setAllFields(true); }, title: 'Select every field', style: { padding: '3px 8px' } }, 'All'),
                            h(Btn, { Icon: Icon, icon: 'RotateCcw', onClick: function () { setFields(defaultFakeFields()); }, title: 'Restore the default fields', style: { padding: '3px 8px' } }, 'Default'),
                            h(Btn, { Icon: Icon, icon: 'X', onClick: function () { setAllFields(false); }, title: 'Select no fields', style: { padding: '3px 8px' } }, 'None'),
                            h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } },
                                currentOptions.fields.length + ' of ' + FAKE_FIELD_DEFS.length + ' fields')
                        ),
                        FAKE_FIELD_GROUPS.map(function (group) {
                            return h('div', {
                                key: group,
                                style: { display: 'flex', alignItems: 'center', gap: '4px 12px', flexWrap: 'wrap' }
                            },
                                h('span', {
                                    style: {
                                        fontSize: 10, color: 'var(--text3)', minWidth: 132,
                                        textTransform: 'uppercase', letterSpacing: '.05em'
                                    }
                                }, group),
                                FAKE_FIELD_DEFS.filter(function (def) { return def.group === group; }).map(function (def) {
                                    return h(Check, {
                                        key: def.key, checked: !!fields[def.key],
                                        onChange: function (value) { toggleField(def.key, value); }
                                    }, def.label);
                                })
                            );
                        })
                    ),
                h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' } },
                    h(Check, { checked: uniqueValues, onChange: setUniqueValues }, 'Unique emails & usernames'),
                    h(Check, { checked: prettyJson, onChange: setPrettyJson }, 'Pretty-print JSON'),
                    stale
                        ? h('span', { style: { color: 'var(--amber)', fontSize: 11 } }, 'Settings changed — press Generate to refresh.')
                        : h('span', { style: EC_MUTED }, 'Same seed + settings = same rows. Clear the seed for random data.')
                )
            ),
            h(Pane, {
                title: 'Preview',
                meta: 'Showing ' + previewRows.length + ' of ' + dataset.rows.length + ' rows · export includes all',
                border: false
            },
                h('div', { style: Object.assign({}, PANE_HDR, { minHeight: 32 }) },
                    h('span', { style: { color: 'var(--text3)' } }, 'Format'),
                    h(Btn, { Icon: Icon, icon: 'Table', primary: view === 'table', onClick: function () { setView('table'); }, title: 'Table preview', style: { padding: '3px 8px' } }, 'Table'),
                    h(Btn, { Icon: Icon, icon: 'Braces', primary: view === 'json', onClick: function () { setView('json'); }, title: 'JSON preview', style: { padding: '3px 8px' } }, 'JSON'),
                    h(Btn, { Icon: Icon, icon: 'FileText', primary: view === 'csv', onClick: function () { setView('csv'); }, title: 'CSV preview', style: { padding: '3px 8px' } }, 'CSV')
                ),
                view === 'table'
                    ? h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto' }, tabIndex: 0, 'aria-label': 'Generated data preview table' },
                        h('table', { style: FAKE_TABLE },
                            h('thead', null,
                                h('tr', null, displayFields.map(function (key) {
                                    return h('th', { key: key, style: FAKE_TH }, isSchemaDataset ? key : fakeFieldLabel(key));
                                }))
                            ),
                            h('tbody', null, displayRows.map(function (row, rowIndex) {
                                return h('tr', { key: rowIndex },
                                    displayFields.map(function (key) {
                                        return h('td', { key: key, style: FAKE_TD }, String(row[key] === null || row[key] === undefined ? '' : row[key]));
                                    }));
                            }))
                        )
                    )
                    : h('pre', { style: PRE, tabIndex: 0 }, rawPreview)
            ),
            h(Stats, null,
                h('span', null, 'Rows: ', h('b', { style: { color: 'var(--text2)' } }, dataset.rows.length)),
                isSchemaDataset
                    ? h('span', null, 'Schema fields: ', h('b', { style: { color: 'var(--text2)' } }, dataset.schemaFields || schemaFieldCount))
                    : h('span', null, 'Columns: ', h('b', { style: { color: 'var(--text2)' } }, dataset.fields.length)),
                h('span', null, 'Locale: ', h('b', { style: { color: 'var(--text2)' } }, localeLabel)),
                h('span', null, 'Seed: ', h('b', { style: { color: 'var(--text2)', fontFamily: MONO } }, String(dataset.seed || '').trim() ? dataset.seed : 'random')),
                h('span', { style: { marginLeft: 'auto' } }, 'Generated locally · fake test data only')
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       DEVELOPER TOOLKIT — pure helpers (all local, no network)

       Code generation from JSON, JSON Schema validation + docs,
       tabular converters (CSV/JSON/Markdown/SQL/TOML), cron,
       JWT build/sign + HMAC + TOTP, JSONPath, file hashes,
       .env parsing, HAR inspection, and a mock-server generator.
       ══════════════════════════════════════════════════════════ */

    var DTK_TYPE_NAME = 'Root';

    function dtkIsPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function dtkClone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
    function dtkTypeOf(v) {
        if (v === null) return 'null';
        if (Array.isArray(v)) return 'array';
        return typeof v;
    }
    function dtkPascal(name) {
        var parts = String(name || '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
        var out = parts.map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1); }).join('');
        if (!out) out = 'Root';
        if (/^\d/.test(out)) out = 'N' + out;
        return out;
    }
    function dtkCamel(name) {
        var p = dtkPascal(name);
        return p.charAt(0).toLowerCase() + p.slice(1);
    }
    function dtkSnake(name) {
        var spaced = String(name || '')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
        return spaced || 'field';
    }

    /* ── code generation ── */
    function jsonToTypeScript(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'null';
            if (Array.isArray(v)) {
                if (!v.length) return 'unknown[]';
                var merged = v[0];
                return typeFor(merged, suggestedName) + '[]';
            }
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var lines = ['export interface ' + name + ' {'];
                Object.keys(v).forEach(function (key) {
                    lines.push('  ' + JSON.stringify(key) + ': ' + typeFor(v[key], key) + ';');
                });
                lines.push('}');
                decls.push(lines.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'string';
            if (typeof v === 'number') return 'number';
            if (typeof v === 'boolean') return 'boolean';
            return 'unknown';
        }
        var rootType = typeFor(value, rootName || DTK_TYPE_NAME);
        if (!decls.length) decls.push('export type ' + dtkPascal(rootName || DTK_TYPE_NAME) + ' = ' + rootType + ';');
        return decls.join('\n\n') + '\n';
    }
    function jsonToPython(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'None';
            if (Array.isArray(v)) return 'list[' + (v.length ? typeFor(v[0], suggestedName) : 'Any') + ']';
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var block = ['@dataclass', 'class ' + name + ':'];
                Object.keys(v).forEach(function (key) {
                    block.push('    ' + dtkSnake(key) + ': ' + typeFor(v[key], key));
                });
                decls.push(block.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'str';
            if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
            if (typeof v === 'boolean') return 'bool';
            return 'Any';
        }
        typeFor(value, rootName || DTK_TYPE_NAME);
        var header = 'from __future__ import annotations\nfrom dataclasses import dataclass\nfrom typing import Any\n\n';
        return header + (decls.length ? decls.join('\n\n\n') + '\n' : 'Root = Any\n');
    }
    function jsonToGo(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'interface{}';
            if (Array.isArray(v)) return '[]' + (v.length ? typeFor(v[0], suggestedName) : 'interface{}');
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var lines = ['type ' + name + ' struct {'];
                Object.keys(v).forEach(function (key) {
                    lines.push('\t' + dtkPascal(key) + ' ' + typeFor(v[key], key) + ' `json:"' + key + '"`');
                });
                lines.push('}');
                decls.push(lines.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'string';
            if (typeof v === 'number') return Number.isInteger(v) ? 'int64' : 'float64';
            if (typeof v === 'boolean') return 'bool';
            return 'interface{}';
        }
        typeFor(value, rootName || DTK_TYPE_NAME);
        return 'package main\n\n' + (decls.length ? decls.join('\n\n') + '\n' : 'type Root interface{}\n');
    }
    function jsonToJava(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'Object';
            if (Array.isArray(v)) return 'List<' + (v.length ? typeFor(v[0], suggestedName) : 'Object') + '>';
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var lines = ['public class ' + name + ' {'];
                Object.keys(v).forEach(function (key) {
                    lines.push('    public ' + typeFor(v[key], key) + ' ' + dtkCamel(key) + ';');
                });
                lines.push('}');
                decls.push(lines.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'String';
            if (typeof v === 'number') return Number.isInteger(v) ? 'Long' : 'Double';
            if (typeof v === 'boolean') return 'Boolean';
            return 'Object';
        }
        typeFor(value, rootName || DTK_TYPE_NAME);
        var header = 'import java.util.List;\n\n';
        return header + (decls.length ? decls.join('\n\n') + '\n' : 'public class Root {}\n');
    }
    function jsonToCSharp(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'object';
            if (Array.isArray(v)) return 'List<' + (v.length ? typeFor(v[0], suggestedName) : 'object') + '>';
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var lines = ['public class ' + name + ' {'];
                Object.keys(v).forEach(function (key) {
                    lines.push('    public ' + typeFor(v[key], key) + ' ' + dtkPascal(key) + ' { get; set; }');
                });
                lines.push('}');
                decls.push(lines.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'string';
            if (typeof v === 'number') return Number.isInteger(v) ? 'long' : 'double';
            if (typeof v === 'boolean') return 'bool';
            return 'object';
        }
        typeFor(value, rootName || DTK_TYPE_NAME);
        return 'using System.Collections.Generic;\n\n' + (decls.length ? decls.join('\n\n') + '\n' : 'public class Root {}\n');
    }
    function jsonToKotlin(value, rootName) {
        var decls = [];
        var seen = {};
        function typeFor(v, suggestedName) {
            if (v === null) return 'Any?';
            if (Array.isArray(v)) return 'List<' + (v.length ? typeFor(v[0], suggestedName) : 'Any') + '>';
            if (typeof v === 'object') {
                var name = dtkPascal(suggestedName || 'Root');
                if (seen[name]) return name;
                seen[name] = true;
                var lines = ['data class ' + name + '('];
                Object.keys(v).forEach(function (key, idx, arr) {
                    lines.push('    val ' + dtkCamel(key) + ': ' + typeFor(v[key], key) + (idx < arr.length - 1 ? ',' : ''));
                });
                lines.push(')');
                decls.push(lines.join('\n'));
                return name;
            }
            if (typeof v === 'string') return 'String';
            if (typeof v === 'number') return Number.isInteger(v) ? 'Long' : 'Double';
            if (typeof v === 'boolean') return 'Boolean';
            return 'Any';
        }
        typeFor(value, rootName || DTK_TYPE_NAME);
        return decls.length ? decls.join('\n\n') + '\n' : 'typealias Root = Any\n';
    }
    function jsonToSqlTable(value, tableName, dialect) {
        var table = String(tableName || 'records').trim() || 'records';
        var d = dialect === 'mysql' ? 'mysql' : dialect === 'sqlite' ? 'sqlite' : 'postgres';
        var q = d === 'mysql' ? '`' : '"';
        function sqlType(v) {
            if (typeof v === 'string') return d === 'sqlite' ? 'TEXT' : 'VARCHAR(255)';
            if (typeof v === 'number') return Number.isInteger(v) ? (d === 'sqlite' ? 'INTEGER' : 'BIGINT') : (d === 'sqlite' ? 'REAL' : 'DOUBLE PRECISION');
            if (typeof v === 'boolean') return d === 'postgres' ? 'BOOLEAN' : d === 'mysql' ? 'BOOLEAN' : 'INTEGER';
            if (v === null) return d === 'sqlite' ? 'TEXT' : 'TEXT';
            return d === 'sqlite' ? 'TEXT' : 'JSONB';
        }
        var rows = Array.isArray(value) ? value.filter(dtkIsPlainObject) : (dtkIsPlainObject(value) ? [value] : []);
        if (!rows.length) return '-- No object rows to convert.\n';
        var keys = [];
        rows.forEach(function (row) { Object.keys(row).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); }); });
        var lines = ['CREATE TABLE ' + q + table + q + ' ('];
        keys.forEach(function (key, idx) {
            var sample = null;
            for (var r = 0; r < rows.length; r++) { if (rows[r][key] !== undefined && rows[r][key] !== null) { sample = rows[r][key]; break; } }
            lines.push('  ' + q + key + q + ' ' + sqlType(sample) + (idx < keys.length - 1 ? ',' : ''));
        });
        lines.push(');');
        return lines.join('\n') + '\n';
    }
    function generateCodeFromJson(value, language, rootName) {
        var lang = String(language || 'typescript');
        if (lang === 'typescript' || lang === 'ts') return jsonToTypeScript(value, rootName);
        if (lang === 'python') return jsonToPython(value, rootName);
        if (lang === 'go') return jsonToGo(value, rootName);
        if (lang === 'java') return jsonToJava(value, rootName);
        if (lang === 'csharp' || lang === 'c#') return jsonToCSharp(value, rootName);
        if (lang === 'kotlin') return jsonToKotlin(value, rootName);
        if (lang === 'sql') return jsonToSqlTable(value, rootName || 'records', 'postgres');
        if (lang === 'sql-mysql') return jsonToSqlTable(value, rootName || 'records', 'mysql');
        if (lang === 'sql-sqlite') return jsonToSqlTable(value, rootName || 'records', 'sqlite');
        return jsonToTypeScript(value, rootName);
    }

    /* ── JSON Schema validation (subset) + documentation ── */
    function dtkSchemaTypeMatches(value, type) {
        if (type === 'null') return value === null;
        if (type === 'array') return Array.isArray(value);
        if (type === 'object') return dtkIsPlainObject(value);
        if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
        if (type === 'number') return typeof value === 'number';
        if (type === 'string') return typeof value === 'string';
        if (type === 'boolean') return typeof value === 'boolean';
        return true;
    }
    function validateJsonAgainstSchema(value, schema, rootSchema) {
        var errors = [];
        var root = rootSchema || schema;
        function resolve(s) {
            var guard = 0;
            while (s && typeof s === 'object' && typeof s.$ref === 'string' && guard < 10) {
                var target = resolveFakeRef(root, s.$ref);
                if (!target) break;
                s = target; guard += 1;
            }
            return s;
        }
        function walk(val, sch, path) {
            if (!sch || typeof sch !== 'object') return;
            sch = resolve(sch);
            if (!sch || typeof sch !== 'object') return;
            if (Array.isArray(sch.enum) && sch.enum.indexOf(val) === -1) errors.push(path + ': must be one of ' + JSON.stringify(sch.enum));
            if ('const' in sch && val !== sch.const) errors.push(path + ': must be ' + JSON.stringify(sch.const));
            if (Array.isArray(sch.allOf)) sch.allOf.forEach(function (sub) { walk(val, sub, path); });
            if (Array.isArray(sch.anyOf) && sch.anyOf.length) {
                var okAny = sch.anyOf.some(function (sub) {
                    var before = errors.length;
                    walk(val, sub, path);
                    var passed = errors.length === before;
                    errors.length = before;
                    return passed;
                });
                if (!okAny) errors.push(path + ': does not match any allowed schema (anyOf)');
            }
            if (Array.isArray(sch.oneOf) && sch.oneOf.length) {
                var matches = 0;
                sch.oneOf.forEach(function (sub) {
                    var before = errors.length;
                    walk(val, sub, path);
                    if (errors.length === before) matches += 1;
                    errors.length = before;
                });
                if (matches !== 1) errors.push(path + ': must match exactly one schema (oneOf matched ' + matches + ')');
            }
            var types = null;
            if (typeof sch.type === 'string') types = [sch.type];
            else if (Array.isArray(sch.type)) types = sch.type.slice();
            if (types && types.length) {
                var typeOk = types.some(function (t) { return dtkSchemaTypeMatches(val, t); });
                if (!typeOk) { errors.push(path + ': expected ' + types.join(' or ') + ', got ' + dtkTypeOf(val)); return; }
            }
            if (typeof val === 'string') {
                if (typeof sch.minLength === 'number' && val.length < sch.minLength) errors.push(path + ': shorter than minLength ' + sch.minLength);
                if (typeof sch.maxLength === 'number' && val.length > sch.maxLength) errors.push(path + ': longer than maxLength ' + sch.maxLength);
                if (typeof sch.pattern === 'string') {
                    try { if (!new RegExp(sch.pattern).test(val)) errors.push(path + ': does not match pattern ' + sch.pattern); } catch (e) { }
                }
            }
            if (typeof val === 'number') {
                if (typeof sch.minimum === 'number' && val < sch.minimum) errors.push(path + ': less than minimum ' + sch.minimum);
                if (typeof sch.maximum === 'number' && val > sch.maximum) errors.push(path + ': greater than maximum ' + sch.maximum);
                if (typeof sch.exclusiveMinimum === 'number' && val <= sch.exclusiveMinimum) errors.push(path + ': must be greater than ' + sch.exclusiveMinimum);
                if (typeof sch.exclusiveMaximum === 'number' && val >= sch.exclusiveMaximum) errors.push(path + ': must be less than ' + sch.exclusiveMaximum);
                if (typeof sch.multipleOf === 'number' && sch.multipleOf > 0) {
                    var q = val / sch.multipleOf;
                    if (Math.abs(q - Math.round(q)) > 1e-9) errors.push(path + ': is not a multiple of ' + sch.multipleOf);
                }
            }
            if (Array.isArray(val)) {
                if (typeof sch.minItems === 'number' && val.length < sch.minItems) errors.push(path + ': fewer than minItems ' + sch.minItems);
                if (typeof sch.maxItems === 'number' && val.length > sch.maxItems) errors.push(path + ': more than maxItems ' + sch.maxItems);
                var itemSchema = sch.items && !Array.isArray(sch.items) ? sch.items : null;
                var tuple = Array.isArray(sch.items) ? sch.items : (Array.isArray(sch.prefixItems) ? sch.prefixItems : null);
                val.forEach(function (item, idx) {
                    var itemSch = tuple ? (tuple[idx] || itemSchema) : itemSchema;
                    if (itemSch) walk(item, itemSch, path + '[' + idx + ']');
                });
                if (sch.uniqueItems) {
                    var seen = {};
                    val.forEach(function (item, idx) {
                        var k = JSON.stringify(item);
                        if (seen[k]) errors.push(path + '[' + idx + ']: duplicate item (uniqueItems)');
                        seen[k] = true;
                    });
                }
            }
            if (dtkIsPlainObject(val)) {
                var props = dtkIsPlainObject(sch.properties) ? sch.properties : {};
                if (Array.isArray(sch.required)) sch.required.forEach(function (req) {
                    if (!(req in val)) errors.push(path + '.' + req + ': missing required property "' + req + '"');
                });
                Object.keys(val).forEach(function (key) {
                    if (props[key]) walk(val[key], props[key], path + '.' + key);
                    else if (sch.additionalProperties === false) errors.push(path + '.' + key + ': additional property not allowed');
                    else if (dtkIsPlainObject(sch.additionalProperties)) walk(val[key], sch.additionalProperties, path + '.' + key);
                });
                if (typeof sch.minProperties === 'number' && Object.keys(val).length < sch.minProperties) errors.push(path + ': fewer than minProperties ' + sch.minProperties);
                if (typeof sch.maxProperties === 'number' && Object.keys(val).length > sch.maxProperties) errors.push(path + ': more than maxProperties ' + sch.maxProperties);
            }
        }
        walk(value, schema, '$');
        return { valid: errors.length === 0, errors: errors };
    }
    function schemaToMarkdown(schema, title) {
        var root = schema;
        var lines = ['# ' + (title || (schema && schema.title) || 'Schema documentation'), ''];
        function resolve(s) {
            var guard = 0;
            while (s && typeof s === 'object' && typeof s.$ref === 'string' && guard < 10) {
                var t = resolveFakeRef(root, s.$ref);
                if (!t) break;
                s = t; guard += 1;
            }
            return s;
        }
        function typeLabel(s) {
            if (!s || typeof s !== 'object') return 'any';
            if (Array.isArray(s.enum)) return Array.from(new Set(s.enum.map(function (v) { return dtkTypeOf(v); }))).join(' | ');
            if (Array.isArray(s.type)) return s.type.join(' | ');
            if (typeof s.type === 'string') return s.type + (s.format ? ' (' + s.format + ')' : '');
            if (s.properties) return 'object';
            if (s.items) return 'array';
            return 'any';
        }
        function exampleFor(s) {
            if (!s || typeof s !== 'object') return '';
            if (Array.isArray(s.examples) && s.examples.length) return JSON.stringify(s.examples[0]);
            if ('default' in s) return JSON.stringify(s.default);
            if (Array.isArray(s.enum) && s.enum.length) return JSON.stringify(s.enum[0]);
            return '';
        }
        function walk(s, path, requiredSet, depth) {
            if (depth > 8 || !s || typeof s !== 'object') return;
            s = resolve(s);
            if (!s || typeof s !== 'object') return;
            if (s.properties && typeof s.properties === 'object') {
                lines.push('## ' + (path || '$'), '');
                lines.push('| Field | Type | Required | Description | Example |');
                lines.push('| --- | --- | --- | --- | --- |');
                Object.keys(s.properties).forEach(function (key) {
                    var child = resolve(s.properties[key]) || {};
                    var req = requiredSet && requiredSet.indexOf(key) !== -1 ? 'Yes' : 'No';
                    var desc = String(child.description || child.title || '').replace(/\|/g, '\\|');
                    lines.push('| ' + key + ' | ' + typeLabel(child) + ' | ' + req + ' | ' + desc + ' | ' + (exampleFor(child) || '—') + ' |');
                    if (child.properties) {
                        lines.push('');
                        walk(child, path ? path + '.' + key : key, child.required || [], depth + 1);
                    }
                });
                lines.push('');
            }
        }
        walk(schema, '$', (schema && schema.required) || [], 0);
        return lines.join('\n');
    }

    /* ── tabular converters ── */
    function parseCsvText(text) {
        var rows = [];
        var row = [];
        var field = '';
        var inQuotes = false;
        var src = String(text || '');
        for (var i = 0; i < src.length; i++) {
            var ch = src.charAt(i);
            if (inQuotes) {
                if (ch === '"') {
                    if (src.charAt(i + 1) === '"') { field += '"'; i++; }
                    else inQuotes = false;
                } else field += ch;
            } else if (ch === '"') inQuotes = true;
            else if (ch === ',') { row.push(field); field = ''; }
            else if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && src.charAt(i + 1) === '\n') i++;
                row.push(field); field = '';
                rows.push(row); row = [];
            } else field += ch;
        }
        row.push(field);
        rows.push(row);
        return rows.filter(function (r) { return !(r.length === 1 && r[0] === ''); });
    }
    function csvToRows(text) {
        var parsed = parseCsvText(text);
        if (!parsed.length) return [];
        var headers = parsed[0];
        return parsed.slice(1).map(function (cols) {
            var obj = {};
            headers.forEach(function (h, idx) { obj[h] = cols[idx] === undefined ? '' : cols[idx]; });
            return obj;
        });
    }
    function coerceCell(cell) {
        if (cell === null || cell === undefined) return null;
        if (typeof cell !== 'string') return cell;
        if (/^-?\d+$/.test(cell)) return parseInt(cell, 10);
        if (/^-?\d+\.\d+$/.test(cell)) return parseFloat(cell);
        if (cell === 'true') return true;
        if (cell === 'false') return false;
        return cell;
    }
    function rowsToSqlInserts(rows, tableName, dialect) {
        var table = String(tableName || 'records').trim() || 'records';
        var d = dialect === 'mysql' ? 'mysql' : 'postgres';
        var q = d === 'mysql' ? '`' : '"';
        var list = (rows || []).filter(dtkIsPlainObject);
        if (!list.length) return '-- No rows.\n';
        var keys = [];
        list.forEach(function (r) { Object.keys(r).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); }); });
        function val(v) {
            if (v === null || v === undefined) return 'NULL';
            if (typeof v === 'boolean') return d === 'postgres' ? (v ? 'TRUE' : 'FALSE') : (v ? '1' : '0');
            if (typeof v === 'number') return String(v);
            var s = String(v).replace(/'/g, "''");
            if (d === 'mysql') s = s.replace(/\\/g, '\\\\');
            return "'" + s + "'";
        }
        var out = [];
        list.forEach(function (r) {
            out.push('INSERT INTO ' + q + table + q + ' (' + keys.map(function (k) { return q + k + q; }).join(', ') + ') VALUES (' + keys.map(function (k) { return val(r[k]); }).join(', ') + ');');
        });
        return out.join('\n') + '\n';
    }
    function rowsToMarkdownTable(rows) {
        var list = (rows || []).filter(dtkIsPlainObject);
        if (!list.length) return '';
        var keys = [];
        list.forEach(function (r) { Object.keys(r).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); }); });
        function cell(v) { return (v === null || v === undefined ? '' : String(v)).replace(/\|/g, '\\|').replace(/\n/g, ' '); }
        var lines = ['| ' + keys.join(' | ') + ' |', '| ' + keys.map(function () { return '---'; }).join(' | ') + ' |'];
        list.forEach(function (r) { lines.push('| ' + keys.map(function (k) { return cell(r[k]); }).join(' | ') + ' |'); });
        return lines.join('\n') + '\n';
    }
    function parseTomlSubset(text) {
        var root = {};
        var current = root;
        var lines = String(text || '').split('\n');
        lines.forEach(function (raw) {
            var line = raw.trim();
            if (!line || line.charAt(0) === '#') return;
            var section = line.match(/^\[\s*([^\]]+)\s*\]$/);
            if (section) {
                var parts = section[1].split('.').map(function (p) { return p.trim().replace(/^"|"$/g, ''); });
                current = root;
                parts.forEach(function (p) {
                    if (!current[p] || typeof current[p] !== 'object') current[p] = {};
                    current = current[p];
                });
                return;
            }
            var eq = line.indexOf('=');
            if (eq === -1) return;
            var key = line.slice(0, eq).trim().replace(/^"|"$/g, '');
            var val = line.slice(eq + 1).trim();
            /* strip inline comment outside strings (simple) */
            var inStr = false;
            for (var i = 0; i < val.length; i++) {
                if (val.charAt(i) === '"') inStr = !inStr;
                else if (val.charAt(i) === '#' && !inStr) { val = val.slice(0, i).trim(); break; }
            }
            current[key] = parseTomlValue(val);
        });
        return root;
    }
    function parseTomlValue(val) {
        if (val === 'true') return true;
        if (val === 'false') return false;
        if (/^-?\d[\d_]*$/.test(val)) return parseInt(val.replace(/_/g, ''), 10);
        if (/^-?\d[\d_]*\.\d+([eE][-+]?\d+)?$/.test(val)) return parseFloat(val.replace(/_/g, ''));
        if (val.charAt(0) === '"' && val.charAt(val.length - 1) === '"') {
            try { return JSON.parse(val); } catch (e) { return val.slice(1, -1); }
        }
        if (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'") return val.slice(1, -1);
        if (val.charAt(0) === '[') {
            var inner = val.slice(1, -1).trim();
            if (!inner) return [];
            var parts = [];
            var cur = '';
            var inS = false, inD = false, depth = 0;
            for (var i = 0; i < inner.length; i++) {
                var ch = inner.charAt(i);
                if (inD) { cur += ch; if (ch === '"') inD = false; continue; }
                if (inS) { cur += ch; if (ch === "'") inS = false; continue; }
                if (ch === '"') { inD = true; cur += ch; continue; }
                if (ch === "'") { inS = true; cur += ch; continue; }
                if (ch === '[') depth++;
                if (ch === ']') depth--;
                if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
                cur += ch;
            }
            if (cur.trim()) parts.push(cur.trim());
            return parts.map(parseTomlValue);
        }
        return val;
    }
    function rowsToToml(obj) {
        function renderValue(v) {
            if (typeof v === 'string') return JSON.stringify(v);
            if (typeof v === 'boolean') return v ? 'true' : 'false';
            if (typeof v === 'number') return String(v);
            if (Array.isArray(v)) return '[' + v.map(renderValue).join(', ') + ']';
            return JSON.stringify(v);
        }
        function isTable(v) { return dtkIsPlainObject(v); }
        var lines = [];
        Object.keys(obj || {}).forEach(function (k) { if (!isTable(obj[k])) lines.push(k + ' = ' + renderValue(obj[k])); });
        (function walkTables(prefix, node) {
            Object.keys(node).forEach(function (k) {
                if (isTable(node[k])) {
                    var path = prefix ? prefix + '.' + k : k;
                    lines.push('');
                    lines.push('[' + path + ']');
                    Object.keys(node[k]).forEach(function (kk) {
                        if (!isTable(node[k][kk])) lines.push(kk + ' = ' + renderValue(node[k][kk]));
                    });
                    walkTables(path, node[k]);
                }
            });
        })('', obj || {});
        return lines.join('\n').trim() + '\n';
    }

    /* ── cron ── */
    function parseCronField(field, min, max, names) {
        var values = new Set();
        String(field || '').split(',').forEach(function (part) {
            var step = 1;
            var range = part;
            var slash = part.indexOf('/');
            if (slash !== -1) {
                step = parseInt(part.slice(slash + 1), 10) || 1;
                range = part.slice(0, slash);
            }
            var lo, hi;
            if (range === '*') { lo = min; hi = max; }
            else if (range.indexOf('-') !== -1) {
                var seg = range.split('-');
                lo = cronValue(seg[0], names); hi = cronValue(seg[1], names);
            } else {
                lo = cronValue(range, names); hi = lo;
                if (part.indexOf('/') !== -1) hi = max;
            }
            if (!isFinite(lo) || !isFinite(hi)) throw new Error('Invalid cron value: ' + part);
            for (var v = lo; v <= hi; v += step) values.add(v);
        });
        return Array.from(values).sort(function (a, b) { return a - b; });
    }
    function cronValue(token, names) {
        var t = String(token || '').trim();
        if (names && names[t.toLowerCase()] !== undefined) return names[t.toLowerCase()];
        return parseInt(t, 10);
    }
    var CRON_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var CRON_DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    function parseCronExpression(expr) {
        var parts = String(expr || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length !== 5) throw new Error('Cron needs 5 fields: minute hour day-of-month month day-of-week');
        return {
            minute: parseCronField(parts[0], 0, 59),
            hour: parseCronField(parts[0 + 1], 0, 23),
            dayOfMonth: parseCronField(parts[2], 1, 31),
            month: parseCronField(parts[3], 1, 12, CRON_MONTHS),
            dayOfWeek: parseCronField(parts[4], 0, 7, CRON_DAYS).map(function (d) { return d === 7 ? 0 : d; })
        };
    }
    function cronNextRuns(expr, count, fromDate) {
        var cron = typeof expr === 'object' && expr.minute ? expr : parseCronExpression(expr);
        var out = [];
        var cursor = new Date(fromDate || Date.now());
        cursor.setSeconds(0, 0);
        cursor.setMinutes(cursor.getMinutes() + 1);
        var limit = 60 * 24 * 400;
        for (var step = 0; step < limit && out.length < (count || 10); step++) {
            var d = new Date(cursor.getTime() + step * 60000);
            var domRestricted = cron.dayOfMonth.length < 31;
            var dowRestricted = cron.dayOfWeek.length < 7;
            var domOk = cron.dayOfMonth.indexOf(d.getDate()) !== -1;
            var dowOk = cron.dayOfWeek.indexOf(d.getDay()) !== -1;
            var dayOk = domRestricted && dowRestricted ? (domOk || dowOk) : (domOk && dowOk);
            if (cron.minute.indexOf(d.getMinutes()) !== -1 && cron.hour.indexOf(d.getHours()) !== -1 && cron.month.indexOf(d.getMonth() + 1) !== -1 && dayOk) {
                out.push(new Date(d));
            }
        }
        return out;
    }
    function describeCron(expr) {
        var cron = typeof expr === 'object' && expr.minute ? expr : parseCronExpression(expr);
        function fmtList(list, suffix) {
            if (!list.length) return 'never';
            if (list.length >= suffix.max - suffix.min + 1) return suffix.every;
            return list.join(', ');
        }
        var minutePart = cron.minute.length === 60 ? 'every minute' : cron.minute.length === 1 ? 'at minute ' + cron.minute[0] : 'at minutes ' + cron.minute.join(', ');
        var hourPart = cron.hour.length === 24 ? 'of every hour' : cron.hour.length === 1 ? 'at hour ' + pad2(cron.hour[0]) : 'at hours ' + cron.hour.map(pad2).join(', ');
        var monthNames = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        var monthPart = cron.month.length === 12 ? '' : ' in ' + cron.month.map(function (m) { return monthNames[m]; }).join(', ');
        var dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        var domRestricted = cron.dayOfMonth.length < 31;
        var dowRestricted = cron.dayOfWeek.length < 7;
        var dayPart = '';
        if (domRestricted && dowRestricted) dayPart = ' on day-of-month ' + cron.dayOfMonth.join(', ') + ' or ' + cron.dayOfWeek.map(function (d) { return dayNames[d]; }).join(', ');
        else if (domRestricted) dayPart = ' on day ' + cron.dayOfMonth.join(', ') + ' of the month';
        else if (dowRestricted) dayPart = ' on ' + cron.dayOfWeek.map(function (d) { return dayNames[d]; }).join(', ');
        return 'Runs ' + minutePart + ' ' + hourPart + dayPart + monthPart + '.';
    }

    /* ── JWT build/sign, HMAC, TOTP ── */
    function hmacSha256Hex(keyBytes, messageBytes) {
        var blockSize = 64;
        var key = keyBytes.slice();
        if (key.length > blockSize) key = hexToBytes(hashSha256('', key));
        while (key.length < blockSize) key.push(0);
        var ipad = key.map(function (b) { return b ^ 0x36; });
        var opad = key.map(function (b) { return b ^ 0x5c; });
        var innerHex = hashSha256('', ipad.concat(messageBytes));
        var outerHex = hashSha256('', opad.concat(hexToBytes(innerHex)));
        return outerHex;
    }
    function hexToBytes(hex) {
        var out = [];
        for (var i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
        return out;
    }
    function bytesToHex(bytes) {
        return bytes.map(function (b) { return (b + 0x100).toString(16).slice(1); }).join('');
    }
    function buildJwt(header, payload, secret, alg) {
        var h = encodeBase64Text(JSON.stringify(header || { alg: 'HS256', typ: 'JWT' }), true);
        var p = encodeBase64Text(JSON.stringify(payload || {}), true);
        var data = h + '.' + p;
        if (!secret) return data + '.';
        var signature = '';
        var a = String(alg || (header && header.alg) || 'HS256').toUpperCase();
        if (a === 'HS256' || a === 'HS384' || a === 'HS512') {
            var mac = hmacSha256Hex(utf8ToBytes(String(secret)), utf8ToBytes(data));
            signature = encodeBase64Bytes(hexToBytes(mac), true);
        } else {
            throw new Error('None / unsupported algorithm for signing: ' + a + ' (asymmetric keys are not supported)');
        }
        return data + '.' + signature;
    }
    function hmacHex(algorithm, key, message) {
        var keyBytes = typeof key === 'string' ? utf8ToBytes(key) : key;
        var msgBytes = typeof message === 'string' ? utf8ToBytes(message) : message;
        var algo = String(algorithm || 'SHA-256').toUpperCase();
        if (algo === 'SHA-256' || algo === 'SHA256') return hmacSha256Hex(keyBytes, msgBytes);
        if (algo === 'MD5') {
            var blockSize = 64;
            var k = keyBytes.slice();
            if (k.length > blockSize) k = hexToBytes(hashMd5('', k));
            while (k.length < blockSize) k.push(0);
            return hashMd5('', k.map(function (b) { return b ^ 0x5c; }).concat(hexToBytes(hashMd5('', k.map(function (b) { return b ^ 0x36; }).concat(msgBytes)))));
        }
        if (algo === 'SHA-1' || algo === 'SHA1') {
            var k2 = keyBytes.slice();
            if (k2.length > 64) k2 = hexToBytes(hashSha1('', k2));
            while (k2.length < 64) k2.push(0);
            return hashSha1('', k2.map(function (b) { return b ^ 0x5c; }).concat(hexToBytes(hashSha1('', k2.map(function (b) { return b ^ 0x36; }).concat(msgBytes)))));
        }
        throw new Error('Unsupported HMAC algorithm: ' + algorithm);
    }
    function totpCode(secret, timeMs, digits, period) {
        var t = typeof timeMs === 'number' ? timeMs : Date.now();
        var step = Math.floor(t / 1000 / (period || 30));
        var counterBytes = [0, 0, 0, 0, 0, 0, 0, 0];
        var v = step;
        for (var i = 7; i >= 0; i--) { counterBytes[i] = v & 0xff; v = Math.floor(v / 256); }
        var keyBytes;
        try { keyBytes = decodeBase64Bytes(String(secret || '').replace(/ /g, '').toUpperCase()); }
        catch (e) { keyBytes = utf8ToBytes(String(secret || '')); }
        if (!keyBytes.length) keyBytes = utf8ToBytes(String(secret || ''));
        var mac = hexToBytes(hmacSha256Hex(keyBytes, counterBytes));
        var offset = mac[19] & 0x0f;
        var binary = ((mac[offset] & 0x7f) << 24) | ((mac[offset + 1] & 0xff) << 16) | ((mac[offset + 2] & 0xff) << 8) | (mac[offset + 3] & 0xff);
        var len = digits || 6;
        var code = String(binary % Math.pow(10, len));
        while (code.length < len) code = '0' + code;
        return code;
    }

    /* ── JSONPath ── */
    function parseJsonPath(path) {
        return String(path || '').trim();
    }
    function queryJsonPath(value, path) {
        var expr = parseJsonPath(path);
        if (!expr) return [];
        var results = [];
        var tokens = [];
        var i = 0;
        if (expr.charAt(0) === '$') i = 1;
        else if (expr.indexOf('..') === 0) { /* handled below */ }
        else throw new Error('JSONPath must start with $ or ..');
        function readBracket() {
            var depth = 0;
            var start = i;
            for (; i < expr.length; i++) {
                var ch = expr.charAt(i);
                if (ch === '[') depth++;
                else if (ch === ']') { depth--; if (depth === 0) { i++; break; } }
            }
            return expr.slice(start, i);
        }
        while (i < expr.length) {
            var ch = expr.charAt(i);
            if (ch === '.') {
                if (expr.charAt(i + 1) === '.') {
                    tokens.push({ type: 'descendant' });
                    i += 2;
                    if (expr.charAt(i) === '[') {
                        tokens.push({ type: 'bracket', raw: readBracket() });
                    } else {
                        var nameMatchD = /^[A-Za-z0-9_$]+/.exec(expr.slice(i));
                        if (!nameMatchD) throw new Error('Invalid JSONPath at: ' + expr.slice(i));
                        tokens.push({ type: 'child', name: nameMatchD[0] });
                        i += nameMatchD[0].length;
                    }
                } else if (expr.charAt(i + 1) === '*') {
                    tokens.push({ type: 'wildcard' });
                    i += 2;
                } else {
                    var nameMatch = /^[A-Za-z0-9_$]+/.exec(expr.slice(i + 1));
                    if (!nameMatch) throw new Error('Invalid JSONPath at: ' + expr.slice(i));
                    tokens.push({ type: 'child', name: nameMatch[0] });
                    i += 1 + nameMatch[0].length;
                }
            } else if (ch === '[') {
                tokens.push({ type: 'bracket', raw: readBracket() });
            } else {
                var tail = /^[A-Za-z0-9_$]+/.exec(expr.slice(i));
                if (!tail) throw new Error('Invalid JSONPath at: ' + expr.slice(i));
                tokens.push({ type: 'child', name: tail[0] });
                i += tail[0].length;
            }
        }
        function applyBracket(current, raw) {
            var inner = raw.slice(1, -1).trim();
            var out = [];
            if (inner === '*') {
                current.forEach(function (v) {
                    if (Array.isArray(v)) v.forEach(function (x) { out.push(x); });
                    else if (dtkIsPlainObject(v)) Object.keys(v).forEach(function (k) { out.push(v[k]); });
                });
                return out;
            }
            if (inner.charAt(0) === "'" || inner.charAt(0) === '"') {
                var name = inner.slice(1, -1).replace(/\\'/g, "'").replace(/\\"/g, '"');
                current.forEach(function (v) { if (v && typeof v === 'object' && name in v) out.push(v[name]); });
                return out;
            }
            if (inner.indexOf(':') !== -1) {
                var seg = inner.split(':').map(function (p) { return p.trim() === '' ? null : parseInt(p, 10); });
                var startS = seg[0], endS = seg[1], stepS = seg[2] || 1;
                current.forEach(function (v) {
                    if (!Array.isArray(v)) return;
                    var s = startS === null ? 0 : (startS < 0 ? v.length + startS : startS);
                    var e = endS === null ? v.length : (endS < 0 ? v.length + endS : endS);
                    for (var idx = s; idx < e; idx += (stepS || 1)) if (v[idx] !== undefined) out.push(v[idx]);
                });
                return out;
            }
            if (inner.indexOf('?(') === 0) {
                var filterExpr = inner.slice(2, -1).trim();
                current.forEach(function (v) {
                    var candidates = Array.isArray(v) ? v : (dtkIsPlainObject(v) ? Object.keys(v).map(function (k) { return v[k]; }) : []);
                    candidates.forEach(function (candidate) {
                        if (evalJsonPathFilter(candidate, filterExpr)) out.push(candidate);
                    });
                });
                return out;
            }
            var indices = inner.split(',').map(function (p) { return parseInt(p.trim(), 10); });
            current.forEach(function (v) {
                indices.forEach(function (idx) {
                    if (Array.isArray(v)) { var at = idx < 0 ? v.length + idx : idx; if (v[at] !== undefined) out.push(v[at]); }
                    else if (v && typeof v === 'object' && String(idx) in v) out.push(v[String(idx)]);
                });
            });
            return out;
        }
        function evalJsonPathFilter(candidate, expr) {
            var m = expr.match(/^@\.?([A-Za-z0-9_$]+(?:\.[A-Za-z0-9_$]+)*)?\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
            if (!m) {
                if (expr.charAt(0) === '@') {
                    var segs = expr.slice(1).replace(/^\./, '').split('.').filter(Boolean);
                    var val = candidate;
                    for (var s2 = 0; s2 < segs.length; s2++) { if (val == null) return false; val = val[segs[s2]]; }
                    return !!val;
                }
                return false;
            }
            var segs2 = m[1] ? m[1].split('.') : [];
            var lhs = candidate;
            for (var s3 = 0; s3 < segs2.length; s3++) { if (lhs == null) break; lhs = lhs[segs2[s3]]; }
            var rhsRaw = m[3].trim();
            var rhs;
            if ((rhsRaw.charAt(0) === "'" && rhsRaw.charAt(rhsRaw.length - 1) === "'") || (rhsRaw.charAt(0) === '"' && rhsRaw.charAt(rhsRaw.length - 1) === '"')) rhs = rhsRaw.slice(1, -1);
            else if (rhsRaw === 'true') rhs = true;
            else if (rhsRaw === 'false') rhs = false;
            else if (rhsRaw === 'null') rhs = null;
            else rhs = Number(rhsRaw);
            switch (m[2]) {
                case '==': return lhs === rhs;
                case '!=': return lhs !== rhs;
                case '>': return lhs > rhs;
                case '<': return lhs < rhs;
                case '>=': return lhs >= rhs;
                case '<=': return lhs <= rhs;
            }
            return false;
        }
        function collectDescendants(value2, out) {
            out.push(value2);
            if (Array.isArray(value2)) value2.forEach(function (x) { collectDescendants(x, out); });
            else if (dtkIsPlainObject(value2)) Object.keys(value2).forEach(function (k) { collectDescendants(value2[k], out); });
        }
        var current = [value];
        tokens.forEach(function (token) {
            if (token.type === 'descendant') {
                var expanded = [];
                current.forEach(function (v) { collectDescendants(v, expanded); });
                current = expanded;
            } else if (token.type === 'child') {
                var next = [];
                current.forEach(function (v) { if (v && typeof v === 'object' && token.name in v) next.push(v[token.name]); });
                current = next;
            } else if (token.type === 'wildcard') {
                var wnext = [];
                current.forEach(function (v) {
                    if (Array.isArray(v)) v.forEach(function (x) { wnext.push(x); });
                    else if (dtkIsPlainObject(v)) Object.keys(v).forEach(function (k) { wnext.push(v[k]); });
                });
                current = wnext;
            } else if (token.type === 'bracket') {
                current = applyBracket(current, token.raw);
            }
        });
        return current;
    }

    /* ── .env, HAR, utilities ── */
    function parseEnvText(text) {
        var entries = [];
        var seen = {};
        String(text || '').split('\n').forEach(function (raw, idx) {
            var line = raw.trim();
            if (!line || line.charAt(0) === '#') return;
            if (line.indexOf('export ') === 0) line = line.slice(7).trim();
            var eq = line.indexOf('=');
            if (eq === -1) return;
            var key = line.slice(0, eq).trim();
            var val = line.slice(eq + 1).trim();
            if ((val.charAt(0) === '"' && val.charAt(val.length - 1) === '"') || (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'")) val = val.slice(1, -1);
            entries.push({ key: key, value: val, line: idx + 1, duplicate: !!seen[key] });
            seen[key] = true;
        });
        return entries;
    }
    function envEntriesToJson(entries) {
        var obj = {};
        (entries || []).forEach(function (e) { obj[e.key] = e.value; });
        return obj;
    }
    function envEntriesToExample(entries) {
        return (entries || []).map(function (e) { return e.key + '='; }).join('\n') + '\n';
    }
    function parseHarEntries(har) {
        var log = har && har.log;
        var entries = log && Array.isArray(log.entries) ? log.entries : [];
        return entries.map(function (entry) {
            var req = entry.request || {};
            var res = entry.response || {};
            var timings = entry.timings || {};
            var total = 0;
            Object.keys(timings).forEach(function (k) { if (typeof timings[k] === 'number' && timings[k] > 0) total += timings[k]; });
            return {
                method: req.method || '',
                url: req.url || '',
                status: res.status || 0,
                statusText: res.statusText || '',
                mime: (res.content && res.content.mimeType) || '',
                size: (res.content && res.content.size) || 0,
                timeMs: Math.round(total),
                startedAt: entry.startedDateTime || ''
            };
        });
    }
    function generateMockServerCode(routes, format) {
        var list = (routes || []).filter(function (r) { return r && r.path; });
        if (format === 'express') {
            var lines = ["const express = require('express');", 'const app = express();', 'app.use(express.json());', ''];
            if (!list.length) lines.push('// No routes');
            list.forEach(function (r) {
                var payload = typeof r.json === 'string' ? r.json : JSON.stringify(r.json || {}, null, 2);
                lines.push("app." + (r.method || 'get').toLowerCase() + "('" + r.path + "', (req, res) => {");
                lines.push('  res.json(' + payload + ');');
                lines.push('});');
                lines.push('');
            });
            lines.push('app.listen(3000, () => console.log(\'Mock API on http://localhost:3000\'));');
            return lines.join('\n') + '\n';
        }
        if (format === 'html') {
            var rows = list.map(function (r) {
                return '<tr><td>' + escHtmlText(String(r.method || 'GET')) + '</td><td>' + escHtmlText(String(r.path)) + '</td><td><pre>' + escHtmlText(typeof r.json === 'string' ? r.json : JSON.stringify(r.json || {}, null, 2)) + '</pre></td></tr>';
            }).join('\n');
            return '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>Mock API</title><style>body{font-family:system-ui;background:#111;color:#eee;padding:24px}table{border-collapse:collapse}td,th{border:1px solid #333;padding:8px;vertical-align:top}pre{margin:0;white-space:pre-wrap}</style></head><body><h1>Mock API routes</h1><table><tr><th>Method</th><th>Path</th><th>Response</th></tr>\n' + rows + '\n</table></body></html>\n';
        }
        var py = ['from http.server import BaseHTTPRequestHandler, HTTPServer', 'import json', '', 'ROUTES = {'];
        list.forEach(function (r) {
            py.push('    ("' + (r.method || 'GET').toUpperCase() + '", "' + r.path + '"): ' + JSON.stringify(r.json || {}).replace(/true/g, 'True').replace(/false/g, 'False').replace(/null/g, 'None') + ',');
        });
        py.push('}', '', 'class Handler(BaseHTTPRequestHandler):', '    def _handle(self):', '        key = (self.command, self.path.split("?")[0])', '        data = ROUTES.get(key)', '        body = json.dumps(data if data is not None else {"error": "not found"}).encode()', '        self.send_response(200 if data is not None else 404)', '        self.send_header("Content-Type", "application/json")', '        self.end_headers()', '        self.wfile.write(body)', '    do_GET = _handle', '    do_POST = _handle', '', 'HTTPServer(("localhost", 8000), Handler).serve_forever()', '');
        return py.join('\n');
    }
    function escHtmlText(text) {
        return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function parseCidr(cidr) {
        var parts = String(cidr || '').split('/');
        var ip = parts[0].trim();
        var prefix = parts.length > 1 ? parseInt(parts[1], 10) : 32;
        var octets = ip.split('.').map(function (o) { return parseInt(o, 10); });
        if (octets.length !== 4 || octets.some(function (o) { return !isFinite(o) || o < 0 || o > 255; })) throw new Error('Invalid IPv4 address');
        if (!isFinite(prefix) || prefix < 0 || prefix > 32) throw new Error('Invalid CIDR prefix (0–32)');
        var ipNum = ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
        var mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
        var network = (ipNum & mask) >>> 0;
        var broadcast = (network | (~mask >>> 0)) >>> 0;
        function toIp(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
        var total = Math.pow(2, 32 - prefix);
        return {
            input: ip + '/' + prefix,
            network: toIp(network),
            broadcast: toIp(broadcast),
            netmask: toIp(mask),
            firstHost: total > 1 ? toIp(network + 1) : toIp(network),
            lastHost: total > 1 ? toIp(broadcast - 1) : toIp(broadcast),
            total: total
        };
    }
    function parseSemVer(text) {
        var m = String(text || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/);
        if (!m) throw new Error('Invalid semver: ' + text);
        return { major: +m[1], minor: +m[2], patch: +m[3], prerelease: m[4] || '', build: m[5] || '' };
    }
    function compareSemVer(a, b) {
        var pa = typeof a === 'object' ? a : parseSemVer(a);
        var pb = typeof b === 'object' ? b : parseSemVer(b);
        if (pa.major !== pb.major) return pa.major - pb.major;
        if (pa.minor !== pb.minor) return pa.minor - pb.minor;
        if (pa.patch !== pb.patch) return pa.patch - pb.patch;
        if (!pa.prerelease && !pb.prerelease) return 0;
        if (!pa.prerelease) return 1;
        if (!pb.prerelease) return -1;
        return pa.prerelease < pb.prerelease ? -1 : pa.prerelease > pb.prerelease ? 1 : 0;
    }
    function bumpSemVer(text, kind) {
        var v = parseSemVer(text);
        if (kind === 'major') { v.major++; v.minor = 0; v.patch = 0; }
        else if (kind === 'minor') { v.minor++; v.patch = 0; }
        else if (kind === 'patch') { v.patch++; }
        else throw new Error('Unknown bump: ' + kind);
        v.prerelease = ''; v.build = '';
        return v.major + '.' + v.minor + '.' + v.patch;
    }
    function hashFileBytes(bytesArray) {
        var bytes = Array.isArray(bytesArray) ? bytesArray : Array.from(bytesArray || []);
        return { md5: hashMd5('', bytes), sha1: hashSha1('', bytes), sha256: hashSha256('', bytes) };
    }

    /* ══════════════════════════════════════════════════════════
       DEVELOPER TOOLKIT — UI
       ══════════════════════════════════════════════════════════ */

    var DTK_TABS = [
        { id: 'codegen', label: 'Code Generator', icon: 'Braces' },
        { id: 'convert', label: 'CSV · JSON · SQL · TOML', icon: 'ArrowLeftRight' },
        { id: 'schema', label: 'Schema Tools', icon: 'FileJson2' },
        { id: 'cron', label: 'Cron Parser', icon: 'Clock' },
        { id: 'security', label: 'JWT · HMAC · TOTP', icon: 'KeyRound' },
        { id: 'jsonpath', label: 'JSONPath', icon: 'Search' },
        { id: 'hashfile', label: 'File Hash', icon: 'Fingerprint' },
        { id: 'env', label: '.env Manager', icon: 'FileCog' },
        { id: 'realtime', label: 'Realtime Tester', icon: 'Radio' },
        { id: 'mock', label: 'Mock API Builder', icon: 'Server' },
        { id: 'har', label: 'HAR Viewer', icon: 'Eye' },
        { id: 'utils', label: 'Utilities', icon: 'Wrench' }
    ];

    var DTK_CODE_EXAMPLE = JSON.stringify({
        id: 1,
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        active: true,
        score: 9.5,
        address: { city: 'London', postalCode: 'SW1A 1AA' },
        tags: ['math', 'code']
    }, null, 2);

    var DTK_CODE_LANGUAGES = [
        { value: 'typescript', label: 'TypeScript' },
        { value: 'python', label: 'Python dataclass' },
        { value: 'go', label: 'Go struct' },
        { value: 'java', label: 'Java class' },
        { value: 'csharp', label: 'C# class' },
        { value: 'kotlin', label: 'Kotlin data class' },
        { value: 'sql', label: 'SQL table (Postgres)' },
        { value: 'sql-mysql', label: 'SQL table (MySQL)' },
        { value: 'sql-sqlite', label: 'SQL table (SQLite)' }
    ];

    function dtkParseJson(text) {
        var trimmed = String(text || '').trim();
        if (!trimmed) throw new Error('Paste some JSON first.');
        try { return JSON.parse(trimmed); }
        catch (e) { throw new Error('Invalid JSON: ' + errorMessage(e)); }
    }

    /* ══════════════════════════════════════════════════════════
       SCRUM POKER — live story-point estimation rooms
       Host creates a room, shares its link/QR code, everyone picks a
       Fibonacci card in secret, host reveals. Rooms are relayed by the
       Daily sync server in `mode=poker` (ephemeral, no database) and
       vanish when the last participant leaves. Without a relay the
       same board works solo on this device for practice.
       ══════════════════════════════════════════════════════════ */

    var POKER_DECKS = {
        fibonacci: { label: 'Fibonacci', values: ['0', '1', '2', '3', '5', '8', '13', '20', '40', '100'] },
        tshirt: { label: 'T-shirt sizes', values: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] },
        sequential: { label: '1 – 10', values: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] }
    };
    var POKER_SPECIALS = ['?', 'coffee'];
    /* Unambiguous alphabet (no I, L, O, 0, 1) so codes read well over a call. */
    var POKER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

    function pokerDeckValues(deckId) {
        var deck = POKER_DECKS[deckId] || POKER_DECKS.fibonacci;
        return POKER_SPECIALS.concat(deck.values);
    }
    function generatePokerCode(rng) {
        var random = typeof rng === 'function' ? rng : function () { return Math.random(); };
        var out = '';
        for (var i = 0; i < 6; i++) {
            var index = Math.floor(random() * POKER_CODE_ALPHABET.length);
            if (index < 0) index = 0;
            if (index >= POKER_CODE_ALPHABET.length) index = POKER_CODE_ALPHABET.length - 1;
            out += POKER_CODE_ALPHABET[index];
        }
        return out;
    }
    function normalizePokerCode(value) {
        return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    }
    function pokerVoteStats(votes) {
        var cast = [];
        var numeric = [];
        (votes || []).forEach(function (vote) {
            if (vote == null) return;
            var text = String(vote).trim();
            if (!text) return;
            cast.push(text);
            if (/^-?\d+(\.\d+)?$/.test(text)) numeric.push(Number(text));
        });
        if (!numeric.length) return { count: 0, average: null, min: null, max: null, consensus: false };
        var total = numeric.reduce(function (a, b) { return a + b; }, 0);
        var consensus = numeric.length > 1 && cast.length === numeric.length
            && numeric.every(function (n) { return n === numeric[0]; });
        return {
            count: numeric.length,
            average: Math.round(total / numeric.length * 10) / 10,
            min: Math.min.apply(null, numeric),
            max: Math.max.apply(null, numeric),
            consensus: consensus
        };
    }
    function pokerDefaultRelay(syncServerParam, dailyRelay, protocol, hostname, origin) {
        if (syncServerParam) return String(syncServerParam);
        if (dailyRelay) return String(dailyRelay);
        var local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
        if (local && origin && /^https?:$/.test(protocol || '')) return String(origin).replace(/^http/, 'ws');
        return 'wss://daily-2.onrender.com';
    }
    function pokerShareUrl(pageHref, relay, code) {
        var clean = normalizePokerCode(code);
        if (!clean) return '';
        var url;
        try { url = new URL(pageHref); } catch (e) { return ''; }
        if (url.protocol === 'file:') {
            if (!relay) return '';
            try { url = new URL(relay); } catch (e) { return ''; }
            url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
            url.pathname = '/index.html';
        }
        url.search = '';
        url.hash = '';
        url.searchParams.set('poker', clean);
        var relayText = String(relay || '').replace(/\/+$/, '');
        if (relayText) url.searchParams.set('syncServer', relayText);
        return url.href;
    }
    /* Same drawing rules as invite-qr.js: black modules on white so any
       phone camera can scan it whatever the Daily theme is. */
    function pokerQrDraw(canvas, value) {
        try {
            var qr = (typeof window !== 'undefined' && window.qrcode) || null;
            if (!qr || !canvas) return false;
            var code = qr(0, 'M');
            code.addData(String(value), 'Byte');
            code.make();
            var modules = code.getModuleCount();
            var scale = Math.max(4, Math.ceil(240 / (modules + 8)));
            var size = (modules + 8) * scale;
            canvas.width = size;
            canvas.height = size;
            var ctx = canvas.getContext('2d');
            if (!ctx) return false;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, size, size);
            ctx.fillStyle = '#111111';
            for (var row = 0; row < modules; row++) {
                for (var col = 0; col < modules; col++) {
                    if (code.isDark(row, col)) ctx.fillRect((col + 4) * scale, (row + 4) * scale, scale, scale);
                }
            }
            return true;
        } catch (e) { return false; }
    }

    function ScrumPoker(props) {
        var Panel = props.Panel;
        var onClose = props.onClose;
        var Icon = props.Icon;
        var useState = window.React.useState;
        var useEffect = window.React.useEffect;
        var useRef = window.React.useRef;

        function urlParam(name) {
            try { return new URLSearchParams(window.location.search).get(name) || ''; }
            catch (e) { return ''; }
        }
        function relayUrl() {
            var chosen = String(props.serverUrl || '').trim();
            if (chosen) return chosen;
            return pokerDefaultRelay(urlParam('syncServer'),
                (typeof window !== 'undefined' && window.DAILY_RELAY) || '',
                window.location.protocol, window.location.hostname, window.location.origin);
        }
        function displayNameOf(value) { return String(value || '').trim().slice(0, 40) || 'Guest'; }

        var myIdPair = useState(function () {
            var saved = lsGet('daily_dtk_poker_id', '');
            if (saved) return saved;
            var id = newId();
            lsSet('daily_dtk_poker_id', id);
            return id;
        });
        var myId = myIdPair[0];
        var namePair = useDraft('daily_dtk_poker_name', lsGet('daily_collab_name', '') || '');
        var name = namePair[0], setName = namePair[1];
        var deckPair = useDraft('daily_dtk_poker_deck', 'fibonacci');
        var deckId = deckPair[0], setDeckId = deckPair[1];
        var initialCodePair = useState(function () { return normalizePokerCode(urlParam('poker')); });
        var initialCode = initialCodePair[0];
        var joinCodePair = useState(initialCode);
        var joinCode = joinCodePair[0], setJoinCode = joinCodePair[1];
        var inRoomPair = useState(false);
        var inRoom = inRoomPair[0], setInRoom = inRoomPair[1];
        var soloPair = useState(false);
        var solo = soloPair[0], setSolo = soloPair[1];
        var statusPair = useState('idle');
        var status = statusPair[0], setStatus = statusPair[1];
        var errorPair = useState('');
        var roomError = errorPair[0], setRoomError = errorPair[1];
        var serverStatePair = useState(null);
        var serverState = serverStatePair[0], setServerState = serverStatePair[1];
        var soloVotePair = useState(null);
        var soloVote = soloVotePair[0], setSoloVote = soloVotePair[1];
        var soloRevealedPair = useState(false);
        var soloRevealed = soloRevealedPair[0], setSoloRevealed = soloRevealedPair[1];
        var soloTopicPair = useState('');
        var soloTopic = soloTopicPair[0], setSoloTopic = soloTopicPair[1];
        var topicDraftPair = useState('');
        var topicDraft = topicDraftPair[0], setTopicDraft = topicDraftPair[1];
        var wasHostPair = useState(false);
        var wasHost = wasHostPair[0], setWasHost = wasHostPair[1];
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];
        var qrOkPair = useState(false);
        var qrOk = qrOkPair[0], setQrOk = qrOkPair[1];
        var wsRef = useRef(null);
        var leaveRef = useRef(false);
        var qrRef = useRef(null);

        function send(message) {
            var ws = wsRef.current;
            if (ws && ws.readyState === 1) {
                try { ws.send(JSON.stringify(message)); return true; } catch (e) { }
            }
            return false;
        }
        function connect(code, host) {
            var clean = normalizePokerCode(code);
            if (clean.length < 4) { setRoomError('Enter the room code from the host first.'); return; }
            setRoomError('');
            setStatus('connecting');
            setWasHost(!!host);
            leaveRef.current = false;
            try { if (wsRef.current) wsRef.current.close(); } catch (e) { }
            var relay = relayUrl().replace(/\/+$/, '');
            var ws;
            try {
                ws = new WebSocket(relay + '/?mode=poker&room=' + encodeURIComponent(clean) + (host ? '&host=1' : ''));
            } catch (e) {
                setStatus('error');
                setRoomError('Could not open a connection to the Daily relay. Check your connection, or practice solo below.');
                return;
            }
            wsRef.current = ws;
            ws.onopen = function () {
                setStatus('open');
                ws.send(JSON.stringify({ type: 'join', id: myId, name: displayNameOf(name), deckId: host ? deckId : undefined }));
            };
            ws.onmessage = function (event) {
                var message;
                try { message = JSON.parse(event.data); } catch (e) { return; }
                if (!message || typeof message !== 'object') return;
                if (message.type === 'poker_state') {
                    setServerState(message);
                    setSolo(false);
                    setInRoom(true);
                    setStatus('open');
                    setRoomError('');
                } else if (message.type === 'poker_error') {
                    setRoomError(message.message || 'Something went wrong in the poker room.');
                    if (message.fatal) setStatus('error');
                }
            };
            ws.onerror = function () { setStatus('error'); };
            ws.onclose = function () {
                if (wsRef.current && wsRef.current !== ws) return;
                if (wsRef.current === ws) wsRef.current = null;
                if (leaveRef.current) return;
                setStatus(function (prev) { return prev === 'error' ? 'error' : 'closed'; });
                setRoomError(function (prev) {
                    return prev || 'Connection to the room was lost. Reconnect to carry on estimating.';
                });
            };
        }
        function leave() {
            leaveRef.current = true;
            try { if (wsRef.current) wsRef.current.close(); } catch (e) { }
            wsRef.current = null;
            setServerState(null);
            setSoloVote(null);
            setSoloRevealed(false);
            setSoloTopic('');
            setInRoom(false);
            setSolo(false);
            setStatus('idle');
            setRoomError('');
            setWasHost(false);
        }
        function createRoom() {
            var code = generatePokerCode();
            setJoinCode(code);
            connect(code, true);
        }
        function joinRoom() { connect(joinCode, false); }
        function startSolo() {
            setRoomError('');
            setSolo(true);
            setInRoom(true);
            setServerState(null);
            setStatus('idle');
        }
        useEffect(function () {
            if (initialCode) connect(initialCode, false);
            return function () {
                leaveRef.current = true;
                try { if (wsRef.current) wsRef.current.close(); } catch (e) { }
                wsRef.current = null;
            };
        }, []);

        var isSolo = solo && inRoom;
        var isHost = isSolo || !!(serverState && serverState.hostId === myId);
        var revealed = isSolo ? soloRevealed : !!(serverState && serverState.revealed);
        var effectiveDeckId = isSolo ? deckId : (serverState ? serverState.deckId : deckId);
        var deckValues = pokerDeckValues(effectiveDeckId);
        var deckOptions = Object.keys(POKER_DECKS).map(function (id) {
            return { value: id, label: POKER_DECKS[id].label };
        });
        var participants = isSolo
            ? [{ id: myId, name: displayNameOf(name), host: true, you: true, voted: soloVote != null, vote: soloVote }]
            : (serverState ? serverState.participants.map(function (p) {
                return Object.assign({}, p, { you: p.id === myId });
            }) : []);
        var me = null;
        participants.forEach(function (p) { if (p.you) me = p; });
        var myVote = isSolo ? soloVote : (me ? me.vote : null);
        var votedCount = participants.filter(function (p) { return p.voted; }).length;
        var roomCode = isSolo ? 'SOLO' : (serverState ? serverState.code : normalizePokerCode(joinCode));
        var shareUrl = (!isSolo && serverState) ? pokerShareUrl(window.location.href, relayUrl(), roomCode) : '';
        var serverTopic = serverState ? (serverState.topic || '') : '';
        useEffect(function () { if (!solo) setTopicDraft(serverTopic); }, [serverTopic, solo]);
        useEffect(function () {
            if (!shareUrl || !qrRef.current) { setQrOk(false); return; }
            setQrOk(pokerQrDraw(qrRef.current, shareUrl));
        }, [shareUrl]);

        function pickCard(value) {
            if (revealed) return;
            var next = myVote === value ? null : value;
            if (isSolo) { setSoloVote(next); return; }
            send({ type: 'vote', value: next });
        }
        function changeName(value) {
            setName(value);
            if (value.trim() && status === 'open') send({ type: 'name', name: value });
        }
        function revealToggle() {
            if (isSolo) { setSoloRevealed(function (v) { return !v; }); return; }
            send({ type: revealed ? 'hide' : 'reveal' });
        }
        function clearEstimates() {
            if (isSolo) { setSoloVote(null); setSoloRevealed(false); return; }
            send({ type: 'clear' });
        }
        function changeDeck(next) {
            setDeckId(next);
            if (isSolo) return;
            if (isHost) send({ type: 'deck', deckId: next });
        }
        function changeTopic(value) {
            if (isSolo) { setSoloTopic(value); return; }
            setTopicDraft(value);
            if (isHost) send({ type: 'topic', topic: value });
        }
        function copyLink() {
            copyText(shareUrl || roomCode).then(function (ok) { if (ok) markCopied('Link copied'); });
        }

        var statusColor = status === 'open' ? 'var(--green)' : status === 'connecting' ? 'var(--amber)'
            : status === 'error' ? 'var(--red)' : 'var(--text3)';
        var statusText = isSolo ? 'Practice solo' : status === 'open' ? 'In room ' + roomCode
            : status === 'connecting' ? 'Connecting…' : status === 'closed' ? 'Disconnected'
            : status === 'error' ? 'Connection problem' : 'Not in a room';
        var stats = pokerVoteStats(participants.map(function (p) { return p.vote; }));

        function cornerDots() {
            return [
                { top: 7, left: 7 }, { top: 7, right: 7 }, { bottom: 7, left: 7 }, { bottom: 7, right: 7 }
            ].map(function (pos, index) {
                return h('span', {
                    key: index, 'aria-hidden': 'true',
                    style: Object.assign({
                        position: 'absolute', width: 7, height: 7, borderRadius: '50%',
                        border: '1.5px solid var(--blue)', opacity: 0.55
                    }, pos)
                });
            });
        }
        function cardFace(value) {
            if (value === 'coffee') return h(Icon, { name: 'Coffee', size: 26 });
            return h('span', null, value);
        }
        function voteCell(p) {
            if (!p.voted) return h('span', { style: { color: 'var(--text3)' } }, '—');
            if (!revealed) {
                return h('span', {
                    'aria-label': 'Vote hidden', title: 'Vote hidden until the host reveals',
                    style: {
                        display: 'inline-flex', width: 30, height: 40, borderRadius: 7, alignItems: 'center',
                        justifyContent: 'center', background: 'var(--bg4)', border: '1px solid var(--border)',
                        color: 'var(--text3)', fontSize: 13, fontWeight: 700
                    }
                }, '?');
            }
            return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700, color: 'var(--text)' } },
                p.vote === 'coffee' ? h(Icon, { name: 'Coffee', size: 17 }) : String(p.vote));
        }
        function chip(text, color, extraIcon) {
            return h('span', {
                style: {
                    display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--bg4)',
                    border: '1px solid var(--border)', borderRadius: 999, padding: '2px 9px',
                    fontSize: 10.5, fontWeight: 700, color: color || 'var(--text2)'
                }
            }, extraIcon ? h(Icon, { name: extraIcon, size: 11 }) : null, text);
        }
        function nameField(label) {
            return h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('label', { style: LABEL }, label),
                h('input', {
                    type: 'text', value: name, maxLength: 40, spellCheck: false,
                    onChange: function (e) { changeName(e.target.value); },
                    placeholder: 'Your name in the room', autocomplete: 'name',
                    style: Object.assign({}, INPUT, { flex: '1 1 180px', padding: '6px 9px' }),
                    'aria-label': 'Your name in the poker room'
                })
            );
        }

        var lobbyNode = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760, margin: '0 auto', width: '100%' } },
            h('div', { style: EC_CARD },
                h('span', { style: EC_TITLE }, 'Scrum Poker — estimate together'),
                nameField('Your name'),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('label', { style: LABEL }, 'Deck',
                        h(Select, { value: deckId, onChange: setDeckId, title: 'Card deck', options: deckOptions, style: { width: 'auto', padding: '4px 8px', marginLeft: 4 } })),
                    h('span', { style: EC_MUTED }, 'Every deck includes ? and a coffee-break card. Changing deck resets votes.'),
                    h(Btn, {
                        Icon: Icon, icon: 'Plus', primary: true, disabled: status === 'connecting',
                        onClick: createRoom, title: 'Create a room and become its host'
                    }, status === 'connecting' ? 'Creating…' : 'Create room')
                )
            ),
            h('div', { style: EC_CARD },
                h('span', { style: EC_TITLE }, 'Join a room'),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('label', { style: LABEL }, 'Room code'),
                    h('input', {
                        type: 'text', value: joinCode, maxLength: 12, spellCheck: false,
                        onChange: function (e) { setJoinCode(normalizePokerCode(e.target.value)); },
                        onKeyDown: function (e) { if (e.key === 'Enter') joinRoom(); },
                        placeholder: 'e.g. K7P2QX', style: Object.assign({}, INPUT, { width: 170, padding: '6px 9px', fontFamily: MONO, letterSpacing: '.14em', textTransform: 'uppercase' }),
                        'aria-label': 'Poker room code'
                    }),
                    h(Btn, {
                        Icon: Icon, icon: 'LogIn', primary: true, disabled: status === 'connecting',
                        onClick: joinRoom, title: 'Join the room with this code'
                    }, status === 'connecting' ? 'Joining…' : 'Join room')
                ),
                h('span', { style: EC_MUTED }, 'Ask the host for the 6-letter code, or scan the QR code they share — it opens this room for you.'),
                nameField('Your name')
            ),
            h('div', { style: EC_CARD },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h(Btn, { Icon: Icon, icon: 'Play', onClick: startSolo, title: 'Practice solo on this device' }, 'Practice solo')
                )
            )
        );

        var statChips = revealed && stats.count > 0
            ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                chip('Average ' + stats.average, 'var(--text2)'),
                chip('Min ' + stats.min, 'var(--text2)'),
                chip('Max ' + stats.max, 'var(--text2)'),
                stats.consensus ? chip('Consensus', 'var(--green)', 'Check') : null)
            : null;

        var roomNode = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 880, margin: '0 auto', width: '100%' } },
            (!isSolo && serverState && status !== 'open')
                ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                    h(Btn, {
                        Icon: Icon, icon: 'RefreshCw', primary: true,
                        onClick: function () { connect(roomCode, wasHost); }, title: 'Reconnect to this room'
                    }, 'Reconnect'))
                : null,
            h('div', { style: EC_CARD },
                h('div', { style: { display: 'flex', gap: 14, flexWrap: 'wrap' } },
                    h('div', { style: { flex: '1 1 260px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 } },
                        h('span', { style: EC_TITLE }, isSolo ? 'Practice mode' : 'Room'),
                        h('span', { style: { fontFamily: MONO, fontSize: 26, fontWeight: 700, letterSpacing: '.12em', color: 'var(--text)' } }, roomCode),
                        isSolo
                            ? h('span', { style: EC_MUTED }, 'This board lives only on this device. Create a live room when your team is here and Daily will show a share link and QR code.')
                            : h('div', { style: Object.assign({}, EC_VALUE, { fontSize: 11 }) }, shareUrl),
                        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                            isSolo
                                ? h(Btn, { Icon: Icon, icon: 'Plus', primary: true, onClick: createRoom, title: 'Create a live room' }, 'Create a live room')
                                : h(Btn, { Icon: Icon, icon: 'Copy', onClick: copyLink, title: 'Copy the room invite link' }, copied || 'Copy link'),
                            (!isSolo && typeof navigator !== 'undefined' && navigator.share)
                                ? h(Btn, {
                                    Icon: Icon, icon: 'Share2', title: 'Share the room invite link',
                                    onClick: function () {
                                        navigator.share({ title: 'Scrum Poker room ' + roomCode, url: shareUrl })
                                            .catch(function () { });
                                    }
                                }, 'Share')
                                : null
                        ),
                        isSolo ? null : h('span', { style: EC_MUTED }, 'Anyone with this link or QR code can join and vote. Estimates stay hidden until the host reveals them.'),
                        nameField('Your name')
                    ),
                    isSolo ? null
                        : h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 } },
                            h('div', { style: { background: '#ffffff', borderRadius: 12, padding: 8, lineHeight: 0 } },
                                h('canvas', {
                                    ref: qrRef, width: 168, height: 168,
                                    style: { width: 168, height: 168 },
                                    'aria-label': 'QR code to join this poker room', title: shareUrl || undefined
                                })),
                            h('span', { style: { fontSize: 10, color: 'var(--text3)' } }, qrOk ? 'Scan to join' : 'Use the copy link')
                        )
                )
            ),
            h('div', { style: EC_CARD },
                h('span', { style: EC_TITLE }, 'Story / task being estimated'),
                isHost
                    ? h('input', {
                        type: 'text', value: isSolo ? soloTopic : topicDraft, maxLength: 200, spellCheck: false,
                        onChange: function (e) { changeTopic(e.target.value); },
                        placeholder: 'The ticket or story you are discussing (optional)',
                        style: Object.assign({}, INPUT, { width: '100%', boxSizing: 'border-box', padding: '7px 10px' }),
                        'aria-label': 'Story or task being estimated'
                    })
                    : h('span', { style: { fontSize: 12.5, color: 'var(--text2)' } },
                        serverTopic || 'The host has not set a story yet.')
            ),
            h('div', { style: EC_CARD },
                h('span', { style: EC_TITLE }, 'Pick your estimate'),
                h('span', { style: EC_MUTED }, 'Each team member should estimate the complexity of the task (user story) to be completed. Tap your card again to change or clear it.'),
                h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(74px, 1fr))', gap: 10 } },
                    deckValues.map(function (value) {
                        var selected = myVote === value;
                        return h('button', {
                            key: value, type: 'button', disabled: revealed,
                            onClick: function () { pickCard(value); },
                            'aria-pressed': selected,
                            'aria-label': value === 'coffee' ? 'Coffee break — need a break or too big to estimate' : 'Estimate ' + value,
                            title: value === 'coffee' ? 'Coffee break' : 'Estimate ' + value,
                            style: {
                                position: 'relative', aspectRatio: '3 / 4', minHeight: 88, borderRadius: 12,
                                cursor: revealed ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: 22, fontWeight: 700,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                border: '1px solid ' + (selected ? 'var(--blue)' : 'var(--border)'),
                                background: selected ? 'var(--blue-dim)' : 'var(--bg3)',
                                color: selected ? 'var(--blue)' : 'var(--text2)',
                                transform: selected ? 'translateY(-4px)' : 'none',
                                transition: 'transform .12s, border-color .12s, background .12s',
                                opacity: revealed && !selected ? 0.6 : 1
                            }
                        }, cornerDots(), cardFace(value));
                    })
                ),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('label', { style: LABEL }, 'Deck',
                        h(Select, {
                            value: effectiveDeckId, onChange: changeDeck, disabled: !isHost,
                            title: isHost ? 'Card deck (changing it resets votes)' : 'Card deck',
                            options: deckOptions, style: { width: 'auto', padding: '4px 8px', marginLeft: 4 }
                        })),
                    isHost ? null : h('span', { style: EC_MUTED }, 'Only the host can change the deck, reveal, or delete estimates.')
                )
            ),
            h('div', { style: EC_CARD },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
                        h('span', { style: EC_TITLE }, 'Reveal the cards'),
                        h('span', { style: EC_MUTED },
                            revealed ? 'Estimates are visible — talk through the spread, then delete to re-vote.'
                                : 'Once everyone has submitted their effort estimates, the host reveals the cards.')
                    ),
                    h('span', { style: { marginLeft: 'auto', display: 'inline-flex', gap: 6, flexWrap: 'wrap' } },
                        isHost
                            ? [
                                h(Btn, {
                                    key: 'reveal', Icon: Icon, icon: revealed ? 'EyeOff' : 'Eye', primary: !revealed,
                                    disabled: !revealed && votedCount === 0,
                                    onClick: revealToggle, title: revealed ? 'Hide the estimates again' : 'Reveal every estimate'
                                }, revealed ? 'Hide' : 'Show'),
                                h(Btn, {
                                    key: 'clear', Icon: Icon, icon: 'Trash2',
                                    disabled: votedCount === 0 && !revealed,
                                    onClick: clearEstimates, title: 'Delete all estimates and start a new round'
                                }, 'Delete estimates')
                            ]
                            : chip(votedCount + ' of ' + participants.length + ' voted', 'var(--text2)')
                    )
                ),
                statChips,
                (revealed && stats.count === 0 && votedCount > 0)
                    ? h('span', { style: EC_MUTED }, 'No numeric estimates to average — only ? / coffee cards this round.')
                    : null
            ),
            h('div', { style: EC_CARD },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 10, paddingBottom: 8, borderBottom: '1px solid var(--border)' } },
                    h('span', { style: EC_TITLE }, 'Name'),
                    h('span', { style: EC_TITLE }, 'Story Points')
                ),
                participants.map(function (p, index) {
                    return h('div', {
                        key: p.id,
                        style: {
                            display: 'flex', alignItems: 'center', gap: 10, padding: '8px 2px',
                            borderBottom: index === participants.length - 1 ? 'none' : '1px solid var(--border)'
                        }
                    },
                        h('span', {
                            'aria-hidden': 'true',
                            style: {
                                width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'inline-flex',
                                alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700,
                                background: 'var(--blue-dim)', color: 'var(--blue)'
                            }
                        }, String(p.name || '?').trim().charAt(0).toUpperCase() || '?'),
                        h('div', { style: { flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                            h('span', { style: { fontSize: 13, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.name),
                            p.you ? chip('You', 'var(--blue)') : null,
                            p.host ? chip('Host', 'var(--amber)', 'Crown') : null
                        ),
                        voteCell(p)
                    );
                })
            )
        );

        return h(Panel, {
            title: 'Scrum Poker', icon: 'Layers', onClose: onClose,
            initW: 1000, initH: 680, storageKey: 'scrumpoker'
        },
            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
            h('div', { style: TOOLBAR },
                h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--text2)' } },
                    h('span', {
                        'aria-hidden': 'true',
                        style: { width: 8, height: 8, borderRadius: '50%', background: statusColor, flexShrink: 0 }
                    }),
                    statusText),
                inRoom ? h(Btn, { Icon: Icon, icon: 'LogOut', onClick: leave, title: 'Leave the room' }, 'Leave') : null,
                h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } },
                    participants.length
                        ? participants.length + (participants.length === 1 ? ' person' : ' people') + ' · ' + votedCount + ' voted'
                        : 'Fibonacci story-point estimation')
            ),
            h('div', {
                style: {
                    flex: 1, minHeight: 0, overflow: 'auto', padding: 12,
                    display: 'flex', flexDirection: 'column', gap: 12
                }
            },
                roomError ? h(ErrorNote, null, roomError) : null,
                inRoom ? roomNode : lobbyNode
            )
            )
        );
    }

    function DeveloperToolkit(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var useState = window.React.useState;
        var useEffect = window.React.useEffect;
        var useMemo = window.React.useMemo;
        var mobile = useCompact();
        var copiedPair = useCopiedFlag();
        var copied = copiedPair[0], markCopied = copiedPair[1];

        var activePair = useDraft('daily_dtk_tool', 'codegen');
        var active = activePair[0], setActive = activePair[1];
        window.React.useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'devtoolkit') return;
                if (DTK_TABS.some(function (t) { return t.id === detail.tab; })) setActive(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);

        /* codegen */
        var codeInputPair = useDraft('daily_dtk_code_input', '');
        var codeInput = codeInputPair[0], setCodeInput = codeInputPair[1];
        var codeLangPair = useDraft('daily_dtk_code_lang', 'typescript');
        var codeLang = codeLangPair[0], setCodeLang = codeLangPair[1];
        var codeNamePair = useDraft('daily_dtk_code_name', 'Root');
        var codeName = codeNamePair[0], setCodeName = codeNamePair[1];
        var codeResult = useMemo(function () {
            if (!codeInput.trim()) return { output: '', error: '' };
            try { return { output: generateCodeFromJson(dtkParseJson(codeInput), codeLang, codeName), error: '' }; }
            catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [codeInput, codeLang, codeName]);

        /* convert */
        var convTextPair = useDraft('daily_dtk_conv_text', '');
        var convText = convTextPair[0], setConvText = convTextPair[1];
        var convModePair = useDraft('daily_dtk_conv_mode', 'csv-json');
        var convMode = convModePair[0], setConvMode = convModePair[1];
        var convTablePair = useDraft('daily_dtk_conv_table', 'records');
        var convTable = convTablePair[0], setConvTable = convTablePair[1];
        var convResult = useMemo(function () {
            if (!convText.trim()) return { output: '', error: '' };
            try {
                var output = '';
                if (convMode === 'csv-json') {
                    var rows = csvToRows(convText).map(function (r) {
                        var o = {};
                        Object.keys(r).forEach(function (k) { o[k] = coerceCell(r[k]); });
                        return o;
                    });
                    output = JSON.stringify(rows, null, 2);
                } else if (convMode === 'json-csv') {
                    var parsed = dtkParseJson(convText);
                    var list = Array.isArray(parsed) ? parsed : [parsed];
                    var keys = [];
                    list.forEach(function (r) { if (dtkIsPlainObject(r)) Object.keys(r).forEach(function (k) { if (keys.indexOf(k) === -1) keys.push(k); }); });
                    output = rowsToCsv(list, keys);
                } else if (convMode === 'json-sql') {
                    var parsed2 = dtkParseJson(convText);
                    var list2 = Array.isArray(parsed2) ? parsed2 : [parsed2];
                    output = rowsToSqlInserts(list2, convTable, 'postgres');
                } else if (convMode === 'json-md') {
                    var parsed3 = dtkParseJson(convText);
                    output = rowsToMarkdownTable(Array.isArray(parsed3) ? parsed3 : [parsed3]);
                } else if (convMode === 'toml-json') {
                    output = JSON.stringify(parseTomlSubset(convText), null, 2);
                } else if (convMode === 'json-toml') {
                    output = rowsToToml(dtkParseJson(convText));
                }
                return { output: output, error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [convText, convMode, convTable]);

        /* schema */
        var schemaTextPair = useDraft('daily_dtk_schema_text', '');
        var schemaText = schemaTextPair[0], setSchemaText = schemaTextPair[1];
        var schemaDocTextPair = useDraft('daily_dtk_schema_doc', '');
        var schemaDocText = schemaDocTextPair[0], setSchemaDocText = schemaDocTextPair[1];
        var docTitlePair = useDraft('daily_dtk_schema_title', 'API Schema');
        var docTitle = docTitlePair[0], setDocTitle = docTitlePair[1];
        var schemaResult = useMemo(function () {
            if (!schemaText.trim() || !schemaDocText.trim()) return { output: '', error: '' };
            try {
                var schema = dtkParseJson(schemaText);
                var doc = dtkParseJson(schemaDocText);
                var check = validateJsonAgainstSchema(doc, schema, schema);
                if (check.valid) return { output: '✅ Valid against schema.\n\n' + JSON.stringify(doc, null, 2), error: '' };
                return { output: '', error: '❌ Validation failed:\n' + check.errors.join('\n') };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [schemaText, schemaDocText]);
        var schemaDocs = useMemo(function () {
            if (!schemaText.trim()) return { output: '', error: '' };
            try { return { output: schemaToMarkdown(dtkParseJson(schemaText), docTitle), error: '' }; }
            catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [schemaText, docTitle]);

        /* cron */
        var cronTextPair = useDraft('daily_dtk_cron', '0 9 * * 1-5');
        var cronText = cronTextPair[0], setCronText = cronTextPair[1];
        var cronResult = useMemo(function () {
            if (!cronText.trim()) return { output: '', error: '' };
            try {
                var parsedCron = parseCronExpression(cronText);
                var lines = [describeCron(parsedCron), '', 'Next runs:'];
                cronNextRuns(parsedCron, 10).forEach(function (d, idx) {
                    lines.push((idx + 1) + '. ' + d.toLocaleString());
                });
                return { output: lines.join('\n'), error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [cronText]);

        /* security: JWT / HMAC / TOTP */
        var jwtPayloadPair = useDraft('daily_dtk_jwt_payload', '');
        var jwtPayload = jwtPayloadPair[0], setJwtPayload = jwtPayloadPair[1];
        var jwtSecretPair = useDraft('daily_dtk_jwt_secret', '');
        var jwtSecret = jwtSecretPair[0], setJwtSecret = jwtSecretPair[1];
        var jwtAlgPair = useState('HS256');
        var jwtAlg = jwtAlgPair[0], setJwtAlg = jwtAlgPair[1];
        var jwtResult = useMemo(function () {
            if (!jwtPayload.trim()) return { output: '', error: '' };
            try {
                var payload = dtkParseJson(jwtPayload);
                var token = buildJwt({ alg: jwtAlg, typ: 'JWT' }, payload, jwtSecret, jwtAlg);
                return { output: token, error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [jwtPayload, jwtSecret, jwtAlg]);
        var hmacKeyPair = useDraft('daily_dtk_hmac_key', '');
        var hmacKey = hmacKeyPair[0], setHmacKey = hmacKeyPair[1];
        var hmacMsgPair = useDraft('daily_dtk_hmac_msg', '');
        var hmacMsg = hmacMsgPair[0], setHmacMsg = hmacMsgPair[1];
        var hmacAlgPair = useState('SHA-256');
        var hmacAlg = hmacAlgPair[0], setHmacAlg = hmacAlgPair[1];
        var hmacResult = useMemo(function () {
            if (!hmacMsg) return { output: '', error: '' };
            try { return { output: hmacHex(hmacAlg, hmacKey, hmacMsg), error: '' }; }
            catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [hmacKey, hmacMsg, hmacAlg]);
        var totpSecretPair = useDraft('daily_dtk_totp_secret', '');
        var totpSecret = totpSecretPair[0], setTotpSecret = totpSecretPair[1];
        var [totpNow, setTotpNow] = useState(Date.now());
        useEffect(function () {
            var t = setInterval(function () { setTotpNow(Date.now()); }, 1000);
            return function () { clearInterval(t); };
        }, []);
        var totpResult = useMemo(function () {
            if (!totpSecret.trim()) return { code: '—', remaining: 30 };
            try {
                var remaining = 30 - (Math.floor(totpNow / 1000) % 30);
                return { code: totpCode(totpSecret, totpNow, 6, 30), remaining: remaining };
            } catch (e) { return { code: '—', remaining: 30 }; }
        }, [totpSecret, totpNow]);

        /* jsonpath */
        var jpJsonPair = useDraft('daily_dtk_jp_json', '');
        var jpJson = jpJsonPair[0], setJpJson = jpJsonPair[1];
        var jpQueryPair = useDraft('daily_dtk_jp_query', '$.store.book[*].author');
        var jpQuery = jpQueryPair[0], setJpQuery = jpQueryPair[1];
        var jpResult = useMemo(function () {
            if (!jpJson.trim() || !jpQuery.trim()) return { output: '', error: '' };
            try {
                var parsed = dtkParseJson(jpJson);
                var matches = queryJsonPath(parsed, jpQuery);
                return { output: JSON.stringify(matches, null, 2) + '\n\n(' + matches.length + ' match' + (matches.length === 1 ? '' : 'es') + ')', error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [jpJson, jpQuery]);

        /* hash file */
        var hashInfoPair = useState(null);
        var hashInfo = hashInfoPair[0], setHashInfo = hashInfoPair[1];
        var hashTextPair = useDraft('daily_dtk_hash_text', '');
        var hashText = hashTextPair[0], setHashText = hashTextPair[1];
        var hashTextResult = useMemo(function () {
            if (!hashText) return null;
            var hashes = hashFileBytes(utf8ToBytes(hashText));
            return hashes;
        }, [hashText]);

        /* env */
        var envTextPair = useDraft('daily_dtk_env_text', '');
        var envText = envTextPair[0], setEnvText = envTextPair[1];
        var envEntries = useMemo(function () { return parseEnvText(envText); }, [envText]);
        var envJson = useMemo(function () { return JSON.stringify(envEntriesToJson(envEntries), null, 2); }, [envEntries]);
        var envExample = useMemo(function () { return envEntriesToExample(envEntries); }, [envEntries]);

        /* realtime */
        var rtUrlPair = useDraft('daily_dtk_rt_url', 'wss://echo.websocket.events');
        var rtUrl = rtUrlPair[0], setRtUrl = rtUrlPair[1];
        var rtLogPair = useState([]);
        var rtLog = rtLogPair[0], setRtLog = rtLogPair[1];
        var rtMsgPair = useState('');
        var rtMsg = rtMsgPair[0], setRtMsg = rtMsgPair[1];
        var rtStatusPair = useState('idle');
        var rtStatus = rtStatusPair[0], setRtStatus = rtStatusPair[1];
        var rtConnRef = window.React.useRef(null);
        function rtPush(text) {
            setRtLog(function (prev) { return prev.concat([{ at: new Date().toLocaleTimeString(), text: text }]).slice(-120); });
        }
        function rtConnect() {
            try {
                if (rtConnRef.current) { try { rtConnRef.current.close(); } catch (e) { } }
                var ws = new WebSocket(rtUrl);
                rtConnRef.current = ws;
                setRtStatus('connecting');
                rtPush('Connecting to ' + rtUrl + ' …');
                ws.onopen = function () { setRtStatus('open'); rtPush('Connected'); };
                ws.onmessage = function (ev) { rtPush('← ' + String(ev.data).slice(0, 500)); };
                ws.onerror = function () { setRtStatus('error'); rtPush('Error connecting'); };
                ws.onclose = function () { setRtStatus('closed'); rtPush('Closed'); };
            } catch (e) { rtPush('Error: ' + errorMessage(e)); setRtStatus('error'); }
        }
        function rtDisconnect() {
            try { if (rtConnRef.current) rtConnRef.current.close(); } catch (e) { }
            setRtStatus('closed');
        }
        function rtSend() {
            var ws = rtConnRef.current;
            if (!ws || ws.readyState !== 1) { rtPush('Not connected'); return; }
            ws.send(rtMsg);
            rtPush('→ ' + rtMsg);
            setRtMsg('');
        }
        useEffect(function () { return function () { try { if (rtConnRef.current) rtConnRef.current.close(); } catch (e) { } }; }, []);

        /* mock */
        var mockRoutesPair = useDraft('daily_dtk_mock_routes', '');
        var mockRoutesText = mockRoutesPair[0], setMockRoutesText = mockRoutesPair[1];
        var mockFormatPair = useState('express');
        var mockFormat = mockFormatPair[0], setMockFormat = mockFormatPair[1];
        var mockResult = useMemo(function () {
            if (!mockRoutesText.trim()) return { output: '', error: '' };
            try {
                var routes = dtkParseJson(mockRoutesText);
                if (!Array.isArray(routes)) throw new Error('Routes must be a JSON array.');
                return { output: generateMockServerCode(routes, mockFormat), error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [mockRoutesText, mockFormat]);

        /* har */
        var harTextPair = useDraft('daily_dtk_har_text', '');
        var harText = harTextPair[0], setHarText = harTextPair[1];
        var harResult = useMemo(function () {
            if (!harText.trim()) return { output: '', error: '' };
            try {
                var entries = parseHarEntries(dtkParseJson(harText));
                if (!entries.length) return { output: 'No entries found in this HAR file.', error: '' };
                var lines = [entries.length + ' request(s)', ''];
                entries.forEach(function (e, idx) {
                    lines.push((idx + 1) + '. ' + e.method + ' ' + e.url);
                    lines.push('   → ' + e.status + ' ' + e.statusText + ' · ' + e.mime + ' · ' + e.size + ' B · ' + e.timeMs + ' ms');
                });
                return { output: lines.join('\n'), error: '' };
            } catch (e) { return { output: '', error: errorMessage(e) }; }
        }, [harText]);

        /* utils */
        var cidrTextPair = useDraft('daily_dtk_cidr', '192.168.1.0/24');
        var cidrText = cidrTextPair[0], setCidrText = cidrTextPair[1];
        var cidrInfo = useMemo(function () {
            if (!cidrText.trim()) return null;
            try { return { info: parseCidr(cidrText), error: '' }; } catch (e) { return { info: null, error: errorMessage(e) }; }
        }, [cidrText]);
        var semverTextPair = useDraft('daily_dtk_semver', '1.2.3');
        var semverText = semverTextPair[0], setSemverText = semverTextPair[1];
        var semverResult = useMemo(function () {
            if (!semverText.trim()) return null;
            try {
                var v = parseSemVer(semverText);
                return {
                    parsed: 'major ' + v.major + ' · minor ' + v.minor + ' · patch ' + v.patch + (v.prerelease ? ' · prerelease ' + v.prerelease : ''),
                    major: bumpSemVer(semverText, 'major'),
                    minor: bumpSemVer(semverText, 'minor'),
                    patch: bumpSemVer(semverText, 'patch'),
                    error: ''
                };
            } catch (e) { return { parsed: '', major: '', minor: '', patch: '', error: errorMessage(e) }; }
        }, [semverText]);
        var numTextPair = useDraft('daily_dtk_num', '255');
        var numText = numTextPair[0], setNumText = numTextPair[1];
        var numResult = useMemo(function () {
            var n = parseInt(numText, 10);
            var valid = numText.trim() !== '' && isFinite(n);
            return valid ? {
                dec: String(n),
                hex: '0x' + n.toString(16).toUpperCase(),
                oct: '0o' + n.toString(8),
                bin: '0b' + n.toString(2)
            } : null;
        }, [numText]);

        function copyOut(text, label) {
            copyText(text).then(function (ok) { if (ok) markCopied(label || 'Copied'); });
        }
        function twoPane(leftTitle, leftNode, rightTitle, result, rightMeta, highlightLang) {
            /* Single stacked column (input on top, output below) — keeps one clear
               reading line on every screen size and matches the other Daily tools. */
            return h('div', {
                className: 'panel-body',
                style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }
            },
                h(Pane, { title: leftTitle, border: true, vertical: true, flex: '0 0 42%' }, leftNode),
                h(Pane, { title: rightTitle, meta: rightMeta || '', border: false },
                    result && result.error
                        ? h(ErrorNote, null, result.error)
                        : result && result.output
                            ? h('pre', { style: PRE, tabIndex: 0, className: highlightLang ? 'daily-code' : undefined }, highlightedText(result.output, highlightLang))
                            : h(EmptyHint, null, h(Icon, { name: 'Braces', size: 22 }), h('span', null, 'Output appears here.'))
                )
            );
        }
        function taInput(value, setValue, placeholder, ariaLabel, rows) {
            return h('textarea', {
                value: value,
                onChange: function (e) { setValue(e.target.value); },
                placeholder: placeholder,
                spellCheck: false,
                style: TEXTAREA,
                rows: rows || undefined,
                'aria-label': ariaLabel
            });
        }

        function renderCodegen() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Language',
                        h(Select, { value: codeLang, onChange: setCodeLang, title: 'Target language', options: DTK_CODE_LANGUAGES, style: { width: 'auto', padding: '4px 8px' } })),
                    h('label', { style: LABEL }, 'Root name',
                        h('input', { type: 'text', value: codeName, onChange: function (e) { setCodeName(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 130, padding: '4px 8px', fontFamily: MONO }), 'aria-label': 'Root type name' })),
                    h(Btn, { Icon: Icon, icon: 'Sparkles', onClick: function () { setCodeInput(DTK_CODE_EXAMPLE); }, title: 'Load sample JSON' }, 'Sample'),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !codeResult.output, onClick: function () { copyOut(codeResult.output); }, title: 'Copy generated code' }, copied || 'Copy'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } }, 'JSON → types, classes & SQL tables')
                ),
                twoPane('JSON input', taInput(codeInput, setCodeInput, 'Paste JSON…', 'JSON input for code generation'), 'Generated code', codeResult, codeResult.output ? formatBytes(byteLength(codeResult.output)) : '', codeLang)
            );
        }
        function renderConvert() {
            var modes = [
                { v: 'csv-json', l: 'CSV → JSON' }, { v: 'json-csv', l: 'JSON → CSV' },
                { v: 'json-sql', l: 'JSON → SQL INSERT' }, { v: 'json-md', l: 'JSON → Markdown table' },
                { v: 'toml-json', l: 'TOML → JSON' }, { v: 'json-toml', l: 'JSON → TOML' }
            ];
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Convert',
                        h(Select, { value: convMode, onChange: setConvMode, title: 'Conversion direction', options: modes.map(function (m) { return { value: m.v, label: m.l }; }), style: { width: 'auto', padding: '4px 8px' } })),
                    (convMode === 'json-sql' ? h('label', { style: LABEL }, 'Table',
                        h('input', { type: 'text', value: convTable, onChange: function (e) { setConvTable(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 120, padding: '4px 8px', fontFamily: MONO }), 'aria-label': 'SQL table name' })) : null),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !convResult.output, onClick: function () { copyOut(convResult.output); }, title: 'Copy converted output' }, copied || 'Copy')
                ),
                twoPane('Input', taInput(convText, setConvText, 'Paste CSV, JSON, or TOML…', 'Conversion input'), 'Output', convResult, convResult.output ? formatBytes(byteLength(convResult.output)) : '', ({ 'csv-json': 'json', 'json-sql': 'sql', 'json-md': 'markdown', 'toml-json': 'json', 'json-toml': 'toml' })[convMode] || '')
            );
        }
        function renderSchema() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Doc title',
                        h('input', { type: 'text', value: docTitle, onChange: function (e) { setDocTitle(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 150, padding: '4px 8px' }), 'aria-label': 'Documentation title' })),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !schemaDocs.output, onClick: function () { copyOut(schemaDocs.output, 'Docs copied'); }, title: 'Copy Markdown documentation' }, copied || 'Copy docs'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11, color: 'var(--text3)' } }, 'Schema on top, document below it to validate')
                ),
                h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                    h(Pane, { title: 'Schema', border: true, vertical: true, flex: '0 0 42%' },
                        h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                                h('textarea', { value: schemaText, onChange: function (e) { setSchemaText(e.target.value); }, placeholder: 'Paste JSON Schema…', spellCheck: false, style: TEXTAREA, 'aria-label': 'JSON Schema' })),
                            h('div', { style: { borderTop: '1px solid var(--border)', flex: '0 0 42%', display: 'flex', flexDirection: 'column', minHeight: 0 } },
                                h('div', { style: PANE_HDR }, h('span', { style: { color: 'var(--text2)', fontWeight: 600 } }, 'Document to validate')),
                                h('textarea', { value: schemaDocText, onChange: function (e) { setSchemaDocText(e.target.value); }, placeholder: 'Paste a JSON document to validate…', spellCheck: false, style: TEXTAREA, 'aria-label': 'Document to validate' })))
                    ),
                    h(Pane, { title: 'Documentation', meta: schemaResult.error ? 'validation failed' : (schemaResult.output ? 'validated ✓' : ''), border: false },
                        schemaResult.error
                            ? h('div', { style: { flex: 1, overflow: 'auto', padding: 12 } },
                                h(ErrorNote, null, schemaResult.error),
                                schemaDocs.error ? h(ErrorNote, null, schemaDocs.error) : null,
                                schemaDocs.output ? h('pre', { style: PRE, tabIndex: 0 }, schemaDocs.output) : null)
                            : schemaDocs.output
                                ? h('pre', { style: PRE, tabIndex: 0 }, schemaDocs.output +
                                    (schemaResult.output ? '\n\n' + schemaResult.output : ''))
                                : h(EmptyHint, null, h(Icon, { name: 'FileJson2', size: 22 }), h('span', null, 'Schema documentation appears here.'))
                    )
                )
            );
        }
        function renderCron() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Cron expression',
                        h('input', { type: 'text', value: cronText, onChange: function (e) { setCronText(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 220, padding: '5px 9px', fontFamily: MONO }), 'aria-label': 'Cron expression' })),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !cronResult.output, onClick: function () { copyOut(cronResult.output); }, title: 'Copy explanation and next runs' }, copied || 'Copy'),
                    h('span', { style: { fontSize: 11, color: 'var(--text3)' } }, 'minute hour day month weekday · e.g. 0 9 * * 1-5')
                ),
                h('div', { style: { flex: 1, overflow: 'auto', padding: 14 } },
                    cronResult.error
                        ? h(ErrorNote, null, cronResult.error)
                        : cronResult.output
                            ? h('pre', { style: Object.assign({}, PRE, { flex: 'none', borderRadius: 10, border: '1px solid var(--border)' }), tabIndex: 0 }, cronResult.output)
                            : h(EmptyHint, null, h(Icon, { name: 'Clock', size: 22 }), h('span', null, 'Explain a cron expression and preview its next runs.'))
                )
            );
        }
        function renderSecurity() {
            return h('div', { style: { flex: 1, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'JWT builder (HS256)'),
                    h('textarea', { value: jwtPayload, onChange: function (e) { setJwtPayload(e.target.value); }, placeholder: '{"sub":"123","name":"Ada"}', spellCheck: false, rows: 3, style: Object.assign({}, EC_VALUE, { width: '100%', boxSizing: 'border-box' }), 'aria-label': 'JWT payload JSON' }),
                    h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                        h(Select, { value: jwtAlg, onChange: setJwtAlg, title: 'Signing algorithm', options: [{ value: 'HS256', label: 'HS256' }], style: { width: 'auto', padding: '4px 8px' } }),
                        h('input', { type: 'text', value: jwtSecret, onChange: function (e) { setJwtSecret(e.target.value); }, placeholder: 'Secret (optional)', spellCheck: false, style: Object.assign({}, INPUT, { flex: '1 1 200px', padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'JWT signing secret' }),
                        jwtResult.output ? h(Btn, { Icon: Icon, icon: 'Copy', onClick: function () { copyOut(jwtResult.output, 'Token copied'); }, title: 'Copy token' }, copied || 'Copy token') : null
                    ),
                    jwtResult.error ? h(ErrorNote, null, jwtResult.error) : jwtResult.output ? h('code', { style: EC_VALUE, tabIndex: 0 }, jwtResult.output) : h('span', { style: EC_MUTED }, 'Paste a payload object to build a signed token.')
                ),
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'HMAC'),
                    h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                        h(Select, { value: hmacAlg, onChange: setHmacAlg, title: 'HMAC algorithm', options: [{ value: 'SHA-256', label: 'SHA-256' }, { value: 'SHA-1', label: 'SHA-1' }, { value: 'MD5', label: 'MD5' }], style: { width: 'auto', padding: '4px 8px' } }),
                        h('input', { type: 'text', value: hmacKey, onChange: function (e) { setHmacKey(e.target.value); }, placeholder: 'Key', spellCheck: false, style: Object.assign({}, INPUT, { flex: '1 1 160px', padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'HMAC key' }),
                        h('input', { type: 'text', value: hmacMsg, onChange: function (e) { setHmacMsg(e.target.value); }, placeholder: 'Message', spellCheck: false, style: Object.assign({}, INPUT, { flex: '1 1 200px', padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'HMAC message' })
                    ),
                    hmacResult.error ? h(ErrorNote, null, hmacResult.error) : hmacResult.output ? h('code', { style: EC_VALUE, tabIndex: 0 }, hmacResult.output) : h('span', { style: EC_MUTED }, 'Compute an HMAC hex digest.')
                ),
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'TOTP authenticator'),
                    h('input', { type: 'text', value: totpSecret, onChange: function (e) { setTotpSecret(e.target.value); }, placeholder: 'Base32 secret, e.g. JBSWY3DPEHPK3PXP', spellCheck: false, style: Object.assign({}, INPUT, { width: '100%', boxSizing: 'border-box', padding: '7px 10px', fontFamily: MONO }), 'aria-label': 'TOTP secret' }),
                    h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 12 } },
                        h('span', { style: { fontSize: 26, fontFamily: MONO, letterSpacing: '.08em' } }, totpResult.code),
                        h('span', { style: EC_MUTED }, 'Refreshes in ' + totpResult.remaining + 's')
                    )
                )
            );
        }
        function renderJsonPath() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'JSONPath',
                        h('input', { type: 'text', value: jpQuery, onChange: function (e) { setJpQuery(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 260, padding: '5px 9px', fontFamily: MONO }), 'aria-label': 'JSONPath query', placeholder: '$.store.book[*].author' })),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !jpResult.output, onClick: function () { copyOut(jpResult.output); }, title: 'Copy matches' }, copied || 'Copy matches')
                ),
                twoPane('JSON document', taInput(jpJson, setJpJson, 'Paste JSON…', 'JSON document for JSONPath'), 'Matches', jpResult, '', 'json')
            );
        }
        function renderHashFile() {
            return h('div', { style: { flex: 1, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'Hash a file'),
                    h('input', {
                        type: 'file', 'aria-label': 'Choose a file to hash',
                        onChange: function (e) {
                            var file = e.target.files && e.target.files[0];
                            if (!file) return;
                            var reader = new FileReader();
                            reader.onload = function () {
                                try {
                                    var bytes = Array.from(new Uint8Array(reader.result));
                                    setHashInfo({ name: file.name, size: file.size, hashes: hashFileBytes(bytes) });
                                } catch (err) {
                                    setHashInfo({ name: file.name, size: file.size, hashes: null, error: errorMessage(err) });
                                }
                            };
                            reader.onerror = function () {
                                setHashInfo({ name: file.name, size: file.size, hashes: null, error: 'Could not read this file.' });
                            };
                            reader.readAsArrayBuffer(file);
                        }
                    }),
                    hashInfo && hashInfo.error ? h(ErrorNote, null, hashInfo.error) : hashInfo && hashInfo.hashes ? h('div', null,
                        h('div', { style: EC_MUTED }, hashInfo.name + ' · ' + formatBytes(hashInfo.size)),
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block', marginTop: 8 }) }, 'MD5    ' + hashInfo.hashes.md5),
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block', marginTop: 6 }) }, 'SHA-1  ' + hashInfo.hashes.sha1),
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block', marginTop: 6 }) }, 'SHA-256 ' + hashInfo.hashes.sha256)
                    ) : !hashInfo ? h('span', { style: EC_MUTED }, 'Choose a file — hashes are computed locally.') : null
                ),
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'Hash text'),
                    h('textarea', { value: hashText, onChange: function (e) { setHashText(e.target.value); }, placeholder: 'Type or paste text…', spellCheck: false, rows: 3, style: Object.assign({}, EC_VALUE, { width: '100%', boxSizing: 'border-box' }), 'aria-label': 'Text to hash' }),
                    hashTextResult ? h('div', null,
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block' }) }, 'MD5    ' + hashTextResult.md5),
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block', marginTop: 6 }) }, 'SHA-1  ' + hashTextResult.sha1),
                        h('code', { style: Object.assign({}, EC_VALUE, { display: 'block', marginTop: 6 }) }, 'SHA-256 ' + hashTextResult.sha256)
                    ) : null
                )
            );
        }
        function renderEnv() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('span', { style: LABEL }, envEntries.length + ' variable' + (envEntries.length === 1 ? '' : 's') + (envEntries.some(function (e) { return e.duplicate; }) ? ' · duplicates found' : '')),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !envEntries.length, onClick: function () { copyOut(envJson, 'JSON copied'); }, title: 'Copy .env as JSON' }, copied || 'Copy JSON'),
                    h(Btn, { Icon: Icon, icon: 'Download', disabled: !envEntries.length, onClick: function () { downloadText(envExample, '.env.example', 'text/plain'); }, title: 'Download .env.example (values blanked)' }, '.env.example')
                ),
                twoPane('.env input', taInput(envText, setEnvText, 'DATABASE_URL=postgres://…\nAPI_KEY=secret\n# comment\n', '.env file contents'), 'Parsed (values redacted)', { output: envEntries.length ? envEntries.map(function (e) { return e.key + '=' + (e.value ? '••••••' : ''); }).join('\n') : '', error: '' }, '')
            );
        }
        function renderRealtime() {
            var statusColor = rtStatus === 'open' ? 'var(--green)' : rtStatus === 'connecting' ? 'var(--amber)' : rtStatus === 'error' ? 'var(--red)' : 'var(--text3)';
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Endpoint',
                        h('input', { type: 'text', value: rtUrl, onChange: function (e) { setRtUrl(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 260, padding: '5px 9px', fontFamily: MONO }), 'aria-label': 'WebSocket URL' })),
                    h(Btn, { Icon: Icon, icon: 'Radio', primary: true, onClick: rtConnect, title: 'Connect WebSocket' }, 'Connect'),
                    h(Btn, { Icon: Icon, icon: 'X', onClick: rtDisconnect, disabled: rtStatus !== 'open' && rtStatus !== 'connecting', title: 'Disconnect' }, 'Disconnect'),
                    h('span', { style: { marginLeft: 'auto', fontSize: 11, color: statusColor, fontWeight: 700 } }, rtStatus.toUpperCase())
                ),
                h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                    h(Pane, { title: 'Message log', meta: rtLog.length + ' events', border: true, vertical: true },
                        h('pre', { style: PRE, tabIndex: 0 }, rtLog.length ? rtLog.map(function (l) { return '[' + l.at + '] ' + l.text; }).join('\n') : 'No events yet — connect to a WebSocket endpoint.'))
                    ),
                    h(Pane, { title: 'Send', border: false },
                        h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
                            h('textarea', { value: rtMsg, onChange: function (e) { setRtMsg(e.target.value); }, placeholder: 'Message to send…', spellCheck: false, rows: 4, style: Object.assign({}, EC_VALUE, { width: '100%', boxSizing: 'border-box' }), 'aria-label': 'Message to send' }),
                            h(Btn, { Icon: Icon, icon: 'Send', primary: true, onClick: rtSend, disabled: rtStatus !== 'open', title: 'Send message' }, 'Send'),
                            h('span', { style: EC_MUTED }, 'Supports ws:// and wss:// endpoints. Servers may reject cross-origin connections.')
                        )
                    )
                )
        }
        function renderMock() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('label', { style: LABEL }, 'Format',
                        h(Select, { value: mockFormat, onChange: setMockFormat, title: 'Generated server format', options: [{ value: 'express', label: 'Node / Express' }, { value: 'python', label: 'Python http.server' }, { value: 'html', label: 'HTML preview page' }], style: { width: 'auto', padding: '4px 8px' } })),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !mockResult.output, onClick: function () { copyOut(mockResult.output, 'Code copied'); }, title: 'Copy generated server code' }, copied || 'Copy code'),
                    h(Btn, { Icon: Icon, icon: 'Download', disabled: !mockResult.output, onClick: function () { downloadText(mockResult.output, mockFormat === 'express' ? 'mock-api.js' : mockFormat === 'python' ? 'mock_api.py' : 'mock-api.html', mockFormat === 'html' ? 'text/html' : 'text/plain'); }, title: 'Download generated file' }, 'Download')
                ),
                twoPane('Routes (JSON array)', taInput(mockRoutesText, setMockRoutesText, '[{"method":"GET","path":"/api/users","json":{"users":[]}}]', 'Mock API routes JSON'), 'Generated server', mockResult, '', mockFormat === 'express' ? 'javascript' : mockFormat === 'python' ? 'python' : 'html')
            );
        }
        function renderHar() {
            return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } },
                h('div', { style: TOOLBAR },
                    h('span', { style: LABEL }, 'Paste a .har file exported from browser DevTools → Network'),
                    h(Btn, { Icon: Icon, icon: 'Copy', disabled: !harResult.output, onClick: function () { copyOut(harResult.output, 'Summary copied'); }, title: 'Copy summary' }, copied || 'Copy summary')
                ),
                twoPane('HAR JSON', taInput(harText, setHarText, 'Paste HAR JSON…', 'HAR file contents'), 'Requests summary', harResult, '')
            );
        }
        function renderUtils() {
            return h('div', { style: { flex: 1, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 } },
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'CIDR calculator'),
                    h('input', { type: 'text', value: cidrText, onChange: function (e) { setCidrText(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 220, padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'CIDR notation' }),
                    cidrInfo && cidrInfo.error ? h(ErrorNote, null, cidrInfo.error) : cidrInfo && cidrInfo.info ? h('pre', { style: Object.assign({}, EC_VALUE, { margin: 0 }) },
                        'Network    ' + cidrInfo.info.network + '\nBroadcast  ' + cidrInfo.info.broadcast + '\nNetmask    ' + cidrInfo.info.netmask + '\nFirst host ' + cidrInfo.info.firstHost + '\nLast host  ' + cidrInfo.info.lastHost + '\nTotal IPs  ' + cidrInfo.info.total) : null
                ),
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'SemVer'),
                    h('input', { type: 'text', value: semverText, onChange: function (e) { setSemverText(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 180, padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'Semantic version' }),
                    semverResult && semverResult.error ? h(ErrorNote, null, semverResult.error) : semverResult ? h('div', { style: EC_VALUE },
                        semverResult.parsed + '\nNext major: ' + semverResult.major + '\nNext minor: ' + semverResult.minor + '\nNext patch: ' + semverResult.patch) : null
                ),
                h('div', { style: EC_CARD },
                    h('span', { style: EC_TITLE }, 'Number bases'),
                    h('input', { type: 'text', value: numText, onChange: function (e) { setNumText(e.target.value); }, spellCheck: false, style: Object.assign({}, INPUT, { width: 180, padding: '6px 9px', fontFamily: MONO }), 'aria-label': 'Decimal number' }),
                    numResult ? h('code', { style: Object.assign({}, EC_VALUE, { display: 'block' }) },
                        'Decimal ' + numResult.dec + '\nHex     ' + numResult.hex + '\nOctal   ' + numResult.oct + '\nBinary  ' + numResult.bin) : h('span', { style: EC_MUTED }, 'Enter a decimal integer.')
                )
            );
        }

        function renderActive() {
            if (active === 'convert') return renderConvert();
            if (active === 'schema') return renderSchema();
            if (active === 'cron') return renderCron();
            if (active === 'security') return renderSecurity();
            if (active === 'jsonpath') return renderJsonPath();
            if (active === 'hashfile') return renderHashFile();
            if (active === 'env') return renderEnv();
            if (active === 'realtime') return renderRealtime();
            if (active === 'mock') return renderMock();
            if (active === 'har') return renderHar();
            if (active === 'utils') return renderUtils();
            return renderCodegen();
        }

        return h(Panel, {
            title: 'Developer Toolkit', icon: 'Wrench', onClose: onClose,
            initW: 1120, initH: 700, storageKey: 'devtoolkit'
        },
            h('div', { style: mobile ? Object.assign({}, EC_TAB_GRID, EC_TAB_STRIP_MOBILE) : EC_TAB_GRID, role: 'tablist', 'aria-label': 'Developer toolkit tools' },
                DTK_TABS.map(function (tool) {
                    return h(EcTab, {
                        key: tool.id, Icon: Icon, icon: tool.icon, label: tool.label, hint: '', compact: mobile,
                        active: active === tool.id,
                        onClick: function () { setActive(tool.id); }
                    });
                })
            ),
            h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' } }, renderActive())
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyDeveloperTools = {
        XmlFormatter: XmlFormatter,
        YamlJsonConverter: YamlJsonConverter,
        RegexTester: RegexTester,
        SqlFormatter: SqlFormatter,
        ApiTester: ApiTester,
        EncodingSecurity: EncodingSecurity,
        FakeTestDataGenerator: FakeTestDataGenerator,
        DeveloperToolkit: DeveloperToolkit,
        ScrumPoker: ScrumPoker,
        XmlTree: XmlTree,
        JsonTree: JsonTree,
        /* Pure helpers are exported for reuse and testing. */
        helpers: {
            utf8ToBytes: utf8ToBytes,
            bytesToUtf8: bytesToUtf8,
            encodeBase64Text: encodeBase64Text,
            decodeBase64Text: decodeBase64Text,
            encodeUrlText: encodeUrlText,
            decodeUrlText: decodeUrlText,
            encodeHtmlText: encodeHtmlText,
            decodeHtmlText: decodeHtmlText,
            hashMd5: hashMd5,
            hashSha1: hashSha1,
            hashSha256: hashSha256,
            decodeJwtToken: decodeJwtToken,
            jwtClaims: jwtClaims,
            buildSampleJwt: buildSampleJwt,
            uuidV4: uuidV4,
            generateUlid: generateUlid,
            ulidToTime: ulidToTime,
            generatePassword: generatePassword,
            passwordEntropy: passwordEntropy,
            secretFromBytes: secretFromBytes,
            parseTimestampInput: parseTimestampInput,
            formatDateTime: formatDateTime,
            relativeTimeFromNow: relativeTimeFromNow,
            toLocalDateTimeValue: toLocalDateTimeValue,
            fallbackXml: fallbackXml,
            xmlSyntaxError: xmlSyntaxError,
            xmlTagColor: xmlTagColor,
            parseXmlAttributes: parseXmlAttributes,
            parseXmlTree: parseXmlTree,
            collectXmlPaths: collectXmlPaths,
            countXmlElements: countXmlElements,
            jsonCollapsiblePaths: jsonCollapsiblePaths,
            escapeRegExp: escapeRegExp,
            collectMatches: collectMatches,
            positionAt: positionAt,
            normalizeUrl: normalizeUrl,
            buildRequestUrl: buildRequestUrl,
            buildRequestHeaders: buildRequestHeaders,
            buildCurl: buildCurl,
            parseCurl: parseCurl,
            tokenizeCurlCommand: tokenizeCurlCommand,
            shellQuote: shellQuote,
            tokenizeYamlLine: tokenizeYamlLine,
            tokenizeSql: tokenizeSql,
            prettyPayload: prettyPayload,
            formatBytes: formatBytes,
            createSeededRandom: createSeededRandom,
            generateFakeData: generateFakeData,
            normalizeFakeOptions: normalizeFakeOptions,
            rowsToCsv: rowsToCsv,
            rowsToJson: rowsToJson,
            generateTestCreditCard: generateTestCreditCard,
            luhnCheckDigit: luhnCheckDigit,
            isLuhnValid: isLuhnValid,
            fakeFieldDefs: FAKE_FIELD_DEFS,
            fakeDefaultFields: FAKE_DEFAULT_FIELDS,
            prepareFakeSchema: prepareFakeSchema,
            generateFakeDataFromSchema: generateFakeDataFromSchema,
            inferFakeSchema: inferFakeSchema,
            flattenFakeRows: flattenFakeRows,
            schemaLeafPaths: schemaLeafPaths,
            fakeStringFromPattern: fakeStringFromPattern,
            fakeHintForName: fakeHintForName,
            resolveFakeRef: resolveFakeRef,
            generateCodeFromJson: generateCodeFromJson,
            jsonToTypeScript: jsonToTypeScript,
            jsonToPython: jsonToPython,
            jsonToGo: jsonToGo,
            jsonToJava: jsonToJava,
            jsonToCSharp: jsonToCSharp,
            jsonToKotlin: jsonToKotlin,
            validateJsonAgainstSchema: validateJsonAgainstSchema,
            schemaToMarkdown: schemaToMarkdown,
            parseCsvText: parseCsvText,
            csvToRows: csvToRows,
            rowsToSqlInserts: rowsToSqlInserts,
            rowsToMarkdownTable: rowsToMarkdownTable,
            parseTomlSubset: parseTomlSubset,
            rowsToToml: rowsToToml,
            parseCronExpression: parseCronExpression,
            cronNextRuns: cronNextRuns,
            describeCron: describeCron,
            buildJwt: buildJwt,
            hmacHex: hmacHex,
            hmacSha256Hex: hmacSha256Hex,
            totpCode: totpCode,
            queryJsonPath: queryJsonPath,
            parseEnvText: parseEnvText,
            envEntriesToJson: envEntriesToJson,
            envEntriesToExample: envEntriesToExample,
            parseHarEntries: parseHarEntries,
            generateMockServerCode: generateMockServerCode,
            parseCidr: parseCidr,
            parseSemVer: parseSemVer,
            compareSemVer: compareSemVer,
            bumpSemVer: bumpSemVer,
            hashFileBytes: hashFileBytes,
            pokerDecks: POKER_DECKS,
            pokerDeckValues: pokerDeckValues,
            generatePokerCode: generatePokerCode,
            normalizePokerCode: normalizePokerCode,
            pokerVoteStats: pokerVoteStats,
            pokerDefaultRelay: pokerDefaultRelay,
            pokerShareUrl: pokerShareUrl,
            developerToolTabs: DTK_TABS
        }
    };
})();
