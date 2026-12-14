/*
 * Daily. — Case & String Utilities
 * ------------------------------------------------------------------
 * Case converters · slugify · trim/clean · dedupe lines · sort lines
 * · live statistics · chainable pipeline · Ctrl+K tool palette
 *
 * The module is a plain script loaded before React boots and exposes
 * `window.DailyCaseStringUtilities`. All text transformations live in the
 * `helpers` export as small pure functions so they can be unit tested in
 * Node (see case-string-utilities.test.js). The React panel at the bottom is
 * intentionally the only part that touches the DOM.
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
       PURE TEXT HELPERS
       ══════════════════════════════════════════════════════════ */

    function normalizeNewlines(text) {
        return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    }

    function toLines(text) {
        var normalized = normalizeNewlines(text);
        return normalized === '' ? [] : normalized.split('\n');
    }

    function escapeRegExp(value) {
        return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /*
     * Split arbitrary text into words.
     *
     * Handles:
     *   userID              -> user, ID
     *   XMLHttpRequest      -> XML, Http, Request
     *   hello-world_foo bar -> hello, world, foo, bar
     *   version2Update      -> version, 2, Update
     *   don't               -> don't (apostrophes stay inside words)
     *
     * The order matters: separators are normalised first, then camel and
     * acronym boundaries are marked, then letter/digit boundaries.
     */
    function splitWords(input) {
        var text = String(input == null ? '' : input);
        if (!text) return [];

        // Anything that is not a letter, number or internal apostrophe is a
        // word separator. Keeping apostrophes avoids "don't" -> "don" + "t".
        text = text.replace(/[^\p{L}\p{N}'’]+/gu, ' ');

        // camelCase / PascalCase / version2Update boundaries.
        text = text.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2');

        // ACRONYMWord boundaries (XMLHttp -> XML Http). Requiring at least two
        // capitals keeps plural acronyms such as "IDs" in one piece.
        text = text.replace(/(\p{Lu}{2,})(\p{Lu}\p{Ll})/gu, '$1 $2');

        // Letter <-> number boundaries.
        text = text.replace(/(\p{L})(\p{N})/gu, '$1 $2');
        text = text.replace(/(\p{N})(\p{L})/gu, '$1 $2');

        return text.split(/\s+/).filter(Boolean).map(function (word) {
            return word.replace(/^['’]+|['’]+$/g, '');
        }).filter(Boolean);
    }

    function upperFirst(word) {
        var chars = Array.from(String(word == null ? '' : word));
        if (!chars.length) return '';
        return chars[0].toUpperCase() + chars.slice(1).join('').toLowerCase();
    }

    function joinWords(words, style) {
        if (!words.length) return '';
        switch (style) {
            case 'camel':
                return words[0].toLowerCase() + words.slice(1).map(upperFirst).join('');
            case 'pascal':
                return words.map(upperFirst).join('');
            case 'snake':
                return words.map(function (word) { return word.toLowerCase(); }).join('_');
            case 'screaming':
                return words.map(function (word) { return word.toUpperCase(); }).join('_');
            case 'kebab':
                return words.map(function (word) { return word.toLowerCase(); }).join('-');
            case 'dot':
                return words.map(function (word) { return word.toLowerCase(); }).join('.');
            case 'path':
                return words.map(function (word) { return word.toLowerCase(); }).join('/');
            case 'title':
                return words.map(upperFirst).join(' ');
            default:
                return words.join(' ');
        }
    }

    /*
     * Sentence case: lowercase the text, then capitalise the first letter of
     * the text, after sentence punctuation and at the start of each line.
     * Punctuation is preserved (unlike the word-joining styles).
     */
    function sentenceCase(text) {
        return String(text == null ? '' : text)
            .toLowerCase()
            .replace(/(^|[.!?…]\s+|\n\s*)(\p{L})/gu, function (match, prefix, letter) {
                return prefix + letter.toUpperCase();
            });
    }

    function convertCaseLine(line, style) {
        if (style === 'upper') return String(line).toUpperCase();
        if (style === 'lower') return String(line).toLowerCase();
        if (style === 'sentence') return sentenceCase(line);

        var words = splitWords(line);
        // Punctuation/emoji-only lines have no words. Keep them untouched
        // instead of silently deleting their content.
        if (!words.length) return String(line);
        return joinWords(words, style);
    }

    /*
     * Convert case for a whole text or line by line.
     * `options.perLine` keeps the line structure; otherwise word-joining
     * styles collapse everything to their chosen separator.
     */
    function convertCase(text, style, options) {
        var opts = options || {};
        var source = normalizeNewlines(text);
        if (opts.perLine) {
            return source.split('\n').map(function (line) {
                return convertCaseLine(line, style);
            }).join('\n');
        }
        return convertCaseLine(source, style);
    }

    /* Letters that NFD decomposition does not handle cleanly. */
    var DIACRITIC_MAP = {
        'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'ø': 'o', 'Ø': 'O', 'œ': 'oe', 'Œ': 'OE',
        'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ð': 'd', 'Ð': 'D', 'þ': 'th',
        'Þ': 'Th', 'ħ': 'h', 'Ħ': 'H', 'ı': 'i', 'ŋ': 'n', 'Ŋ': 'N', 'ſ': 's'
    };

    function stripDiacritics(value) {
        var text = String(value == null ? '' : value);
        text = text.replace(/[ßæÆøØœŒłŁđĐðÐþÞħĦıŋŊſ]/g, function (character) {
            return DIACRITIC_MAP[character] || character;
        });
        if (typeof text.normalize === 'function') {
            text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
        return text;
    }

    function slugifyLine(line, options) {
        var opts = options || {};
        var separator = opts.separator === '_' ? '_' : '-';
        var keepNumbers = opts.keepNumbers !== false;
        var maxLength = Math.max(0, parseInt(opts.maxLength, 10) || 0);

        var value = stripDiacritics(line).toLowerCase();
        // Drop apostrophes instead of turning "don't" into "don-t".
        value = value.replace(/['’`´]/g, '');
        value = value.replace(/&/g, ' and ');
        if (!keepNumbers) value = value.replace(/[0-9]+/g, ' ');

        // Keep Unicode letters/numbers so non-Latin text is not erased.
        value = value.replace(/[^\p{L}\p{N}]+/gu, separator);

        var separatorRun = new RegExp(escapeRegExp(separator) + '+', 'g');
        var edge = new RegExp('^' + escapeRegExp(separator) + '+|' + escapeRegExp(separator) + '+$', 'g');
        value = value.replace(separatorRun, separator).replace(edge, '');

        if (maxLength && value.length > maxLength) {
            value = value.slice(0, maxLength).replace(new RegExp(escapeRegExp(separator) + '+$'), '');
        }
        return value;
    }

    function slugify(text, options) {
        var opts = options || {};
        var source = normalizeNewlines(text);
        if (opts.perLine) {
            return source.split('\n').map(function (line) {
                return slugifyLine(line, opts);
            }).join('\n');
        }
        return slugifyLine(source, opts);
    }

    function trimText(text, perLine) {
        var source = normalizeNewlines(text);
        if (perLine) {
            return source.split('\n').map(function (line) { return line.trim(); }).join('\n');
        }
        return source.trim();
    }

    function removeEmptyLines(text) {
        return normalizeNewlines(text).split('\n').filter(function (line) {
            return line.trim() !== '';
        }).join('\n');
    }

    function collapseSpaces(text) {
        // Horizontal whitespace only: line breaks are handled separately.
        return String(text == null ? '' : text).replace(/[^\S\r\n]{2,}/g, ' ');
    }

    function removeLineBreaks(text, replacement) {
        var joiner = replacement === undefined ? ' ' : String(replacement);
        return normalizeNewlines(text).replace(/\n+/g, joiner);
    }

    function tabsToSpaces(text, width) {
        var size = Math.max(1, parseInt(width, 10) || 4);
        return String(text == null ? '' : text).replace(/\t/g, new Array(size + 1).join(' '));
    }

    function spacesToTabs(text, width) {
        var size = Math.max(1, parseInt(width, 10) || 4);
        return String(text == null ? '' : text).replace(/ {2,}/g, function (run) {
            var tabs = Math.floor(run.length / size);
            var spaces = run.length % size;
            return new Array(tabs + 1).join('\t') + new Array(spaces + 1).join(' ');
        });
    }

    /*
     * Compose the trim/clean options in a predictable order:
     * tabs -> trim -> collapse spaces -> drop empty lines -> drop breaks.
     */
    function cleanText(text, options) {
        var opts = options || {};
        var value = normalizeNewlines(text);

        if (opts.tabMode === 'toSpaces') value = tabsToSpaces(value, opts.tabWidth);
        else if (opts.tabMode === 'toTabs') value = spacesToTabs(value, opts.tabWidth);

        if (opts.trimMode === 'perLine') value = trimText(value, true);
        else if (opts.trimMode === 'whole') value = trimText(value, false);

        if (opts.collapseSpaces) value = collapseSpaces(value);
        if (opts.removeEmptyLines) value = removeEmptyLines(value);
        if (opts.removeLineBreaks) value = removeLineBreaks(value);
        return value;
    }

    /*
     * Deduplicate lines, keeping the first occurrence. Returns both the text
     * and a summary so the UI can say "12 duplicates removed, 48 lines remain".
     */
    function dedupeLines(text, options) {
        var opts = options || {};
        var caseSensitive = opts.caseSensitive !== false;
        var ignoreWhitespace = !!opts.ignoreWhitespace;
        var onlyDuplicates = !!opts.onlyDuplicates;
        var lines = toLines(text);

        var keys = [];
        var counts = Object.create(null);
        lines.forEach(function (line) {
            var key = ignoreWhitespace ? line.trim() : line;
            if (!caseSensitive) key = key.toLowerCase();
            keys.push(key);
            counts[key] = (counts[key] || 0) + 1;
        });

        var duplicateGroups = 0;
        Object.keys(counts).forEach(function (key) {
            if (counts[key] > 1) duplicateGroups += 1;
        });

        var output = [];
        var removed = 0;
        if (onlyDuplicates) {
            var emitted = Object.create(null);
            lines.forEach(function (line, index) {
                var key = keys[index];
                if (counts[key] > 1 && !emitted[key]) {
                    emitted[key] = true;
                    output.push(line);
                }
            });
            removed = lines.length - output.length;
        } else {
            var seen = Object.create(null);
            lines.forEach(function (line, index) {
                var key = keys[index];
                if (seen[key]) removed += 1;
                else {
                    seen[key] = true;
                    output.push(line);
                }
            });
        }

        return {
            text: output.join('\n'),
            removed: removed,
            remaining: output.length,
            total: lines.length,
            duplicateGroups: duplicateGroups,
            onlyDuplicates: onlyDuplicates
        };
    }

    /* Compare numbers without losing precision on very long digit strings. */
    function compareNumericStrings(left, right) {
        var a = left.replace(/^0+(?=\d)/, '');
        var b = right.replace(/^0+(?=\d)/, '');
        if (a.length !== b.length) return a.length - b.length;
        return a < b ? -1 : a > b ? 1 : 0;
    }

    /*
     * Natural comparison so "item2" sorts before "item10". Each run of digits
     * is compared numerically; everything else is compared lexically.
     */
    function naturalCompare(left, right, options) {
        var caseInsensitive = !!(options && options.caseInsensitive);
        var a = String(left == null ? '' : left);
        var b = String(right == null ? '' : right);
        var aParts = a.match(/[0-9]+|\D+/g) || [];
        var bParts = b.match(/[0-9]+|\D+/g) || [];
        var length = Math.min(aParts.length, bParts.length);

        for (var index = 0; index < length; index++) {
            var ap = aParts[index];
            var bp = bParts[index];
            var aIsNumber = /^[0-9]+$/.test(ap);
            var bIsNumber = /^[0-9]+$/.test(bp);
            if (aIsNumber && bIsNumber) {
                var numeric = compareNumericStrings(ap, bp);
                if (numeric !== 0) return numeric;
            } else {
                var as = caseInsensitive ? ap.toLowerCase() : ap;
                var bs = caseInsensitive ? bp.toLowerCase() : bp;
                if (as !== bs) return as < bs ? -1 : 1;
            }
        }

        if (aParts.length !== bParts.length) return aParts.length - bParts.length;
        if (a === b) return 0;
        return a < b ? -1 : 1;
    }

    function lexicalCompare(left, right, caseInsensitive) {
        var a = caseInsensitive ? String(left).toLowerCase() : String(left);
        var b = caseInsensitive ? String(right).toLowerCase() : String(right);
        if (a === b) return 0;
        return a < b ? -1 : 1;
    }

    /* Deterministic RNG used for shuffle previews and pipeline shuffles. */
    function createSeededRandom(seed) {
        var state = (seed >>> 0) || 0x9e3779b9;
        return function () {
            state = (state + 0x6d2b79f5) >>> 0;
            var t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function shuffleLines(lines, random) {
        var output = lines.slice();
        var rng = typeof random === 'function' ? random : Math.random;
        for (var index = output.length - 1; index > 0; index--) {
            var swap = Math.floor(rng() * (index + 1));
            var value = output[index];
            output[index] = output[swap];
            output[swap] = value;
        }
        return output;
    }

    /*
     * Sort modes: az, za, length, lengthDesc, numeric, reverse, shuffle.
     * `options.random` makes shuffle deterministic in tests and stable in UI.
     */
    function sortLines(text, mode, options) {
        var opts = options || {};
        var caseInsensitive = !!opts.caseInsensitive;
        var lines = toLines(text);

        switch (mode || 'az') {
            case 'za':
                lines.sort(function (a, b) { return -lexicalCompare(a, b, caseInsensitive); });
                break;
            case 'length':
                lines.sort(function (a, b) {
                    return a.length - b.length || lexicalCompare(a, b, caseInsensitive);
                });
                break;
            case 'lengthDesc':
                lines.sort(function (a, b) {
                    return b.length - a.length || lexicalCompare(a, b, caseInsensitive);
                });
                break;
            case 'numeric':
                lines.sort(function (a, b) {
                    return naturalCompare(a, b, { caseInsensitive: caseInsensitive });
                });
                break;
            case 'reverse':
                lines.reverse();
                break;
            case 'shuffle':
                lines = shuffleLines(lines, opts.random);
                break;
            case 'az':
            default:
                lines.sort(function (a, b) { return lexicalCompare(a, b, caseInsensitive); });
                break;
        }
        return lines.join('\n');
    }

    var WORD_PATTERN = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

    function extractWords(text) {
        var matches = String(text == null ? '' : text).match(WORD_PATTERN);
        return matches || [];
    }

    function countSentences(text) {
        var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
        if (!value) return 0;
        var matches = value.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || [];
        return matches.filter(function (sentence) {
            return /[\p{L}\p{N}]/u.test(sentence);
        }).length;
    }

    function countParagraphs(text) {
        var value = normalizeNewlines(text).trim();
        if (!value) return 0;
        return value.split(/\n\s*\n/).filter(function (paragraph) {
            return paragraph.trim() !== '';
        }).length;
    }

    function formatReadingTime(seconds) {
        var total = Math.max(0, Math.round(seconds || 0));
        if (total <= 0) return '0 sec';
        if (total < 60) return total + ' sec';
        var minutes = Math.round(total / 60);
        if (minutes < 60) return '~' + minutes + ' min';
        var hours = Math.floor(minutes / 60);
        var rest = minutes % 60;
        return '~' + hours + ' hr' + (rest ? ' ' + rest + ' min' : '');
    }

    /*
     * Live statistics used below the panels. Characters are counted as code
     * points so emoji are not double-counted.
     */
    function analyzeText(text) {
        var value = String(text == null ? '' : text);
        var chars = Array.from(value);
        var words = extractWords(value);
        var normalizedWords = words.map(function (word) { return word.toLowerCase(); });
        var counts = Object.create(null);
        normalizedWords.forEach(function (word) {
            counts[word] = (counts[word] || 0) + 1;
        });
        var topWords = Object.keys(counts).map(function (word) {
            return { word: word, count: counts[word] };
        }).sort(function (left, right) {
            return right.count - left.count || (left.word < right.word ? -1 : 1);
        }).slice(0, 5);

        var readingSeconds = Math.round((words.length / 200) * 60);
        return {
            characters: chars.length,
            charactersNoSpaces: chars.filter(function (character) {
                return !/\s/u.test(character);
            }).length,
            words: words.length,
            lines: value === '' ? 0 : normalizeNewlines(value).split('\n').length,
            sentences: countSentences(value),
            paragraphs: countParagraphs(value),
            uniqueWords: Object.keys(counts).length,
            readingSeconds: readingSeconds,
            readingTime: formatReadingTime(readingSeconds),
            topWords: topWords
        };
    }

    /* ══════════════════════════════════════════════════════════
       PIPELINE
       ══════════════════════════════════════════════════════════ */

    var CASE_STYLE_IDS = [
        'camel', 'pascal', 'snake', 'screaming', 'kebab', 'title',
        'sentence', 'upper', 'lower', 'dot', 'path'
    ];

    var PIPELINE_OPERATIONS = [
        { id: 'trim', label: 'Trim whitespace', perLine: true },
        { id: 'collapseSpaces', label: 'Collapse spaces' },
        { id: 'removeEmptyLines', label: 'Remove empty lines' },
        { id: 'removeLineBreaks', label: 'Remove line breaks' },
        { id: 'tabsToSpaces', label: 'Tabs → spaces' },
        { id: 'spacesToTabs', label: 'Spaces → tabs' },
        { id: 'dedupe', label: 'Remove duplicate lines' },
        { id: 'sortAz', label: 'Sort A → Z' },
        { id: 'sortZa', label: 'Sort Z → A' },
        { id: 'sortLength', label: 'Sort by length' },
        { id: 'sortNumeric', label: 'Sort numeric (natural)' },
        { id: 'reverse', label: 'Reverse order' },
        { id: 'shuffle', label: 'Shuffle lines' },
        { id: 'slugify', label: 'Slugify' },
        { id: 'camel', label: 'camelCase' },
        { id: 'pascal', label: 'PascalCase' },
        { id: 'snake', label: 'snake_case' },
        { id: 'screaming', label: 'SCREAMING_SNAKE_CASE' },
        { id: 'kebab', label: 'kebab-case' },
        { id: 'title', label: 'Title Case' },
        { id: 'sentence', label: 'Sentence case' },
        { id: 'upper', label: 'UPPERCASE' },
        { id: 'lower', label: 'lowercase' },
        { id: 'dot', label: 'dot.case' },
        { id: 'path', label: 'path/case' }
    ];

    function operationLabel(id) {
        for (var index = 0; index < PIPELINE_OPERATIONS.length; index++) {
            if (PIPELINE_OPERATIONS[index].id === id) return PIPELINE_OPERATIONS[index].label;
        }
        return id;
    }

    /* Apply one pipeline step. The step shape is { id, perLine, options, seed }. */
    function applyOperation(text, step) {
        var value = String(text == null ? '' : text);
        var id = step && (step.id || step.tool);
        var opts = (step && step.options) || {};
        var perLine = !!(step && step.perLine);

        switch (id) {
            case 'trim':
                return trimText(value, perLine);
            case 'collapseSpaces':
                return collapseSpaces(value);
            case 'removeEmptyLines':
                return removeEmptyLines(value);
            case 'removeLineBreaks':
                return removeLineBreaks(value);
            case 'tabsToSpaces':
                return tabsToSpaces(value, opts.tabWidth);
            case 'spacesToTabs':
                return spacesToTabs(value, opts.tabWidth);
            case 'dedupe':
                return dedupeLines(value, opts).text;
            case 'sortAz':
                return sortLines(value, 'az', opts);
            case 'sortZa':
                return sortLines(value, 'za', opts);
            case 'sortLength':
                return sortLines(value, 'length', opts);
            case 'sortNumeric':
                return sortLines(value, 'numeric', opts);
            case 'reverse':
                return sortLines(value, 'reverse', opts);
            case 'shuffle':
                return sortLines(value, 'shuffle', Object.assign({}, opts, {
                    random: step && step.seed ? createSeededRandom(step.seed) : Math.random
                }));
            case 'slugify':
                return slugify(value, Object.assign({}, opts, { perLine: perLine }));
            default:
                if (CASE_STYLE_IDS.indexOf(id) !== -1) {
                    return convertCase(value, id, { perLine: perLine });
                }
                return value;
        }
    }

    function applyPipeline(text, steps) {
        var value = String(text == null ? '' : text);
        (steps || []).forEach(function (step) {
            value = applyOperation(value, step);
        });
        return value;
    }

    /* ══════════════════════════════════════════════════════════
       CONSOLE SELF-TESTS
       ══════════════════════════════════════════════════════════ */

    function runSelfTests(target) {
        var output = target || (typeof console !== 'undefined' ? console : null);
        var results = [];

        function check(name, fn) {
            try {
                fn();
                results.push({ name: name, pass: true });
            } catch (error) {
                results.push({ name: name, pass: false, error: error && error.message });
            }
        }

        function eq(actual, expected) {
            if (actual !== expected) {
                throw new Error('expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
            }
        }

        check('empty input stays empty', function () {
            eq(convertCase('', 'camel'), '');
            eq(slugify(''), '');
            eq(dedupeLines('').text, '');
            eq(analyzeText('').words, 0);
        });

        check('whitespace-only input does not throw', function () {
            eq(trimText('  \n\t \n', true), '\n\n');
            eq(removeEmptyLines('  \n\t \n'), '');
            eq(analyzeText('   ').characters, 3);
        });

        check('emoji are preserved/countable', function () {
            eq(convertCase('Hello 😀 World', 'kebab'), 'hello-world');
            eq(convertCase('😀', 'camel'), '😀');
            eq(analyzeText('😀😀').characters, 2);
            eq(analyzeText('😀😀').words, 0);
        });

        check('unicode letters and diacritics', function () {
            eq(slugify('Crème brûlée'), 'creme-brulee');
            eq(convertCase('ПриветМир', 'snake'), 'привет_мир');
            eq(slugify('你好 世界'), '你好-世界');
        });

        check('very long lines do not break', function () {
            var long = new Array(200001).join('a');
            eq(convertCase(long, 'upper').length, 200000);
            eq(analyzeText(long).characters, 200000);
        });

        check('Windows CRLF line endings', function () {
            eq(convertCase('hello-world\r\nfoo_bar', 'camel', { perLine: true }), 'helloWorld\nfooBar');
            eq(dedupeLines('a\r\na\r\nb').text, 'a\nb');
            eq(analyzeText('one\r\ntwo').lines, 2);
        });

        check('mixed and numeric words', function () {
            eq(convertCase('version2Update', 'snake'), 'version_2_update');
            eq(convertCase('XMLHttpRequest', 'camel'), 'xmlHttpRequest');
            eq(convertCase('userID', 'kebab'), 'user-id');
        });

        var passed = results.filter(function (result) { return result.pass; }).length;
        var failed = results.length - passed;

        if (output) {
            var group = output.groupCollapsed || output.group;
            if (group) group.call(output, 'Case & String Utilities self-tests (' + passed + '/' + results.length + ' passed)');
            results.forEach(function (result) {
                var line = (result.pass ? 'PASS' : 'FAIL') + ' · ' + result.name +
                    (result.error ? ': ' + result.error : '');
                (result.pass ? output.log : output.error).call(output, line);
            });
            if (output.groupEnd) output.groupEnd();
        }

        return { results: results, passed: passed, failed: failed };
    }

    /* ══════════════════════════════════════════════════════════
       SHARED UI HELPERS
       ══════════════════════════════════════════════════════════ */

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
        resize: 'none', outline: 'none', lineHeight: 1.65, overflow: 'auto', tabSize: 4
    };
    var PRE = {
        flex: 1, width: '100%', minHeight: 0, margin: 0, background: 'var(--bg3)',
        padding: '10px 12px', fontSize: 12, fontFamily: MONO, color: 'var(--text)',
        lineHeight: 1.65, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        tabSize: 4
    };
    var INPUT = {
        background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8,
        padding: '7px 10px', fontSize: 12, color: 'var(--text)', outline: 'none',
        fontFamily: 'inherit', minWidth: 0
    };
    var LABEL = { fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 4 };
    var HINT = { fontSize: 11, color: 'var(--text3)', lineHeight: 1.55 };
    var PREVIEW_MAX = 200000;
    var STATS_MAX = 1500000;
    var STYLE_ID = 'daily-case-string-utilities-style';

    var CASE_SAMPLE = [
        'userID XMLHttpRequest hello-world_foo bar',
        'version2Update  Crème brûlée',
        'item10 item2 Apple apple',
        '',
        'Duplicate line',
        'Duplicate line'
    ].join('\n');

    var TOOLS = [
        { id: 'case', label: 'Case', icon: 'CaseSensitive', hint: 'Convert between 11 naming styles' },
        { id: 'slugify', label: 'Slugify', icon: 'Link2', hint: 'ASCII/Unicode slugs with separators' },
        { id: 'clean', label: 'Trim & Clean', icon: 'Eraser', hint: 'Trim, collapse spaces and normalise whitespace' },
        { id: 'dedupe', label: 'Dedupe', icon: 'Rows3', hint: 'Remove duplicate lines' },
        { id: 'sort', label: 'Sort', icon: 'ArrowDownUp', hint: 'Sort, reverse or shuffle lines' },
        { id: 'pipeline', label: 'Pipeline', icon: 'Workflow', hint: 'Chain several operations in order' }
    ];

    var CASE_STYLE_OPTIONS = [
        { value: 'camel', label: 'camelCase' },
        { value: 'pascal', label: 'PascalCase' },
        { value: 'snake', label: 'snake_case' },
        { value: 'screaming', label: 'SCREAMING_SNAKE_CASE' },
        { value: 'kebab', label: 'kebab-case' },
        { value: 'title', label: 'Title Case' },
        { value: 'sentence', label: 'Sentence case' },
        { value: 'upper', label: 'UPPERCASE' },
        { value: 'lower', label: 'lowercase' },
        { value: 'dot', label: 'dot.case' },
        { value: 'path', label: 'path/case' }
    ];

    var SORT_MODES = [
        { value: 'az', label: 'A → Z' },
        { value: 'za', label: 'Z → A' },
        { value: 'length', label: 'By length (short → long)' },
        { value: 'lengthDesc', label: 'By length (long → short)' },
        { value: 'numeric', label: 'Numeric / natural' },
        { value: 'reverse', label: 'Reverse original order' },
        { value: 'shuffle', label: 'Random shuffle' }
    ];

    function copyText(text) {
        if (!text) return Promise.resolve(false);
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
            }
        } catch (error) { /* fall through */ }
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
        } catch (error) {
            return Promise.resolve(false);
        }
    }

    function downloadText(text, name) {
        try {
            var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
            var url = URL.createObjectURL(blob);
            var link = document.createElement('a');
            link.href = url;
            link.download = name;
            link.click();
            setTimeout(function () { URL.revokeObjectURL(url); }, 0);
        } catch (error) { /* ignore */ }
    }

    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
        var style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = [
            '.case-util button:focus-visible,',
            '.case-util input:focus-visible,',
            '.case-util select:focus-visible,',
            '.case-util textarea:focus-visible {',
            '  outline: 2px solid var(--blue) !important;',
            '  outline-offset: 1px;',
            '}',
            '.case-util ::selection { background: var(--blue); color: #fff; }',
            '.case-util .case-drop { background: var(--blue-dim); }'
        ].join('\n');
        document.head.appendChild(style);
    }

    function readStoredString(key, fallback) {
        try {
            var value = localStorage.getItem(key);
            return value === null ? fallback : value;
        } catch (error) {
            return fallback;
        }
    }

    function useStoredString(key, initial) {
        var pair = window.React.useState(function () { return readStoredString(key, initial); });
        var value = pair[0], setValue = pair[1];
        window.React.useEffect(function () {
            // LocalStorage is synchronous: debounce writes so typing in a
            // 100k-line document does not block the UI.
            var timer = setTimeout(function () {
                try { localStorage.setItem(key, value); } catch (error) { /* storage may be blocked */ }
            }, 300);
            return function () { clearTimeout(timer); };
        }, [key, value]);
        return [value, setValue];
    }

    function useStoredFlag(key, initial) {
        var pair = useStoredString(key, initial ? '1' : '0');
        return [pair[0] === '1', function (next) { pair[1](next ? '1' : '0'); }];
    }

    function useStoredJson(key, initial) {
        var pair = window.React.useState(function () {
            try {
                var raw = localStorage.getItem(key);
                var parsed = raw ? JSON.parse(raw) : initial;
                return Array.isArray(parsed) ? parsed : initial;
            } catch (error) {
                return initial;
            }
        });
        var value = pair[0], setValue = pair[1];
        window.React.useEffect(function () {
            var timer = setTimeout(function () {
                try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* blocked */ }
            }, 300);
            return function () { clearTimeout(timer); };
        }, [key, value]);
        return [value, setValue];
    }

    function useDebouncedValue(value, delay) {
        var pair = window.React.useState(value);
        var debounced = pair[0], setDebounced = pair[1];
        window.React.useEffect(function () {
            var timer = setTimeout(function () { setDebounced(value); }, delay);
            return function () { clearTimeout(timer); };
        }, [value, delay]);
        return debounced;
    }

    function useCompact(breakpoint) {
        var limit = breakpoint || 760;
        var pair = window.React.useState(function () {
            return typeof window !== 'undefined' && window.innerWidth <= limit;
        });
        var compact = pair[0], setCompact = pair[1];
        window.React.useEffect(function () {
            var query = window.matchMedia('(max-width:' + limit + 'px)');
            function update(event) { setCompact(event.matches); }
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

    function Btn(props) {
        return h('button', {
            type: 'button',
            className: 'btn' + (props.primary ? ' primary' : ''),
            onClick: props.onClick,
            disabled: props.disabled,
            title: props.title || undefined,
            'aria-label': props.title || undefined,
            style: Object.assign({
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '5px 10px', fontSize: 12
            }, props.style || {})
        },
            props.Icon && props.icon ? h(props.Icon, { name: props.icon, size: '1em' }) : null,
            props.children
        );
    }

    function Select(props) {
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
        return h('div', {
            style: Object.assign({
                flex: props.flex || '1 1 50%', display: 'flex', flexDirection: 'column',
                minWidth: 0, minHeight: 0, overflow: 'hidden'
            }, props.border ? (props.vertical ? { borderBottom: '1px solid var(--border)' } : { borderRight: '1px solid var(--border)' }) : null)
        },
            h('div', { style: PANE_HDR },
                h('span', { style: { color: 'var(--text2)', fontWeight: 600 } }, props.title),
                props.meta ? h('span', { style: { marginLeft: 'auto', whiteSpace: 'nowrap' } }, props.meta) : null,
                props.actions || null
            ),
            props.children
        );
    }

    function Stats(props) {
        return h('div', {
            style: {
                display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
                padding: '5px 10px', fontSize: 10, color: 'var(--text3)',
                borderTop: '1px solid var(--border)', background: 'var(--bg2)', flexShrink: 0
            }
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

    function statValue(label, value) {
        return h('span', null, label + ': ', h('b', { style: { color: 'var(--text2)' } }, String(value)));
    }

    function textMeta(text) {
        if (!text) return '0 chars · 0 lines';
        var lines = 1;
        for (var index = 0; index < text.length; index++) {
            if (text.charCodeAt(index) === 10) lines += 1;
        }
        return text.length + ' chars · ' + lines + ' lines';
    }

    function previewOf(text) {
        if (text.length <= PREVIEW_MAX) return { text: text, truncated: false };
        return { text: text.slice(0, PREVIEW_MAX), truncated: true };
    }

    /* ══════════════════════════════════════════════════════════
       PANEL
       ══════════════════════════════════════════════════════════ */

    function CaseStringUtilities(props) {
        var Panel = props.Panel;
        var Icon = props.Icon;
        var onClose = props.onClose;
        var React = window.React;
        var useState = React.useState;
        var useEffect = React.useEffect;
        var useMemo = React.useMemo;
        var useRef = React.useRef;
        var mobile = useCompact();

        /* Stored preferences ------------------------------------------------- */
        var toolPair = useStoredString('daily_case_tool', 'case');
        var toolValue = toolPair[0], setToolValue = toolPair[1];
        var tool = TOOLS.some(function (item) { return item.id === toolValue; }) ? toolValue : 'case';
        function setTool(next) { setToolValue(next); }
        useEffect(function () {
            function applySubfeature(detail) {
                if (!detail || detail.parent !== 'case') return;
                if (TOOLS.some(function (item) { return item.id === detail.tab; })) setTool(detail.tab);
            }
            function onSubfeature(event) { applySubfeature(event.detail || {}); }
            window.addEventListener('daily:open-subfeature', onSubfeature);
            try { applySubfeature(JSON.parse(sessionStorage.getItem('daily_subfeature_request') || 'null')); } catch (e) { }
            return function () { window.removeEventListener('daily:open-subfeature', onSubfeature); };
        }, []);

        var inputPair = useStoredString('daily_case_input', '');
        var input = inputPair[0], setInput = inputPair[1];

        var caseStylePair = useStoredString('daily_case_style', 'camel');
        var caseStyleValue = caseStylePair[0], setCaseStyleValue = caseStylePair[1];
        var caseStyle = CASE_STYLE_OPTIONS.some(function (item) { return item.value === caseStyleValue; })
            ? caseStyleValue : 'camel';
        var casePerLinePair = useStoredFlag('daily_case_per_line', false);
        var casePerLine = casePerLinePair[0], setCasePerLine = casePerLinePair[1];

        var slugSeparatorPair = useStoredString('daily_slug_separator', '-');
        var slugSeparator = slugSeparatorPair[0] === '_' ? '_' : '-';
        var setSlugSeparator = slugSeparatorPair[1];
        var slugMaxPair = useStoredString('daily_slug_max', '');
        var slugMax = slugMaxPair[0], setSlugMax = slugMaxPair[1];
        var slugKeepNumbersPair = useStoredFlag('daily_slug_keep_numbers', true);
        var slugKeepNumbers = slugKeepNumbersPair[0], setSlugKeepNumbers = slugKeepNumbersPair[1];
        var slugPerLinePair = useStoredFlag('daily_slug_per_line', false);
        var slugPerLine = slugPerLinePair[0], setSlugPerLine = slugPerLinePair[1];

        var trimModePair = useStoredString('daily_clean_trim', 'perLine');
        var trimModeValue = trimModePair[0], setTrimMode = trimModePair[1];
        var trimMode = ['none', 'perLine', 'whole'].indexOf(trimModeValue) !== -1 ? trimModeValue : 'perLine';
        var removeEmptyPair = useStoredFlag('daily_clean_remove_empty', false);
        var removeEmpty = removeEmptyPair[0], setRemoveEmpty = removeEmptyPair[1];
        var collapseSpacePair = useStoredFlag('daily_clean_collapse', false);
        var collapseSpace = collapseSpacePair[0], setCollapseSpace = collapseSpacePair[1];
        var removeBreaksPair = useStoredFlag('daily_clean_remove_breaks', false);
        var removeBreaks = removeBreaksPair[0], setRemoveBreaks = removeBreaksPair[1];
        var tabModePair = useStoredString('daily_clean_tabs', 'none');
        var tabModeValue = tabModePair[0], setTabMode = tabModePair[1];
        var tabMode = ['none', 'toSpaces', 'toTabs'].indexOf(tabModeValue) !== -1 ? tabModeValue : 'none';
        var tabWidthPair = useStoredString('daily_clean_tab_width', '4');
        var tabWidth = tabWidthPair[0], setTabWidth = tabWidthPair[1];

        var dedupeCasePair = useStoredFlag('daily_dedupe_case', true);
        var dedupeCase = dedupeCasePair[0], setDedupeCase = dedupeCasePair[1];
        var dedupeWhitespacePair = useStoredFlag('daily_dedupe_whitespace', false);
        var dedupeWhitespace = dedupeWhitespacePair[0], setDedupeWhitespace = dedupeWhitespacePair[1];
        var dedupeOnlyPair = useStoredFlag('daily_dedupe_only', false);
        var dedupeOnly = dedupeOnlyPair[0], setDedupeOnly = dedupeOnlyPair[1];

        var sortModePair = useStoredString('daily_sort_mode', 'az');
        var sortModeValue = sortModePair[0], setSortMode = sortModePair[1];
        var sortMode = SORT_MODES.some(function (item) { return item.value === sortModeValue; }) ? sortModeValue : 'az';
        var sortCasePair = useStoredFlag('daily_sort_case', false);
        var sortCase = sortCasePair[0], setSortCase = sortCasePair[1];
        var shuffleSeedPair = useState(function () { return Date.now() >>> 0; });
        var shuffleSeed = shuffleSeedPair[0], setShuffleSeed = shuffleSeedPair[1];

        var pipelinePair = useStoredJson('daily_case_pipeline', []);
        var pipeline = pipelinePair[0], setPipeline = pipelinePair[1];

        /* Transient UI state ------------------------------------------------ */
        var debouncedInput = useDebouncedValue(input, 260);
        var inputRef = useRef(null);
        var paletteInputRef = useRef(null);
        var toastTimer = useRef(null);
        var selectionPair = useState(null);
        var selection = selectionPair[0], setSelection = selectionPair[1];
        var palettePair = useState(false);
        var paletteOpen = palettePair[0], setPaletteOpen = palettePair[1];
        var paletteQueryPair = useState('');
        var paletteQuery = paletteQueryPair[0], setPaletteQuery = paletteQueryPair[1];
        var paletteIndexPair = useState(0);
        var paletteIndex = paletteIndexPair[0], setPaletteIndex = paletteIndexPair[1];
        var toastPair = useState('');
        var toast = toastPair[0], setToast = toastPair[1];
        var dragPair = useState(false);
        var dragOver = dragPair[0], setDragOver = dragPair[1];

        useEffect(function () { ensureStyles(); }, []);

        useEffect(function () {
            // The first open also prints a compact, console-visible self-test
            // block covering empty input, unicode, emoji, CRLF and long lines.
            runSelfTests(window.console);
        }, []);

        useEffect(function () {
            return function () { if (toastTimer.current) clearTimeout(toastTimer.current); };
        }, []);

        useEffect(function () {
            if (!paletteOpen) return undefined;
            var timer = setTimeout(function () {
                if (paletteInputRef.current) paletteInputRef.current.focus();
            }, 20);
            return function () { clearTimeout(timer); };
        }, [paletteOpen]);

        useEffect(function () {
            function onKey(event) {
                var key = String(event.key || '').toLowerCase();
                if ((event.ctrlKey || event.metaKey) && key === 'k') {
                    event.preventDefault();
                    setPaletteOpen(function (open) { return !open; });
                    setPaletteQuery('');
                    setPaletteIndex(0);
                    return;
                }
                if (key === 'escape' && paletteOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setPaletteOpen(false);
                }
            }
            window.addEventListener('keydown', onKey, true);
            return function () { window.removeEventListener('keydown', onKey, true); };
        }, [paletteOpen]);

        useEffect(function () { setPaletteIndex(0); }, [paletteQuery]);

        function notify(message) {
            setToast(message);
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(function () { setToast(''); }, 1800);
        }

        /* Compute the current output. */
        var pipelineKey = JSON.stringify(pipeline);
        var computed = useMemo(function () {
            switch (tool) {
                case 'case':
                    return { text: convertCase(debouncedInput, caseStyle, { perLine: casePerLine }), info: null };
                case 'slugify':
                    return {
                        text: slugify(debouncedInput, {
                            separator: slugSeparator, maxLength: slugMax,
                            keepNumbers: slugKeepNumbers, perLine: slugPerLine
                        }), info: null
                    };
                case 'clean':
                    return {
                        text: cleanText(debouncedInput, {
                            trimMode: trimMode, removeEmptyLines: removeEmpty,
                            collapseSpaces: collapseSpace, removeLineBreaks: removeBreaks,
                            tabMode: tabMode, tabWidth: parseInt(tabWidth, 10) || 4
                        }), info: null
                    };
                case 'dedupe':
                    var dedupe = dedupeLines(debouncedInput, {
                        caseSensitive: dedupeCase,
                        ignoreWhitespace: dedupeWhitespace,
                        onlyDuplicates: dedupeOnly
                    });
                    return { text: dedupe.text, info: dedupe };
                case 'sort':
                    return {
                        text: sortLines(debouncedInput, sortMode, {
                            caseInsensitive: sortCase,
                            random: createSeededRandom(shuffleSeed)
                        }), info: null
                    };
                case 'pipeline':
                    return { text: applyPipeline(debouncedInput, pipeline), info: null };
                default:
                    return { text: debouncedInput, info: null };
            }
        }, [
            tool, debouncedInput, caseStyle, casePerLine, slugSeparator, slugMax,
            slugKeepNumbers, slugPerLine, trimMode, removeEmpty, collapseSpace,
            removeBreaks, tabMode, tabWidth, dedupeCase, dedupeWhitespace,
            dedupeOnly, sortMode, sortCase, shuffleSeed, pipelineKey
        ]);

        var output = computed.text;
        // Very large inputs use the debounced value for the header counter too,
        // so the per-keystroke line count never scans megabytes synchronously.
        var metaInput = input.length > 200000 ? debouncedInput : input;
        var inputMeta = useMemo(function () { return textMeta(metaInput); }, [metaInput]);
        var outputMeta = useMemo(function () { return textMeta(output); }, [output]);
        var preview = useMemo(function () { return previewOf(output); }, [output]);

        /* Statistics are sampled above STATS_MAX for responsiveness. */
        var statsSampled = debouncedInput.length > STATS_MAX;
        var statsSource = statsSampled ? debouncedInput.slice(0, STATS_MAX) : debouncedInput;
        var stats = useMemo(function () { return analyzeText(statsSource); }, [statsSource]);
        var selectionText = selection ? input.slice(selection.start, selection.end) : '';
        var selectionStats = useMemo(function () {
            return selectionText ? analyzeText(selectionText) : null;
        }, [selectionText]);

        function handleSelection() {
            var element = inputRef.current;
            if (!element) return;
            var start = element.selectionStart || 0;
            var end = element.selectionEnd || 0;
            setSelection(start === end ? null : { start: start, end: end });
        }

        function handleFileDrop(event) {
            event.preventDefault();
            setDragOver(false);
            var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
            if (!file) {
                var droppedText = event.dataTransfer && event.dataTransfer.getData('text');
                if (droppedText) {
                    setInput(droppedText);
                    notify('Text dropped');
                }
                return;
            }
            if (!/\.txt$/i.test(file.name) && file.type && !/^text\//.test(file.type)) {
                notify('Drop a .txt file');
                return;
            }
            var reader = new FileReader();
            reader.onload = function () {
                setInput(String(reader.result || ''));
                setSelection(null);
                notify('Loaded ' + file.name);
            };
            reader.onerror = function () { notify('Could not read file'); };
            reader.readAsText(file);
        }

        function copyOutput() {
            copyText(output).then(function (ok) { notify(ok ? 'Copied' : 'Copy failed'); });
        }

        function useOutputAsInput() {
            setInput(output);
            setSelection(null);
            notify('Output moved to input');
        }

        /* Pipeline actions. */
        function addPipelineStep(id) {
            var operation = PIPELINE_OPERATIONS.find(function (item) { return item.id === id; });
            if (!operation) return;
            setPipeline(function (steps) {
                return steps.concat([{
                    uid: Date.now().toString(36) + Math.random().toString(36).slice(2),
                    id: id,
                    perLine: false,
                    seed: id === 'shuffle' ? (Date.now() >>> 0) : undefined
                }]);
            });
        }

        function updatePipelineStep(uid, patch) {
            setPipeline(function (steps) {
                return steps.map(function (step) {
                    return step.uid === uid ? Object.assign({}, step, patch) : step;
                });
            });
        }

        function movePipelineStep(index, direction) {
            var target = index + direction;
            setPipeline(function (steps) {
                if (target < 0 || target >= steps.length) return steps;
                var copy = steps.slice();
                var value = copy[index];
                copy[index] = copy[target];
                copy[target] = value;
                return copy;
            });
        }

        function removePipelineStep(uid) {
            setPipeline(function (steps) {
                return steps.filter(function (step) { return step.uid !== uid; });
            });
        }

        /* Palette filtering. */
        var paletteResults = useMemo(function () {
            var query = paletteQuery.trim().toLowerCase();
            if (!query) return TOOLS;
            return TOOLS.filter(function (item) {
                return (item.label + ' ' + item.hint + ' ' + item.id).toLowerCase().indexOf(query) !== -1;
            });
        }, [paletteQuery]);

        function chooseTool(id) {
            setTool(id);
            setPaletteOpen(false);
            setPaletteQuery('');
        }

        function onPaletteKeyDown(event) {
            var key = event.key;
            if (key === 'ArrowDown') {
                event.preventDefault();
                setPaletteIndex(function (index) { return Math.min(paletteResults.length - 1, index + 1); });
            } else if (key === 'ArrowUp') {
                event.preventDefault();
                setPaletteIndex(function (index) { return Math.max(0, index - 1); });
            } else if (key === 'Home') {
                event.preventDefault();
                setPaletteIndex(0);
            } else if (key === 'End') {
                event.preventDefault();
                setPaletteIndex(paletteResults.length - 1);
            } else if (key === 'Enter') {
                event.preventDefault();
                var item = paletteResults[paletteIndex] || paletteResults[0];
                if (item) chooseTool(item.id);
            } else if (key === 'Escape') {
                event.preventDefault();
                setPaletteOpen(false);
            }
        }

        /* Tool-specific option rows. */
        function renderCaseOptions() {
            return [
                h('label', { key: 'style', style: LABEL }, 'Style',
                    h(Select, {
                        value: caseStyle, onChange: setCaseStyleValue, title: 'Case style',
                        options: CASE_STYLE_OPTIONS, style: { width: 205 }
                    })
                ),
                h(Check, { key: 'line', checked: casePerLine, onChange: setCasePerLine }, 'Apply per line'),
                h('span', { key: 'hint', style: HINT }, casePerLine
                    ? 'Each line is converted independently.'
                    : 'The whole text becomes one converted value.')
            ];
        }

        function renderSlugifyOptions() {
            return [
                h('label', { key: 'sep', style: LABEL }, 'Separator',
                    h(Select, {
                        value: slugSeparator, onChange: setSlugSeparator, title: 'Slug separator',
                        options: [{ value: '-', label: 'Hyphen ( - )' }, { value: '_', label: 'Underscore ( _ )' }],
                        style: { width: 145 }
                    })
                ),
                h('label', { key: 'max', style: LABEL }, 'Max length',
                    h('input', {
                        type: 'number', min: 0, step: 1, value: slugMax,
                        onChange: function (event) { setSlugMax(event.target.value); },
                        placeholder: 'unlimited', 'aria-label': 'Maximum slug length',
                        style: Object.assign({}, INPUT, { width: 104 })
                    })
                ),
                h(Check, { key: 'numbers', checked: slugKeepNumbers, onChange: setSlugKeepNumbers }, 'Keep numbers'),
                h(Check, { key: 'line', checked: slugPerLine, onChange: setSlugPerLine }, 'Apply per line')
            ];
        }

        function renderCleanOptions() {
            return [
                h('label', { key: 'trim', style: LABEL }, 'Trim',
                    h(Select, {
                        value: trimMode, onChange: setTrimMode, title: 'Trim whitespace',
                        options: [
                            { value: 'none', label: 'Do not trim' },
                            { value: 'perLine', label: 'Each line' },
                            { value: 'whole', label: 'Whole text' }
                        ], style: { width: 132 }
                    })
                ),
                h(Check, { key: 'empty', checked: removeEmpty, onChange: setRemoveEmpty }, 'Remove empty lines'),
                h(Check, { key: 'spaces', checked: collapseSpace, onChange: setCollapseSpace }, 'Collapse spaces'),
                h(Check, { key: 'breaks', checked: removeBreaks, onChange: setRemoveBreaks }, 'Remove line breaks'),
                h('label', { key: 'tabs', style: LABEL }, 'Tabs',
                    h(Select, {
                        value: tabMode, onChange: setTabMode, title: 'Tab conversion',
                        options: [
                            { value: 'none', label: 'Keep tabs' },
                            { value: 'toSpaces', label: 'Tabs → spaces' },
                            { value: 'toTabs', label: 'Spaces → tabs' }
                        ], style: { width: 132 }
                    })
                ),
                tabMode !== 'none' && h('label', { key: 'width', style: LABEL }, 'Width',
                    h('input', {
                        type: 'number', min: 1, max: 16, step: 1, value: tabWidth,
                        onChange: function (event) { setTabWidth(event.target.value); },
                        'aria-label': 'Tab width', style: Object.assign({}, INPUT, { width: 64 })
                    })
                )
            ];
        }

        function renderDedupeOptions() {
            var info = computed.info;
            return [
                h(Check, { key: 'case', checked: dedupeCase, onChange: setDedupeCase }, 'Case sensitive'),
                h(Check, { key: 'ws', checked: dedupeWhitespace, onChange: setDedupeWhitespace }, 'Ignore surrounding whitespace'),
                h(Check, { key: 'only', checked: dedupeOnly, onChange: setDedupeOnly }, 'Show only duplicates'),
                info && h('span', { key: 'summary', style: { marginLeft: 'auto', color: 'var(--text2)' } },
                    info.onlyDuplicates
                        ? info.remaining + ' duplicate lines kept · ' + info.total + ' total'
                        : info.removed + ' duplicates removed · ' + info.remaining + ' lines remain'
                )
            ];
        }

        function renderSortOptions() {
            return [
                h('label', { key: 'mode', style: LABEL }, 'Order',
                    h(Select, {
                        value: sortMode, onChange: setSortMode, title: 'Sort order',
                        options: SORT_MODES, style: { width: 220 }
                    })
                ),
                h(Check, { key: 'case', checked: sortCase, onChange: setSortCase }, 'Case-insensitive'),
                sortMode === 'shuffle' && h(Btn, {
                    key: 'again', Icon: Icon, icon: 'Shuffle',
                    onClick: function () { setShuffleSeed(Date.now() >>> 0); },
                    title: 'Shuffle again'
                }, 'Shuffle again')
            ];
        }

        function renderPipelineOptions() {
            return [
                h(Select, {
                    key: 'add', value: '', onChange: function (id) { if (id) addPipelineStep(id); },
                    title: 'Add pipeline step',
                    options: [{ value: '', label: 'Add step…' }].concat(PIPELINE_OPERATIONS.map(function (operation) {
                        return { value: operation.id, label: operation.label };
                    })),
                    style: { width: 210 }
                }),
                h(Btn, {
                    key: 'clear', Icon: Icon, icon: 'Trash2', disabled: !pipeline.length,
                    onClick: function () { setPipeline([]); }, title: 'Clear pipeline'
                }, 'Clear'),
                !pipeline.length && h('span', { key: 'hint', style: HINT },
                    'Add steps in order, e.g. trim → dedupe → sort → kebab-case.')
            ];
        }

        function renderOptions() {
            switch (tool) {
                case 'case': return renderCaseOptions();
                case 'slugify': return renderSlugifyOptions();
                case 'clean': return renderCleanOptions();
                case 'dedupe': return renderDedupeOptions();
                case 'sort': return renderSortOptions();
                case 'pipeline': return renderPipelineOptions();
                default: return null;
            }
        }

        /* Pipeline builder strip (shown under the toolbar). */
        function renderPipelineSteps() {
            if (tool !== 'pipeline') return null;
            if (!pipeline.length) {
                return h('div', {
                    style: {
                        display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px',
                        background: 'var(--bg3)', borderBottom: '1px solid var(--border)',
                        fontSize: 11, color: 'var(--text3)', flexShrink: 0
                    }
                }, 'No steps yet — add the first operation from the toolbar.');
            }
            return h('div', {
                style: {
                    display: 'flex', gap: 6, flexWrap: 'wrap', padding: '6px 10px',
                    background: 'var(--bg3)', borderBottom: '1px solid var(--border)',
                    maxHeight: 116, overflow: 'auto', flexShrink: 0
                }
            }, pipeline.map(function (step, index) {
                var operation = PIPELINE_OPERATIONS.find(function (item) { return item.id === step.id; });
                var supportsPerLine = step.id === 'trim' || CASE_STYLE_IDS.indexOf(step.id) !== -1 || step.id === 'slugify';
                return h('div', {
                    key: step.uid || index,
                    style: {
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        border: '1px solid var(--border)', borderRadius: 7,
                        background: 'var(--bg4)', padding: '2px 4px 2px 8px', fontSize: 11
                    }
                },
                    h('span', { style: { color: 'var(--text3)' } }, (index + 1) + '.'),
                    h('span', { style: { color: 'var(--text2)' } }, operation ? operation.label : step.id),
                    supportsPerLine && h('label', {
                        style: { display: 'inline-flex', alignItems: 'center', gap: 2, cursor: 'pointer', color: 'var(--text3)' },
                        title: 'Apply this step per line'
                    },
                        h('input', {
                            type: 'checkbox', checked: !!step.perLine,
                            onChange: function (event) { updatePipelineStep(step.uid, { perLine: event.target.checked }); },
                            style: { accentColor: 'var(--blue)' }
                        }), 'line'
                    ),
                    h('button', {
                        type: 'button', title: 'Move step up', 'aria-label': 'Move step up',
                        disabled: index === 0,
                        onClick: function () { movePipelineStep(index, -1); },
                        style: { border: 'none', background: 'none', color: 'var(--text3)', cursor: 'pointer', padding: '0 2px' }
                    }, h(Icon, { name: 'ChevronUp', size: 11 })),
                    h('button', {
                        type: 'button', title: 'Move step down', 'aria-label': 'Move step down',
                        disabled: index === pipeline.length - 1,
                        onClick: function () { movePipelineStep(index, 1); },
                        style: { border: 'none', background: 'none', color: 'var(--text3)', cursor: 'pointer', padding: '0 2px' }
                    }, h(Icon, { name: 'ChevronDown', size: 11 })),
                    h('button', {
                        type: 'button', title: 'Remove step', 'aria-label': 'Remove step',
                        onClick: function () { removePipelineStep(step.uid); },
                        style: { border: 'none', background: 'none', color: 'var(--text3)', cursor: 'pointer', padding: '0 2px' }
                    }, h(Icon, { name: 'X', size: 11 }))
                );
            }));
        }

        function renderPalette() {
            if (!paletteOpen) return null;
            return h('div', {
                role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command palette',
                onMouseDown: function (event) {
                    if (event.target === event.currentTarget) setPaletteOpen(false);
                },
                style: {
                    position: 'absolute', inset: 0, zIndex: 40,
                    background: 'rgba(0,0,0,.45)', display: 'flex',
                    alignItems: 'flex-start', justifyContent: 'center', padding: '46px 16px'
                }
            },
                h('div', {
                    style: {
                        width: 'min(480px, 100%)', background: 'var(--bg2)',
                        border: '1px solid var(--border)', borderRadius: 12,
                        boxShadow: '0 24px 70px rgba(0,0,0,.45)', overflow: 'hidden'
                    }
                },
                    h('input', {
                        ref: paletteInputRef, value: paletteQuery,
                        onChange: function (event) { setPaletteQuery(event.target.value); },
                        onKeyDown: onPaletteKeyDown,
                        placeholder: 'Switch tool…  (type to filter)',
                        'aria-label': 'Search tools', role: 'combobox',
                        'aria-expanded': 'true', 'aria-controls': 'case-palette-list',
                        'aria-autocomplete': 'list', spellCheck: false,
                        style: Object.assign({}, INPUT, {
                            width: '100%', borderRadius: 0, border: 'none',
                            borderBottom: '1px solid var(--border)', padding: '12px 14px', fontSize: 13
                        })
                    }),
                    h('div', {
                        id: 'case-palette-list', role: 'listbox',
                        style: { maxHeight: 300, overflow: 'auto', padding: 4 }
                    },
                        paletteResults.length === 0
                            ? h('div', { style: { padding: 14, color: 'var(--text3)', fontSize: 12 } }, 'No matching tool.')
                            : paletteResults.map(function (item, index) {
                                var active = index === paletteIndex;
                                return h('button', {
                                    key: item.id, type: 'button', role: 'option',
                                    'aria-selected': active,
                                    onMouseEnter: function () { setPaletteIndex(index); },
                                    onClick: function () { chooseTool(item.id); },
                                    style: {
                                        display: 'flex', alignItems: 'center', gap: 9, width: '100%',
                                        textAlign: 'left', padding: '8px 10px', borderRadius: 7,
                                        border: 'none', cursor: 'pointer',
                                        background: active ? 'var(--blue-dim)' : 'transparent',
                                        color: active ? 'var(--blue)' : 'var(--text)'
                                    }
                                },
                                    h(Icon, { name: item.icon, size: 14 }),
                                    h('span', { style: { display: 'flex', flexDirection: 'column', gap: 1 } },
                                        h('span', null, item.label),
                                        h('span', { style: { fontSize: 10, color: 'var(--text3)' } }, item.hint)
                                    )
                                );
                            })
                    ),
                    h('div', {
                        style: {
                            padding: '6px 12px', borderTop: '1px solid var(--border)',
                            fontSize: 10, color: 'var(--text3)', display: 'flex', gap: 10
                        }
                    }, '↑↓ navigate · Enter select · Esc close')
                )
            );
        }

        var toolHint = TOOLS.find(function (item) { return item.id === tool; });
        toolHint = toolHint ? toolHint.hint : '';

        return h(Panel, {
            title: 'Case & String Utilities', icon: 'CaseSensitive', onClose: onClose,
            initW: 1120, initH: 760, storageKey: 'casestringutils'
        },
            h('div', {
                className: 'case-util',
                style: { position: 'relative', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }
            },
                /* Tool tabs */
                h('div', { style: TOOLBAR },
                    h('div', {
                        role: 'tablist', 'aria-label': 'String utility tool',
                        style: { display: 'flex', gap: 4, flexWrap: 'wrap' }
                    }, TOOLS.map(function (item) {
                        var active = item.id === tool;
                        return h('button', {
                            key: item.id, type: 'button', role: 'tab',
                            'aria-selected': active, title: item.hint,
                            onClick: function () { setTool(item.id); },
                            style: {
                                display: 'inline-flex', alignItems: 'center', gap: 5,
                                padding: '5px 10px', borderRadius: 7, cursor: 'pointer',
                                fontSize: 12, border: '1px solid ' + (active ? 'var(--blue)' : 'var(--border)'),
                                background: active ? 'var(--blue-dim)' : 'var(--bg3)',
                                color: active ? 'var(--blue)' : 'var(--text3)'
                            }
                        },
                            h(Icon, { name: item.icon, size: '1em' }),
                            item.label
                        );
                    })),
                    h('div', { style: { marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' } },
                        h(Btn, {
                            Icon: Icon, icon: 'Command', onClick: function () { setPaletteOpen(true); },
                            title: 'Switch tool (Ctrl+K)'
                        }, h('span', null, 'Ctrl'), h('span', { className: 'kbd', style: { fontSize: 10 } }, 'K'))
                    )
                ),

                /* Tool-specific options */
                h('div', {
                    role: 'group', 'aria-label': toolHint,
                    style: {
                        display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
                        background: 'var(--bg4)', borderBottom: '1px solid var(--border)',
                        flexWrap: 'wrap', rowGap: 6, flexShrink: 0
                    }
                }, renderOptions()),

                renderPipelineSteps(),

                /* Input / output */
                h('div', {
                    className: 'panel-body',
                    style: {
                        flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden',
                        flexDirection: mobile ? 'column' : 'row'
                    }
                },
                    h(Pane, {
                        title: 'Input', meta: inputMeta, border: mobile, vertical: mobile,
                        actions: h('div', { style: { display: 'flex', gap: 3, marginLeft: 6 } },
                            h(Btn, {
                                Icon: Icon, icon: 'Sparkles', title: 'Load sample text',
                                onClick: function () { setInput(CASE_SAMPLE); setSelection(null); },
                                style: { padding: '2px 7px', fontSize: 10 }
                            }, 'Sample'),
                            h(Btn, {
                                Icon: Icon, icon: 'Trash2', title: 'Clear input',
                                onClick: function () { setInput(''); setSelection(null); },
                                style: { padding: '2px 7px', fontSize: 10 }
                            })
                        )
                    },
                        h('div', {
                            className: dragOver ? 'case-drop' : undefined,
                            onDragOver: function (event) {
                                event.preventDefault();
                                if (!dragOver) setDragOver(true);
                            },
                            onDragLeave: function (event) {
                                // dragleave bubbles from children; only clear when
                                // the pointer really left the drop zone.
                                if (!event.currentTarget.contains(event.relatedTarget)) setDragOver(false);
                            },
                            onDrop: handleFileDrop,
                            style: {
                                flex: 1, minHeight: 0, display: 'flex', position: 'relative',
                                border: dragOver ? '1px dashed var(--blue)' : '1px dashed transparent'
                            }
                        },
                            h('textarea', {
                                ref: inputRef, value: input,
                                onChange: function (event) { setInput(event.target.value); setSelection(null); },
                                onSelect: handleSelection, onKeyUp: handleSelection,
                                onMouseUp: handleSelection, onFocus: handleSelection,
                                placeholder: 'Paste text, or drop a .txt file here…',
                                spellCheck: false, style: TEXTAREA, 'aria-label': 'Input text'
                            }),
                            dragOver && h('div', {
                                style: {
                                    position: 'absolute', inset: 8, display: 'flex',
                                    alignItems: 'center', justifyContent: 'center',
                                    borderRadius: 9, background: 'rgba(79,142,247,.12)',
                                    color: 'var(--blue)', fontSize: 12, pointerEvents: 'none'
                                }
                            }, 'Drop a .txt file to load it')
                        )
                    ),

                    h(Pane, {
                        title: 'Output', meta: outputMeta, border: false,
                        actions: h('div', { style: { display: 'flex', gap: 3, marginLeft: 6 } },
                            h(Btn, {
                                Icon: Icon, icon: 'Copy', title: 'Copy output',
                                disabled: !output, onClick: copyOutput,
                                style: { padding: '2px 7px', fontSize: 10 }
                            }),
                            h(Btn, {
                                Icon: Icon, icon: 'Download', title: 'Download output as .txt',
                                disabled: !output,
                                onClick: function () { downloadText(output, 'case-strings.txt'); notify('Downloaded'); },
                                style: { padding: '2px 7px', fontSize: 10 }
                            }),
                            h(Btn, {
                                Icon: Icon, icon: 'ArrowLeft', title: 'Use output as new input',
                                disabled: !output, onClick: useOutputAsInput,
                                style: { padding: '2px 7px', fontSize: 10 }
                            })
                        )
                    },
                        preview.truncated && h('div', {
                            style: {
                                padding: '5px 10px', background: 'var(--amber-dim)', color: 'var(--amber)',
                                borderBottom: '1px solid rgba(247,195,90,.25)', fontSize: 10.5, flexShrink: 0
                            },
                            role: 'status'
                        }, 'Preview limited to the first ' + PREVIEW_MAX.toLocaleString() +
                            ' characters for speed. Copy and download include all ' +
                            output.length.toLocaleString() + ' characters.'),
                        output
                            ? h('pre', {
                                style: PRE, tabIndex: 0, 'aria-label': 'Converted output'
                            }, preview.text)
                            : h(EmptyHint, null,
                                h(Icon, { name: 'Type', size: 22 }),
                                h('span', null, input ? 'Nothing to show for these options.' : 'Paste text or drop a .txt file to begin.'),
                                h('span', { style: { fontSize: 11 } }, 'Everything runs locally in your browser.')
                            )
                    )
                ),

                /* Live statistics */
                h(Stats, null,
                    statValue('Characters', stats.characters),
                    statValue('No spaces', stats.charactersNoSpaces),
                    statValue('Words', stats.words),
                    statValue('Lines', stats.lines),
                    statValue('Sentences', stats.sentences),
                    statValue('Paragraphs', stats.paragraphs),
                    statValue('Unique', stats.uniqueWords),
                    statValue('Reading', stats.readingTime),
                    stats.topWords.length > 0 && h('span', { style: { minWidth: 0 } },
                        'Top words: ',
                        h('b', { style: { color: 'var(--text2)' } }, stats.topWords.map(function (item) {
                            return item.word + ' (' + item.count + ')';
                        }).join(', '))
                    ),
                    selectionStats && h('span', {
                        style: { color: 'var(--blue)', borderLeft: '1px solid var(--border)', paddingLeft: 10 }
                    }, 'Selection: ' + selectionStats.characters + ' chars · ' +
                        selectionStats.words + ' words · ' + selectionStats.lines + ' lines · ' +
                        selectionStats.readingTime),
                    h('span', { style: { marginLeft: 'auto' } },
                        statsSampled ? 'Stats sampled for speed' : 'Runs entirely in your browser')
                ),

                /* Palette + toast */
                renderPalette(),
                toast && h('div', {
                    role: 'status',
                    style: {
                        position: 'fixed', right: 24, bottom: 24, zIndex: 9999,
                        background: 'var(--bg2)', color: 'var(--text)', border: '1px solid var(--border)',
                        borderRadius: 9, padding: '9px 14px', fontSize: 12,
                        boxShadow: '0 12px 40px rgba(0,0,0,.35)'
                    }
                }, toast)
            )
        );
    }

    /* ══════════════════════════════════════════════════════════
       PUBLIC API
       ══════════════════════════════════════════════════════════ */

    window.DailyCaseStringUtilities = {
        CaseStringUtilities: CaseStringUtilities,
        runSelfTests: runSelfTests,
        helpers: {
            normalizeNewlines: normalizeNewlines,
            toLines: toLines,
            splitWords: splitWords,
            upperFirst: upperFirst,
            sentenceCase: sentenceCase,
            convertCase: convertCase,
            stripDiacritics: stripDiacritics,
            slugify: slugify,
            trimText: trimText,
            removeEmptyLines: removeEmptyLines,
            collapseSpaces: collapseSpaces,
            removeLineBreaks: removeLineBreaks,
            tabsToSpaces: tabsToSpaces,
            spacesToTabs: spacesToTabs,
            cleanText: cleanText,
            dedupeLines: dedupeLines,
            naturalCompare: naturalCompare,
            compareNumericStrings: compareNumericStrings,
            createSeededRandom: createSeededRandom,
            sortLines: sortLines,
            extractWords: extractWords,
            countSentences: countSentences,
            countParagraphs: countParagraphs,
            formatReadingTime: formatReadingTime,
            analyzeText: analyzeText,
            applyOperation: applyOperation,
            applyPipeline: applyPipeline,
            operationLabel: operationLabel,
            PIPELINE_OPERATIONS: PIPELINE_OPERATIONS,
            CASE_STYLE_IDS: CASE_STYLE_IDS
        }
    };
})();
