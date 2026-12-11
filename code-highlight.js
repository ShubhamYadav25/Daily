/*
 * Daily. — Code syntax highlighting
 * ------------------------------------------------------------------
 * Turns fenced code (```js, ```curl, ```python, …) into coloured
 * token spans for the scratchpad markdown renderer and the
 * developer-tools code panes. Plain script, no dependencies, works
 * offline; exposes `window.DailyCodeHighlight` with:
 *   tokenize(code, lang) -> [{ text, cls }]   (cls = token class or null)
 *   highlight(code, lang) -> HTML string of escaped <span class="tok-…">
 *   normalizeLang(lang) / LANGUAGES
 * Token colours live in index.html (.tok-kw, .tok-str, …) so dark/light
 * themes stay in one place. Unknown languages fall back to a generic
 * scanner, so any ```lang still gets coloured instead of plain text.
 */
(function () {
    'use strict';

    /* ── helpers ────────────────────────────────────────────────── */

    function pushTok(tokens, text, cls) {
        if (!text) return;
        cls = cls || null;
        var last = tokens[tokens.length - 1];
        if (last && last.cls === cls) last.text += text;
        else tokens.push({ text: text, cls: cls });
    }

    function escapeHtml(text) {
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function setOf(words) {
        var out = {};
        String(words).split(/\s+/).forEach(function (word) { if (word) out[word] = true; });
        return out;
    }

    function mergeSets() {
        var out = {};
        for (var i = 0; i < arguments.length; i++) {
            var src = arguments[i];
            for (var key in src) if (Object.prototype.hasOwnProperty.call(src, key)) out[key] = true;
        }
        return out;
    }

    function skipQuoted(code, start, quote) {
        var i = start + 1, n = code.length;
        while (i < n) {
            var ch = code[i];
            if (ch === '\\') { i += 2; continue; }
            if (ch === quote) return i + 1;
            if (ch === '\n' && quote !== '`') return i;
            i++;
        }
        return n;
    }

    /* Index of the matching close for the bracket at openIdx, or -1. */
    function findMatching(code, openIdx, open, close) {
        var depth = 0, i = openIdx, n = code.length;
        while (i < n) {
            var ch = code[i];
            if (ch === '\'' || ch === '"' || ch === '`') { i = skipQuoted(code, i, ch); continue; }
            if (ch === '/' && code[i + 1] === '/') { var eol = code.indexOf('\n', i); i = eol < 0 ? n : eol; continue; }
            if (ch === '/' && code[i + 1] === '*') { var end = code.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; continue; }
            if (ch === open) depth++;
            else if (ch === close) { depth--; if (depth === 0) return i; }
            i++;
        }
        return -1;
    }

    function scanQuoted(code, start, quote, opts) {
        opts = opts || {};
        var i = start + 1, n = code.length;
        while (i < n) {
            var ch = code[i];
            if (opts.escape !== false && ch === '\\') { i += 2; continue; }
            if (ch === quote) {
                if (opts.doubleIt && code[i + 1] === quote) { i += 2; continue; }
                return i + 1;
            }
            if (ch === '\n' && !opts.multiline && quote !== '`') return i;
            i++;
        }
        return n;
    }

    /* ── language names ─────────────────────────────────────────── */

    var ALIASES = {
        js: 'javascript', mjs: 'javascript', cjs: 'javascript', node: 'javascript', nodejs: 'javascript',
        ts: 'typescript', mts: 'typescript', cts: 'typescript',
        py: 'python', py3: 'python', python3: 'python',
        sh: 'bash', zsh: 'bash', fish: 'bash', shell: 'bash', console: 'bash', terminal: 'bash', shellsession: 'bash',
        yml: 'yaml', md: 'markdown', mkd: 'markdown',
        htm: 'html', xhtml: 'html', svg: 'xml',
        'c++': 'cpp', cc: 'cpp', cxx: 'cpp', 'c#': 'csharp', cs: 'csharp',
        golang: 'go', rs: 'rust', rb: 'ruby', pl: 'perl', pm: 'perl',
        ps1: 'powershell', ps: 'powershell', pwsh: 'powershell',
        bat: 'cmd', batch: 'cmd', dos: 'cmd',
        txt: 'text', plain: 'text', plaintext: 'text', log: 'text',
        jsonc: 'json', json5: 'json',
        gql: 'graphql', hpp: 'cpp', hh: 'cpp', hxx: 'cpp',
        kt: 'kotlin', kts: 'kotlin', env: 'toml', dotenv: 'toml', ini: 'toml', cfg: 'toml', conf: 'toml',
        vue: 'vue', svelte: 'svelte', astro: 'markup'
    };

    var LANGUAGES = [
        'bash', 'c', 'cpp', 'csharp', 'css', 'curl', 'dart', 'diff', 'dockerfile', 'go', 'graphql', 'groovy',
        'html', 'http', 'ini', 'java', 'javascript', 'json', 'json5', 'jsx', 'kotlin', 'less', 'lua', 'makefile',
        'markdown', 'objectivec', 'perl', 'php', 'powershell', 'cmd', 'python', 'regex', 'ruby', 'rust', 'sass',
        'scala', 'scss', 'sql', 'svelte', 'swift', 'tex', 'toml', 'tsx', 'typescript', 'vue', 'xml', 'yaml',
        'r', 'text', 'generic'
    ];

    var KNOWN = mergeSets(setOf(LANGUAGES.join(' ')), (function () {
        var o = {}; LANGUAGES.forEach(function (l) { o[l] = true; }); return o;
    }()));

    function normalizeLang(lang) {
        var raw = String(lang == null ? '' : lang).trim().toLowerCase();
        if (!raw) return '';
        raw = raw.replace(/^\./, '').split(/\s+/)[0].replace(/\{[^}]*\}$/, '');
        if (ALIASES[raw]) return ALIASES[raw];
        if (raw === 'objectivec' || raw === 'objc') return 'objectivec';
        var noDash = raw.replace(/-/g, '');
        if (ALIASES[noDash]) return ALIASES[noDash];
        return raw;
    }

    /* ── keyword sets ───────────────────────────────────────────── */

    var JS_KW = 'await break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return super switch throw try typeof var void while with yield async from as static get set enum abstract implements interface declare readonly namespace is keyof infer';
    var JS_TYPES = 'string number boolean any unknown never object symbol bigint undefined void';
    var JS_CONST = 'true false null undefined this NaN Infinity';
    var JS_BUILTIN = 'console Math JSON Object Array String Number Boolean Promise Symbol Error Map Set WeakMap WeakSet Date RegExp parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI require module exports process window document globalThis fetch setTimeout setInterval clearTimeout clearInterval queueMicrotask Reflect Proxy Intl URL URLSearchParams Buffer';
    var JAVA_KW = 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record sealed permits yield';
    var C_KW = 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Atomic _Generic _Noreturn _Static_assert _Thread_local';
    var CPP_KW = 'alignas alignof and and_eq asm auto bitand bitor bool catch class compl concept consteval constexpr constinit const_cast continue delete dynamic_cast explicit export false friend goto mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected public reinterpret_cast requires static_assert static_cast template this throw true try typeid typename using virtual wchar_t xor xor_eq override final co_await co_return co_yield';
    var CSHARP_KW = 'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while add alias ascending async await by descending dynamic equals from get global group into join let nameof on orderby partial remove select set value where yield record init with not and or when';
    var GO_KW = 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var';
    var GO_TYPES = 'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any comparable';
    var GO_BUILTIN = 'append cap close complex copy delete imag len make new panic print println real recover';
    var RUST_KW = 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while become macro_override priv typeof unsized virtual yield try union boxed';
    var KOTLIN_KW = 'actual abstract annotation as break by catch class companion const constructor continue crossinline data do dynamic else enum expect external false final finally for fun get if implements import in infix init inline inner interface internal is it lateinit nested null object open operator out override package private protected public reified return sealed set super suspend tailrec this throw to trait true try typealias typeof val var vararg when while';
    var SWIFT_KW = 'associatedtype break case catch class continue convenience default defer deinit do else enum extension fileprivate final for func guard if import indirect init inout internal let mutating nil nonmutating open operator optional override postfix precedencegroup private protocol public repeat required rethrows return self Self static struct subscript super switch throw throws true try typealias var while where while true false actor async await some any discardableResult';
    var SCALA_KW = 'abstract case catch class def do else extends false final finally for forSome if implicit import lazy match new null object override package private protected return sealed super this throw trait try true type val var while with yield enum then given transparent opaque inline using derives extension';
    var PYTHON_KW = 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case';
    var PYTHON_TYPES = 'int str float bool list dict set tuple frozenset bytes bytearray complex object type';
    var PYTHON_BUILTIN = 'print len range open enumerate zip map filter sum min max abs isinstance id repr sorted reversed any all iter next round format input divmod pow callable vars locals globals getattr setattr hasattr property staticmethod classmethod int float str bool list dict set tuple Exception ValueError TypeError KeyError IndexError RuntimeError AssertionError';
    var RUBY_KW = 'alias and begin BEGIN break case class def defined do else elsif end END ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield puts print gets lambda proc raise require require_relative attr_accessor attr_reader attr_writer loop tap freeze dup clone respond_to';
    var PERL_KW = 'sub my local our return if else elsif unless while until for foreach next last redo package use require print say given when default state bless ref scalar shift pop push splice split join substr length defined undef exists delete bless tied untied';
    var LUA_KW = 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while pairs ipairs tostring tonumber print require pcall xpcall error assert select rawget rawset setmetatable getmetatable next rawequal type';
    var R_KW = 'if else repeat while function for in next break TRUE FALSE NULL Inf NA NaN NA_integer_ NA_real_ NA_complex_ NA_character_ library require install.packages c data.frame attach detach source setwd getwd print cat paste sprintf length nrow ncol head tail summary plot mean median sd sum min max';
    var PHP_KW = 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public require require_once return static switch throw trait try unset use var while xor yield from int float bool string true false null void iterable object mixed resource numeric parent self';
    var SQL_KW = 'select from where insert into values update delete set create table alter drop add column primary key foreign references not null and or in is like between exists case when then else end join left right inner outer full cross on group by order asc desc limit offset having distinct union all as begin commit rollback transaction truncate grant revoke index view if cascade restrict default check constraint unique';
    var SQL_TYPES = 'int integer bigint smallint tinyint decimal numeric float real double varchar char text boolean date time timestamp datetime serial bigserial blob clob';
    var GRAPHQL_KW = 'query mutation subscription fragment on scalar type enum input interface union extends schema directive repeatable implements include skip deprecated specifiedBy';
    var SHELL_KW = 'if then else elif fi for while until do done case esac in function select time coproc local declare typeset readonly export source eval exec exit return shift set unset trap';
    var DOCKER_KW = 'FROM RUN CMD COPY ADD ENTRYPOINT VOLUME USER WORKDIR ARG LABEL EXPOSE ENV SHELL HEALTHCHECK STOPSIGNAL ON MAINTAINER';

    var COMMON_KW = mergeSets(setOf(JS_KW + ' ' + JAVA_KW + ' ' + PYTHON_KW),
        setOf('func fun fn def var let const sub package import return if else for while class interface struct enum switch catch try throw new delete typeof in of is as do extends implements'));
    var COMMON_BUILTIN = mergeSets(setOf(JS_BUILTIN), setOf(PYTHON_BUILTIN), setOf(GO_BUILTIN));

    /* ── generic scanner configs ────────────────────────────────── */

    function clikeConfig(extra) {
        var cfg = {
            keywords: setOf(JS_KW), types: setOf(JS_TYPES), constants: setOf(JS_CONST), builtins: setOf(JS_BUILTIN),
            lineComments: ['//'], blockComments: [['/*', '*/']], quotes: '"\'`',
            regexLiteral: true, template: true, pascalTypes: true, upperConst: true, objectKeys: true
        };
        if (extra) for (var k in extra) cfg[k] = extra[k];
        return cfg;
    }

    function scriptConfig(extra) {
        var cfg = {
            keywords: setOf(PYTHON_KW), types: setOf(PYTHON_TYPES), constants: setOf('True False None true false null nil'),
            builtins: setOf(PYTHON_BUILTIN), lineComments: ['#'], blockComments: [],
            quotes: '"\'', tripleQuotes: true, decorators: true, stringPrefixes: true,
            pascalTypes: true, upperConst: false
        };
        if (extra) for (var k in extra) cfg[k] = extra[k];
        return cfg;
    }

    function configFor(lang) {
        switch (lang) {
            case 'javascript': return clikeConfig();
            case 'jsx': return clikeConfig({ jsx: true });
            case 'typescript': return clikeConfig({ keywords: mergeSets(setOf(JS_KW), setOf('abstract enum implements interface declare namespace readonly keyof infer') ) });
            case 'tsx': return clikeConfig({ jsx: true });
            case 'java': return clikeConfig({ keywords: setOf(JAVA_KW), types: mergeSets(setOf('String Object Integer Long Boolean Double Float Character Byte Short Void List Map Set Optional'), setOf('boolean byte char double float int long short void')), constants: setOf('true false null'), builtins: setOf('System Math'), regexLiteral: false, template: false });
            case 'c': return clikeConfig({ keywords: setOf(C_KW), types: {}, constants: setOf('true false NULL nullptr'), builtins: setOf('printf fprintf sprintf malloc free memcpy strlen strcpy'), regexLiteral: false, template: false, directives: true, quotes: '"\'' });
            case 'cpp': return clikeConfig({ keywords: mergeSets(setOf(C_KW), setOf(CPP_KW)), types: setOf('size_t wchar_t char16_t char32_t std string vector map set'), constants: setOf('true false null nullptr'), builtins: setOf('printf cout cerr cin endl'), regexLiteral: false, template: false, directives: true, quotes: '"\'' });
            case 'objectivec': return clikeConfig({ keywords: mergeSets(setOf(C_KW), setOf('@interface @implementation @end @property @synthesize @selector YES NO nil')), types: {}, constants: setOf('YES NO nil true false NULL'), regexLiteral: false, template: false, directives: true, quotes: '"\'' });
            case 'csharp': return clikeConfig({ keywords: setOf(CSHARP_KW), types: setOf('string int bool byte sbyte short ushort uint long ulong float double decimal char object var dynamic void'), constants: setOf('true false null'), builtins: setOf('Console Math Convert'), regexLiteral: false, template: true, decorators: true, quotes: '"\'`' });
            case 'go': return clikeConfig({ keywords: setOf(GO_KW), types: setOf(GO_TYPES), constants: setOf('true false nil iota'), builtins: setOf(GO_BUILTIN), regexLiteral: false, template: true, quotes: '"\'`', pascalTypes: false });
            case 'rust': return clikeConfig({ keywords: setOf(RUST_KW), types: setOf('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box'), constants: setOf('true false'), builtins: setOf('Some None Ok Err'), regexLiteral: false, template: false, hashBrackets: true, quotes: '"\'', macroBang: true });
            case 'kotlin': return clikeConfig({ keywords: setOf(KOTLIN_KW), types: setOf('Int Long Short Byte Double Float Boolean Char String Any Unit Nothing List Map Set'), constants: setOf('true false null this super'), builtins: setOf('println print'), regexLiteral: false, template: true });
            case 'scala': return clikeConfig({ keywords: setOf(SCALA_KW), types: setOf('Int Long Short Byte Double Float Boolean Char String Any Unit Nothing List Map Set Seq Option'), constants: setOf('true false null'), builtins: setOf('println'), regexLiteral: false, template: true });
            case 'swift': return clikeConfig({ keywords: setOf(SWIFT_KW), types: setOf('Int Double Float Bool String Character Array Dictionary Set'), constants: setOf('true false nil self Self'), builtins: setOf('print'), regexLiteral: false, template: true });
            case 'groovy': return clikeConfig({ keywords: mergeSets(setOf(JAVA_KW), setOf('def trait as in')) , types: {}, constants: setOf('true false null'), regexLiteral: true, template: true });
            case 'dart': return clikeConfig({ keywords: mergeSets(setOf(JS_KW), setOf('required factory covariant extension late base final sealed mixin')), types: setOf('int double num bool String List Map Set dynamic void Object'), constants: setOf('true false null this'), regexLiteral: false, template: true });
            case 'php': return clikeConfig({ keywords: setOf(PHP_KW), types: setOf('int float bool string array void iterable object mixed'), constants: setOf('true false null'), builtins: setOf('echo print_r var_dump count strlen'), lineComments: ['//', '#'], regexLiteral: true, template: false, vars: true, quotes: '"\'', pascalTypes: false });
            case 'python': return scriptConfig();
            case 'ruby': return scriptConfig({ keywords: setOf(RUBY_KW), types: {}, constants: setOf('true false nil self'), builtins: {}, vars: true, quotes: '"\'`', tripleQuotes: false, regexLiteral: true });
            case 'perl': return scriptConfig({ keywords: setOf(PERL_KW), types: {}, constants: setOf('undef'), builtins: {}, vars: true, quotes: '"\'', regexLiteral: true, tripleQuotes: false });
            case 'lua': return scriptConfig({ keywords: setOf(LUA_KW), types: {}, constants: setOf('true false nil'), builtins: setOf('pairs ipairs tostring tonumber print require pcall'), quotes: '"\'', tripleQuotes: false, lineComments: ['--'], blockComments: [['--[[', ']]']] });
            case 'r': return scriptConfig({ keywords: setOf(R_KW), types: {}, constants: setOf('TRUE FALSE NULL'), builtins: {}, quotes: '"\'', tripleQuotes: false });
            case 'sql': return { sql: true, keywords: setOf(SQL_KW), types: setOf(SQL_TYPES), constants: {}, builtins: {}, lineComments: ['--'], blockComments: [['/*', '*/']], quotes: '"\'`', doubleIt: true, sqlVars: true };
            case 'graphql': return clikeConfig({ keywords: setOf(GRAPHQL_KW), types: {}, constants: setOf('true false null'), builtins: {}, regexLiteral: false, template: false, lineComments: ['#'], blockComments: [], quotes: '"', pascalTypes: true, objectKeys: false });
            case 'css': return { css: true, keywords: setOf('important'), types: {}, constants: {}, builtins: {}, lineComments: [], blockComments: [['/*', '*/']], quotes: '"\'', cssUnits: true };
            case 'scss': return { css: true, scss: true, keywords: setOf('important'), types: {}, constants: {}, builtins: {}, lineComments: ['//'], blockComments: [['/*', '*/']], quotes: '"\'', cssUnits: true, vars: true };
            case 'less': return { css: true, scss: true, keywords: setOf('important'), types: {}, constants: {}, builtins: {}, lineComments: ['//'], blockComments: [['/*', '*/']], quotes: '"\'', cssUnits: true, vars: true };
            case 'sass': return { css: true, scss: true, keywords: setOf('important'), types: {}, constants: {}, builtins: {}, lineComments: ['//'], blockComments: [], quotes: '"\'', cssUnits: true, vars: true };
            case 'dockerfile': return { keywords: setOf(DOCKER_KW), types: {}, constants: {}, builtins: {}, lineComments: ['#'], blockComments: [], quotes: '"\'', upperConst: false };
            case 'makefile': return { keywords: setOf('PHONY'), types: {}, constants: {}, builtins: {}, lineComments: ['#'], blockComments: [], quotes: '"\'', vars: true, upperConst: false, propColon: true };
            case 'tex': return { keywords: {}, types: {}, constants: setOf('true false'), builtins: {}, lineComments: ['%'], blockComments: [], quotes: '"\'`', backslashCmd: true };
            case 'generic': return { keywords: COMMON_KW, types: {}, constants: setOf(JS_CONST + ' True False None nil'), builtins: COMMON_BUILTIN, lineComments: ['//', '#', '--'], blockComments: [['/*', '*/'], ['<!--', '-->']], quotes: '"\'`', regexLiteral: true, template: true, pascalTypes: true, upperConst: true, objectKeys: true };
            default: return { keywords: COMMON_KW, types: {}, constants: setOf(JS_CONST + ' True False None nil'), builtins: COMMON_BUILTIN, lineComments: ['//', '#', '--'], blockComments: [['/*', '*/'], ['<!--', '-->']], quotes: '"\'`', regexLiteral: true, template: true, pascalTypes: true, upperConst: true, objectKeys: true };
        }
    }

    /* ── generic scanner ────────────────────────────────────────── */

    var WORD_RE = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
    var NUM_RE = /(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*)(?:\.[\d_]+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)n?/y;
    var REGEX_ALLOWED_WORDS = setOf('return typeof case in of new delete void instanceof yield await else do throw');
    var HEX_COLOR_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F\w])/y;

    function regexAllowed(prev) {
        if (!prev) return true;
        if (prev.kind === 'word') return !!REGEX_ALLOWED_WORDS[prev.text];
        if (prev.kind === 'str' || prev.kind === 'num' || prev.kind === 'regex') return false;
        var t = prev.text;
        return '([{,;:?!=&|+-*%~^<>'.indexOf(t) >= 0;
    }

    function scanTemplate(code, start, tokens, cfg) {
        var n = code.length, i = start + 1, segStart = start;
        while (i < n) {
            var ch = code[i];
            if (ch === '\\') { i += 2; continue; }
            if (ch === '`') { pushTok(tokens, code.slice(segStart, i + 1), 'str'); return i + 1; }
            if (ch === '$' && code[i + 1] === '{') {
                pushTok(tokens, code.slice(segStart, i), 'str');
                pushTok(tokens, '${', 'var');
                var close = findMatching(code, i + 1, '{', '}');
                if (close < 0) {
                    tokenizeGeneric(code.slice(i + 2), cfg, tokens);
                    return n;
                }
                tokenizeGeneric(code.slice(i + 2, close), cfg, tokens);
                pushTok(tokens, '}', 'var');
                segStart = close + 1;
                i = close + 1;
                continue;
            }
            i++;
        }
        pushTok(tokens, code.slice(segStart), 'str');
        return n;
    }

    function scanTag(code, start, tokens, cfg) {
        var n = code.length, i = start;
        pushTok(tokens, '<', 'tag');
        i++;
        if (code[i] === '/') { pushTok(tokens, '/', 'tag'); i++; }
        WORD_RE.lastIndex = i;
        var m = WORD_RE.exec(code);
        var tagName = '';
        if (m) { tagName = m[0]; pushTok(tokens, tagName, 'tag'); i = WORD_RE.lastIndex; while (code[i] === '-' || code[i] === ':') { var m2 = /^[\p{L}\p{N}_:.-]*/uy; m2.lastIndex = i; var rest = m2.exec(code); if (rest && rest[0]) { pushTok(tokens, rest[0], 'tag'); i = m2.lastIndex; } else break; } }
        while (i < n) {
            var ch = code[i];
            if (/\s/.test(ch)) { var ws = i; while (i < n && /\s/.test(code[i])) i++; pushTok(tokens, code.slice(ws, i), null); continue; }
            if (ch === '/' && code[i + 1] === '>') { pushTok(tokens, '/>', 'tag'); return { end: i + 2, tagName: tagName.toLowerCase(), selfClosing: true }; }
            if (ch === '>') { pushTok(tokens, '>', 'tag'); return { end: i + 1, tagName: tagName.toLowerCase(), selfClosing: false }; }
            if (ch === '{') {
                var closeB = findMatching(code, i, '{', '}');
                pushTok(tokens, '{', null);
                if (closeB < 0) { tokenizeGeneric(code.slice(i + 1), cfg || configFor('javascript'), tokens); return { end: n, tagName: tagName.toLowerCase(), selfClosing: false }; }
                tokenizeGeneric(code.slice(i + 1, closeB), cfg || configFor('javascript'), tokens);
                pushTok(tokens, '}', null);
                i = closeB + 1;
                continue;
            }
            var attrStart = i;
            while (i < n && !/[\s=/>]/.test(code[i])) i++;
            if (i > attrStart) pushTok(tokens, code.slice(attrStart, i), 'attr');
            var save = i;
            while (i < n && /\s/.test(code[i])) i++;
            if (code[i] === '=') { pushTok(tokens, code.slice(save, i + 1), null); i++; var ws2 = i; while (i < n && /\s/.test(code[i])) i++; pushTok(tokens, code.slice(ws2, i), null); }
            else { pushTok(tokens, code.slice(save, i), null); continue; }
            if (code[i] === '"' || code[i] === '\'') { var q = code[i]; var endQ = scanQuoted(code, i, q, {}); pushTok(tokens, code.slice(i, endQ), 'str'); i = endQ; }
            else if (code[i] === '{') { continue; }
            else { var vStart = i; while (i < n && !/[\s>]/.test(code[i])) i++; if (i > vStart) pushTok(tokens, code.slice(vStart, i), 'str'); }
        }
        return { end: n, tagName: tagName.toLowerCase(), selfClosing: false };
    }

    function tokenizeGeneric(code, cfg, tokens) {
        var n = code.length, i = 0;
        var prev = null;
        var braceDepth = 0;
        var lineComments = cfg.lineComments || [];
        var blockComments = cfg.blockComments || [];

        function emit(text, cls, kind) {
            pushTok(tokens, text, cls);
            if (text && /\S/.test(text)) prev = { text: text, kind: kind || 'punct' };
        }

        while (i < n) {
            var ch = code[i];

            if (/\s/.test(ch)) { var wsEnd = i + 1; while (wsEnd < n && /\s/.test(code[wsEnd])) wsEnd++; pushTok(tokens, code.slice(i, wsEnd), null); i = wsEnd; continue; }

            var matchedComment = false;
            for (var c = 0; c < blockComments.length && !matchedComment; c++) {
                var bc = blockComments[c];
                if (code.indexOf(bc[0], i) === i) {
                    var bcEnd = code.indexOf(bc[1], i + bc[0].length);
                    var bcStop = bcEnd < 0 ? n : bcEnd + bc[1].length;
                    emit(code.slice(i, bcStop), 'com', 'com');
                    i = bcStop; matchedComment = true;
                }
            }
            if (matchedComment) continue;

            var isLineComment = false;
            for (var l = 0; l < lineComments.length; l++) {
                var lc = lineComments[l];
                if (code.indexOf(lc, i) === i && (lc !== '#' || cfg.css !== true)) {
                    /* '#' comments must not fire mid-word; token boundaries already ensure this in most langs */
                    var eol = code.indexOf('\n', i);
                    var stop = eol < 0 ? n : eol;
                    emit(code.slice(i, stop), 'com', 'com');
                    i = stop; isLineComment = true; break;
                }
            }
            if (isLineComment) continue;

            if (cfg.css && ch === '#') {
                HEX_COLOR_RE.lastIndex = i;
                var hex = HEX_COLOR_RE.exec(code);
                if (hex) { emit(hex[0], 'num', 'num'); i += hex[0].length; continue; }
            }

            if (cfg.directives && ch === '#') {
                WORD_RE.lastIndex = i + 1;
                var dir = WORD_RE.exec(code);
                if (dir) { emit('#' + dir[0], 'meta', 'word'); i += 1 + dir[0].length; continue; }
            }

            if (cfg.hashBrackets && code.indexOf('#[', i) === i) {
                var hbEnd = code.indexOf(']', i + 2);
                var hbStop = hbEnd < 0 ? n : hbEnd + 1;
                emit(code.slice(i, hbStop), 'deco', 'str');
                i = hbStop; continue;
            }

            if (cfg.tripleQuotes && (code.indexOf("'''", i) === i || code.indexOf('"""', i) === i)) {
                var tq = code.substr(i, 3);
                var tqEnd = code.indexOf(tq, i + 3);
                var tqStop = tqEnd < 0 ? n : tqEnd + 3;
                emit(code.slice(i, tqStop), 'str', 'str');
                i = tqStop; continue;
            }

            /* string prefixes: r".." f'..' b".." (python) */
            if (cfg.stringPrefixes && /[rbfu]/i.test(ch)) {
                var pm = /^[rbfu]{1,2}/i.exec(code.slice(i, i + 3));
                if (pm && (code[i + pm[0].length] === '"' || code[i + pm[0].length] === '\'')) {
                    var pq = code[i + pm[0].length];
                    var pEnd = scanQuoted(code, i + pm[0].length, pq, { multiline: true });
                    emit(code.slice(i, pEnd), 'str', 'str');
                    i = pEnd; continue;
                }
            }

            if (cfg.quotes && cfg.quotes.indexOf(ch) >= 0) {
                if (ch === '`' && cfg.template) {
                    var tStart = tokens.length;
                    var tEnd = scanTemplate(code, i, tokens, cfg);
                    /* scanTemplate pushed directly; update prev */
                    prev = { text: code.slice(i, tEnd), kind: 'str' };
                    i = tEnd;
                    if (tokens.length === tStart) pushTok(tokens, code.slice(i, i), null); /* noop keep shape */
                    continue;
                }
                var qEnd = scanQuoted(code, i, ch, { doubleIt: !!cfg.doubleIt, multiline: !!cfg.tripleQuotes });
                emit(code.slice(i, qEnd), 'str', 'str');
                i = qEnd; continue;
            }

            if (cfg.sql && (ch === '"' || ch === '`')) {
                var sEnd = scanQuoted(code, i, ch, { doubleIt: true });
                emit(code.slice(i, sEnd), 'str', 'str');
                i = sEnd; continue;
            }

            if (cfg.regexLiteral && ch === '/' && code[i + 1] !== '/' && code[i + 1] !== '*' && regexAllowed(prev)) {
                var j = i + 1, inClass = false, okRegex = false;
                while (j < n) {
                    var rc = code[j];
                    if (rc === '\\') { j += 2; continue; }
                    if (rc === '\n') break;
                    if (rc === '[') inClass = true;
                    else if (rc === ']') inClass = false;
                    else if (rc === '/' && !inClass) { j++; while (j < n && /[a-z]/i.test(code[j])) j++; okRegex = true; break; }
                    j++;
                }
                if (okRegex) { emit(code.slice(i, j), 'regex', 'regex'); i = j; continue; }
            }

            if (cfg.css && ch === '@') {
                WORD_RE.lastIndex = i + 1;
                var at = WORD_RE.exec(code);
                if (at) { emit('@' + at[0], 'meta', 'word'); i += 1 + at[0].length; continue; }
            }

            if (cfg.decorators && ch === '@' && i + 1 < n && /[\p{L}_]/u.test(code[i + 1])) {
                var dEnd = i + 1;
                while (dEnd < n && /[\p{L}\p{N}_.:]/.test(code[dEnd])) dEnd++;
                emit(code.slice(i, dEnd), 'deco', 'word');
                i = dEnd; continue;
            }

            if (cfg.vars && ch === '$') {
                var vm2 = /^\$\{[^}]*\}|\$[A-Za-z_][\w]*|\$\d+|\$[@*#?$!-]/y;
                vm2.lastIndex = i;
                var v = vm2.exec(code);
                if (v) { emit(v[0], 'var', 'var'); i += v[0].length; continue; }
            }

            if (cfg.sqlVars) {
                if (ch === ':' && code[i + 1] === ':') { emit('::', 'op', 'op'); i += 2; continue; }
                if (ch === ':' || ch === '@') {
                    var sm = (ch === ':' ? /^:[A-Za-z_][\w]*/y : /^@[A-Za-z_][\w]*/y);
                    sm.lastIndex = i;
                    var sv = sm.exec(code);
                    if (sv) { emit(sv[0], 'var', 'var'); i += sv[0].length; continue; }
                }
                if (ch === '$' && /\d/.test(code[i + 1] || '')) {
                    var sn = /^\$\d+/y; sn.lastIndex = i; var snv = sn.exec(code);
                    emit(snv[0], 'var', 'var'); i += snv[0].length; continue;
                }
            }

            if (cfg.backslashCmd && ch === '\\') {
                WORD_RE.lastIndex = i + 1;
                var bc2 = WORD_RE.exec(code);
                if (bc2) { emit('\\' + bc2[0], 'deco', 'word'); i += 1 + bc2[0].length; continue; }
            }

            NUM_RE.lastIndex = i;
            var num = NUM_RE.exec(code);
            if (num && (/\d/.test(ch) || (ch === '.' && /\d/.test(code[i + 1] || '')))) {
                var numText = num[0];
                var numEnd = i + numText.length;
                if (cfg.cssUnits) {
                    var unit = /^[a-zA-Z%]+/.exec(code.slice(numEnd));
                    if (unit) { numText += unit[0]; numEnd += unit[0].length; }
                }
                emit(numText, 'num', 'num');
                i = numEnd; continue;
            }

            if (cfg.jsx && ch === '<' && (/[A-Za-z]/.test(code[i + 1] || '') || (code[i + 1] === '/' && /[A-Za-z]/.test(code[i + 2] || '')))) {
                var beforePrev = prev;
                var tagRes = scanTag(code, i, tokens, cfg);
                prev = { text: '>', kind: 'punct' };
                i = tagRes.end;
                continue;
            }

            WORD_RE.lastIndex = i;
            var wordMatch = WORD_RE.exec(code);
            if (wordMatch) {
                var word = wordMatch[0];
                var wEnd = WORD_RE.lastIndex;
                var cls = null;
                var probe = wEnd;
                while (probe < n && (code[probe] === ' ' || code[probe] === '\t')) probe++;
                var nextCh = code[probe] || '';
                var lookup = cfg.sql ? word.toLowerCase() : word;
                if (cfg.constants && cfg.constants[word]) cls = 'const';
                else if (cfg.keywords && cfg.keywords[lookup]) cls = 'kw';
                else if (cfg.types && cfg.types[word]) cls = 'type';
                else if (cfg.builtins && cfg.builtins[word]) cls = 'builtin';
                else if (cfg.yamlKeys && nextCh === ':') cls = 'prop';
                else if (cfg.css && braceDepth > 0 && nextCh === ':') cls = 'prop';
                else if (cfg.objectKeys && nextCh === ':' && prev && (prev.text === '{' || prev.text === ',')) cls = 'prop';
                else if (cfg.macroBang && code[wEnd] === '!') cls = 'fn';
                else if (nextCh === '(' || code[wEnd] === '(') cls = 'fn';
                else if (cfg.pascalTypes && /^[A-Z][A-Za-z0-9]*$/.test(word) && /[a-z]/.test(word)) cls = 'type';
                else if (cfg.upperConst && /^[A-Z][A-Z0-9_]+$/.test(word)) cls = 'const';
                else if (cfg.css && braceDepth === 0 && nextCh === ':') cls = 'type';
                emit(word, cls, 'word');
                i = wEnd;
                continue;
            }

            if (ch === '{') braceDepth++;
            else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);

            if ('+-*/%=<>!&|^~?'.indexOf(ch) >= 0) emit(ch, 'op', 'op');
            else emit(ch, null, 'punct');
            i++;
        }
        return tokens;
    }

    /* ── JSON scanner ───────────────────────────────────────────── */

    function tokenizeJson(code, tokens) {
        var n = code.length, i = 0;
        while (i < n) {
            var ch = code[i];
            if (/\s/.test(ch)) { var e = i + 1; while (e < n && /\s/.test(code[e])) e++; pushTok(tokens, code.slice(i, e), null); i = e; continue; }
            if (ch === '"' || ch === '\'') {
                var end = scanQuoted(code, i, ch, { multiline: true });
                var probe = end;
                while (probe < n && /\s/.test(code[probe])) probe++;
                pushTok(tokens, code.slice(i, end), code[probe] === ':' ? 'prop' : 'str');
                i = end; continue;
            }
            NUM_RE.lastIndex = i;
            var num = NUM_RE.exec(code);
            if (num && /-?\d/.test(code.substr(i, 2))) { var nEnd = i + num[0].length; pushTok(tokens, code.slice(i, nEnd), 'num'); i = nEnd; continue; }
            if (ch === '-' && /\d/.test(code[i + 1] || '')) {
                NUM_RE.lastIndex = i + 1;
                var nn = NUM_RE.exec(code);
                pushTok(tokens, '-' + nn[0], 'num'); i += 1 + nn[0].length; continue;
            }
            WORD_RE.lastIndex = i;
            var wm = WORD_RE.exec(code);
            if (wm) {
                var w = wm[0];
                var cls = (w === 'true' || w === 'false' || w === 'null') ? 'const' : null;
                if (!cls) { var p2 = WORD_RE.lastIndex; while (p2 < n && /\s/.test(code[p2])) p2++; if (code[p2] === ':') cls = 'prop'; }
                pushTok(tokens, w, cls);
                i = WORD_RE.lastIndex; continue;
            }
            pushTok(tokens, ch, null);
            i++;
        }
        return tokens;
    }

    /* ── markup scanner ─────────────────────────────────────────── */

    function tokenizeMarkup(code, tokens, lang) {
        var n = code.length, i = 0;
        var jsCfg = configFor('javascript');
        var cssCfg = configFor('css');
        while (i < n) {
            if (code.indexOf('<!--', i) === i) {
                var cEnd = code.indexOf('-->', i + 4);
                var cStop = cEnd < 0 ? n : cEnd + 3;
                pushTok(tokens, code.slice(i, cStop), 'com');
                i = cStop; continue;
            }
            if ((lang === 'vue' || lang === 'svelte') && code.indexOf('{{', i) === i) {
                var close = findMatching(code, i + 1, '{', '}');
                pushTok(tokens, '{{', 'var');
                if (close < 0) { tokenizeGeneric(code.slice(i + 2), jsCfg, tokens); i = n; }
                else { tokenizeGeneric(code.slice(i + 2, close - 1 >= i + 2 ? close - 1 : close), jsCfg, tokens); pushTok(tokens, '}}', 'var'); i = close + 1; }
                continue;
            }
            if (code[i] === '<') {
                var nxt = code[i + 1] || '';
                if (nxt === '!' || nxt === '?') {
                    var mEnd = code.indexOf('>', i);
                    var mStop = mEnd < 0 ? n : mEnd + 1;
                    pushTok(tokens, code.slice(i, mStop), 'meta');
                    i = mStop; continue;
                }
                if (/[A-Za-z]/.test(nxt) || (nxt === '/' && /[A-Za-z]/.test(code[i + 2] || ''))) {
                    var res = scanTag(code, i, tokens, jsCfg);
                    i = res.end;
                    if (!res.selfClosing && (res.tagName === 'script' || res.tagName === 'style')) {
                        var closeTag = '</' + res.tagName;
                        var idx = code.toLowerCase().indexOf(closeTag, i);
                        var innerEnd = idx < 0 ? n : idx;
                        if (innerEnd > i) {
                            if (res.tagName === 'script') tokenizeGeneric(code.slice(i, innerEnd), jsCfg, tokens);
                            else tokenizeGeneric(code.slice(i, innerEnd), cssCfg, tokens);
                        }
                        i = innerEnd;
                    }
                    continue;
                }
            }
            var runEnd = i + 1;
            while (runEnd < n && code[runEnd] !== '<' && !((lang === 'vue' || lang === 'svelte') && code.indexOf('{{', runEnd) === runEnd)) runEnd++;
            pushTok(tokens, code.slice(i, runEnd), null);
            i = runEnd;
        }
        return tokens;
    }

    /* ── shell / curl scanner ───────────────────────────────────── */

    var SHELL_STOP = /[\s;|&<>()'"`$#\\]/;
    var CURL_VALUE_FLAGS = {
        '-X': 'method', '--request': 'method',
        '-H': 'header', '--header': 'header',
        '-d': 'data', '--data': 'data', '--data-raw': 'data', '--data-binary': 'data', '--data-urlencode': 'data', '--data-ascii': 'data', '--json': 'data',
        '-u': 'user', '--user': 'user',
        '--url': 'url',
        '-o': 'file', '--output': 'file', '-O': 'file',
        '-e': 'url', '--referer': 'url',
        '-A': 'generic', '--user-agent': 'generic',
        '-b': 'generic', '--cookie': 'generic',
        '-c': 'file', '--cookie-jar': 'file',
        '-T': 'file', '--upload-file': 'file',
        '-F': 'data', '--form': 'data'
    };

    function isUrlText(text) {
        return /^https?:\/\/[^\s'"]+$/.test(text) || /^www\.[^\s'"]+$/.test(text);
    }

    function scanShellQuoted(code, start, tokens, opts) {
        var quote = code[start], n = code.length, i = start;
        if (quote === '\'') {
            var end = code.indexOf('\'', start + 1);
            var stop = end < 0 ? n : end + 1;
            pushTok(tokens, code.slice(start, stop), 'str');
            return stop;
        }
        pushTok(tokens, '"', 'str');
        i = start + 1;
        while (i < n) {
            var ch = code[i];
            if (ch === '\\' && i + 1 < n) { pushTok(tokens, code.slice(i, i + 2), 'str'); i += 2; continue; }
            if (ch === '"') { pushTok(tokens, '"', 'str'); return i + 1; }
            if (ch === '$') {
                var consumed = scanShellVar(code, i, tokens);
                if (consumed > i) { i = consumed; continue; }
            }
            pushTok(tokens, ch, 'str');
            i++;
        }
        return n;
    }

    function scanShellVar(code, start, tokens) {
        var matched = /^\$\{[^}]*\}|\$[A-Za-z_][\w]*|\$\d+|\$[@*#?$!-]/y;
        matched.lastIndex = start;
        var m = matched.exec(code);
        if (m) { pushTok(tokens, m[0], 'var'); return start + m[0].length; }
        if (code[start + 1] === '(') {
            var close = findMatching(code, start + 1, '(', ')');
            pushTok(tokens, '$(', 'var');
            if (close < 0) { tokenizeShell(code.slice(start + 2), {}, tokens); return code.length; }
            tokenizeShell(code.slice(start + 2, close), {}, tokens);
            pushTok(tokens, ')', 'var');
            return close + 1;
        }
        return start;
    }

    function tokenizeShell(code, opts, tokens) {
        opts = opts || {};
        var isCurl = !!opts.curl;
        var isPs = !!opts.powershell;
        var isCmd = !!opts.cmd;
        var n = code.length, i = 0;
        var commandPos = true;
        var atLineStart = true;
        var expect = null; /* curl: what the next value is */
        var firstWord = true;

        while (i < n) {
            var ch = code[i];

            if (/\s/.test(ch)) {
                var e = i + 1;
                while (e < n && /\s/.test(code[e])) e++;
                var slice = code.slice(i, e);
                pushTok(tokens, slice, null);
                if (slice.indexOf('\n') >= 0) { commandPos = true; atLineStart = true; }
                i = e; continue;
            }

            if (ch === '#' && (opts.hashComments !== false) && (atLineStart || commandPos || code[i - 1] === ' ' || code[i - 1] === '\t' || code[i - 1] === ';')) {
                var eol = code.indexOf('\n', i);
                var stop = eol < 0 ? n : eol;
                pushTok(tokens, code.slice(i, stop), 'com');
                i = stop; continue;
            }

            if (isCmd && code.indexOf('REM ', i) === i) {
                var eol2 = code.indexOf('\n', i);
                var stop2 = eol2 < 0 ? n : eol2;
                pushTok(tokens, code.slice(i, stop2), 'com');
                i = stop2; continue;
            }

            if (ch === '\\' && code[i + 1] === '\n') { pushTok(tokens, '\\\n', null); i += 2; commandPos = atLineStart ? commandPos : commandPos; continue; }
            if (ch === '^' && isCmd && i + 1 < n) { pushTok(tokens, code.slice(i, i + 2), null); i += 2; continue; }

            if (ch === '%' && isCmd) {
                var cv = /^%[A-Za-z_][\w]*%/.exec(code.slice(i));
                if (cv) { pushTok(tokens, cv[0], 'var'); i += cv[0].length; atLineStart = false; continue; }
            }

            if (ch === '$') {
                var vEnd = scanShellVar(code, i, tokens);
                if (vEnd > i) { i = vEnd; atLineStart = false; commandPos = false; firstWord = false; continue; }
            }

            if (ch === '\'' || ch === '"') {
                if (isCurl && ch === '\'') {
                    var rawEnd = scanQuoted(code, i, '\'', { escape: false, multiline: true });
                    var raw = code.slice(i, rawEnd);
                    var inner = raw.length > 1 && raw[raw.length - 1] === '\'' ? raw.slice(1, -1) : raw.slice(1);
                    var closed = raw.length > 1 && raw[raw.length - 1] === '\'';
                    if (expect === 'header') {
                        var colon = inner.indexOf(':');
                        if (colon > 0) {
                            pushTok(tokens, "'", 'str');
                            pushTok(tokens, inner.slice(0, colon), 'prop');
                            pushTok(tokens, inner.slice(colon, colon + 1) + ' ', 'str');
                            if (inner.slice(colon + 2).trim()) pushTok(tokens, inner.slice(colon + 2), 'str');
                            else if (inner.length > colon + 1) pushTok(tokens, inner.slice(colon + 1), 'str');
                            if (closed) pushTok(tokens, "'", 'str');
                        } else pushTok(tokens, raw, 'str');
                    } else if (expect === 'data' && /^\s*[[{]/.test(inner)) {
                        pushTok(tokens, "'", 'str');
                        tokenizeJson(inner, tokens);
                        if (closed) pushTok(tokens, "'", 'str');
                    } else if (expect === 'url' || isUrlText(inner)) {
                        pushTok(tokens, "'", 'str');
                        pushTok(tokens, inner, 'url');
                        if (closed) pushTok(tokens, "'", 'str');
                    } else {
                        pushTok(tokens, raw, 'str');
                    }
                    i = rawEnd;
                } else if (isCurl && ch === '"') {
                    var rawEnd2 = scanQuoted(code, i, '"', { multiline: true });
                    var raw2 = code.slice(i, rawEnd2);
                    var inner2 = raw2.length > 1 && raw2[raw2.length - 1] === '"' ? raw2.slice(1, -1) : raw2.slice(1);
                    if (expect === 'data' && /^\s*[[{]/.test(inner2)) {
                        pushTok(tokens, '"', 'str');
                        tokenizeJson(inner2, tokens);
                        if (raw2.length > 1 && raw2[raw2.length - 1] === '"') pushTok(tokens, '"', 'str');
                    } else if (expect === 'url' || isUrlText(inner2)) {
                        pushTok(tokens, '"', 'str');
                        pushTok(tokens, inner2, 'url');
                        if (raw2.length > 1 && raw2[raw2.length - 1] === '"') pushTok(tokens, '"', 'str');
                    } else if (expect === 'header' && inner2.indexOf(':') > 0) {
                        var colon2 = inner2.indexOf(':');
                        pushTok(tokens, '"', 'str');
                        pushTok(tokens, inner2.slice(0, colon2), 'prop');
                        pushTok(tokens, inner2.slice(colon2), 'str');
                        if (raw2.length > 1 && raw2[raw2.length - 1] === '"') pushTok(tokens, '"', 'str');
                    } else {
                        i = scanShellQuoted(code, i, tokens, opts);
                        expect = null; atLineStart = false; commandPos = false; firstWord = false;
                        continue;
                    }
                    i = rawEnd2;
                } else {
                    i = scanShellQuoted(code, i, tokens, opts);
                }
                expect = null; atLineStart = false; commandPos = false; firstWord = false;
                continue;
            }

            if (ch === '`') {
                var bEnd = code.indexOf('`', i + 1);
                var bStop = bEnd < 0 ? n : bEnd + 1;
                pushTok(tokens, code.slice(i, bStop), 'str');
                i = bStop; atLineStart = false; commandPos = false;
                continue;
            }

            var urlMatch = /^https?:\/\/[^\s'";|&<>)]+/.exec(code.slice(i));
            if (urlMatch && (isCurl || commandPos === false || /^https?:\/\//.test(code.slice(i)))) {
                /* bare URL outside quotes: colour everywhere except when it is plain text value already handled */
                if (isCurl || !commandPos) {
                    pushTok(tokens, urlMatch[0], 'url');
                    i += urlMatch[0].length;
                    atLineStart = false; commandPos = false; firstWord = false; expect = null;
                    continue;
                }
            }

            /* flags */
            var flagMatch = null;
            if (ch === '-' && /[A-Za-z-]/.test(code[i + 1] || '')) {
                flagMatch = /^--?[A-Za-z0-9][\w-]*/.exec(code.slice(i));
            } else if (isCmd && ch === '/' && /[A-Za-z]/.test(code[i + 1] || '')) {
                flagMatch = /^\/[A-Za-z][\w-]*/.exec(code.slice(i));
            }
            if (flagMatch) {
                var flagText = flagMatch[0];
                var flagKind = isCurl ? (CURL_VALUE_FLAGS[flagText] || null) : null;
                /* short combined flags like -sS: following flagMatch covers it */
                pushTok(tokens, flagText, 'flag');
                i += flagText.length;
                atLineStart = false; commandPos = false; firstWord = false;
                if (code[i] === '=') {
                    pushTok(tokens, '=', null); i++;
                    if (isCurl) expect = flagKind === 'url' ? 'url' : flagKind;
                } else if (isCurl) {
                    expect = flagKind;
                }
                continue;
            }

            if (';|&<>(){}[]'.indexOf(ch) >= 0) {
                pushTok(tokens, ch, null);
                i++;
                if (ch === ';' || ch === '|' || ch === '&' || ch === '(' || ch === '\n') commandPos = true;
                if (ch === ')') commandPos = false;
                atLineStart = false;
                continue;
            }

            /* assignment NAME= at command position */
            if (commandPos && !isCurl && !isPs && !isCmd) {
                var assign = /^[A-Za-z_][\w]*=/.exec(code.slice(i));
                if (assign) {
                    pushTok(tokens, assign[0].slice(0, -1), 'var');
                    pushTok(tokens, '=', null);
                    i += assign[0].length;
                    atLineStart = false; commandPos = false;
                    continue;
                }
            }

            /* word */
            var wStart = i;
            while (i < n && !SHELL_STOP.test(code[i])) i++;
            if (i === wStart) { pushTok(tokens, ch, null); i++; atLineStart = false; continue; }
            var word = code.slice(wStart, i);
            atLineStart = false;

            if (isCurl) {
                if (firstWord && word === 'curl') {
                    pushTok(tokens, word, 'builtin');
                } else if (expect === 'method' && /^[A-Z]+$/.test(word)) {
                    pushTok(tokens, word, 'kw');
                } else if (expect === 'url' || isUrlText(word)) {
                    pushTok(tokens, word, 'url');
                } else if (expect === 'header') {
                    var hc = word.indexOf(':');
                    if (hc > 0) { pushTok(tokens, word.slice(0, hc), 'prop'); pushTok(tokens, word.slice(hc), null); }
                    else pushTok(tokens, word, null);
                } else if (/^\d+(\.\d+)?$/.test(word)) {
                    pushTok(tokens, word, 'num');
                } else {
                    pushTok(tokens, word, null);
                }
                firstWord = false;
                expect = null;
                commandPos = false;
                continue;
            }

            if (commandPos) {
                if (isPs && /^[A-Za-z]+-[A-Za-z]+$/.test(word)) pushTok(tokens, word, 'builtin');
                else if (SHELL_KW && setOf(SHELL_KW)[word]) pushTok(tokens, word, 'kw');
                else if (word === 'true' || word === 'false') pushTok(tokens, word, 'const');
                else pushTok(tokens, word, 'builtin');
            } else if (word === 'true' || word === 'false') {
                pushTok(tokens, word, 'const');
            } else if (/^\d[\d_]*(\.\d+)?([eE][+-]?\d+)?$/.test(word)) {
                pushTok(tokens, word, 'num');
            } else if (isUrlText(word)) {
                pushTok(tokens, word, 'url');
            } else {
                pushTok(tokens, word, null);
            }
            firstWord = false;
            commandPos = false;
        }
        return tokens;
    }

    /* ── YAML / TOML line scanner ───────────────────────────────── */

    function tokenizeYamlValue(text, tokens, lang) {
        var cfg = lang === 'toml'
            ? { keywords: {}, types: {}, constants: setOf('true false'), builtins: {}, lineComments: ['#'], blockComments: [], quotes: '"\'', pascalTypes: false }
            : { keywords: {}, types: {}, constants: setOf('true false yes no on off null True False'), builtins: {}, lineComments: ['#'], blockComments: [], quotes: '"\'', pascalTypes: false };
        tokenizeGeneric(text, cfg, tokens);
    }

    function tokenizeYaml(code, tokens, lang) {
        var lines = code.split('\n');
        var blockIndent = -1;
        for (var li = 0; li < lines.length; li++) {
            var line = lines[li];
            if (li > 0) pushTok(tokens, '\n', null);
            if (!line) continue;
            var indent = 0;
            while (indent < line.length && line[indent] === ' ') indent++;
            var indentText = line.slice(0, indent);
            var rest = line.slice(indent);
            var trimmed = rest.trim();

            if (blockIndent >= 0 && trimmed && indent > blockIndent) {
                pushTok(tokens, indentText + rest, 'str');
                continue;
            }
            blockIndent = -1;

            if (!trimmed) { pushTok(tokens, line, null); continue; }
            if (rest[0] === '#' || (lang === 'toml' && rest[0] === ';')) { pushTok(tokens, line, 'com'); continue; }

            pushTok(tokens, indentText, null);

            if (lang === 'toml' && rest[0] === '[') {
                var secEnd = rest.indexOf(']');
                if (secEnd >= 0) { pushTok(tokens, rest.slice(0, secEnd + 1), 'meta'); if (rest.slice(secEnd + 1)) tokenizeYamlValue(rest.slice(secEnd + 1), tokens, lang); continue; }
            }

            var markerLen = 0;
            if (rest[0] === '-' && (rest[1] === ' ' || rest.length === 1)) { pushTok(tokens, '- ', null); markerLen = 2; }
            var body = rest.slice(markerLen);
            var bodyIndent = indent + markerLen;

            /* inline comment split (outside quotes, preceded by space) */
            function emitValue(valueText) {
                if (!valueText) return;
                var t = valueText.trim();
                if (t === '|' || t === '>' || t === '|-' || t === '|+' || t === '>-' || t === '>+') {
                    pushTok(tokens, valueText, 'meta');
                    blockIndent = bodyIndent;
                    return;
                }
                tokenizeYamlValue(valueText, tokens, lang);
            }

            if (lang === 'toml') {
                var eq = body.indexOf('=');
                var hashIdx = body.indexOf('#');
                if (eq > 0 && (hashIdx < 0 || eq < hashIdx)) {
                    var key = body.slice(0, eq);
                    var keyTrim = key.replace(/\s+$/, '');
                    var keyTrail = key.slice(keyTrim.length);
                    if (keyTrim) {
                        if (keyTrim[0] === '"' || keyTrim[0] === '\'') {
                            var kEnd = scanQuoted(keyTrim, 0, keyTrim[0], {});
                            pushTok(tokens, keyTrim.slice(0, kEnd), 'str');
                            if (keyTrim.slice(kEnd)) pushTok(tokens, keyTrim.slice(kEnd), 'prop');
                        } else pushTok(tokens, keyTrim, 'prop');
                    }
                    pushTok(tokens, keyTrail + '=', null);
                    emitValue(body.slice(eq + 1));
                    continue;
                }
                emitValue(body);
                continue;
            }

            /* YAML: key: value */
            var keyMatch = /^("[^"]*"|'[^']*'|[^:\s#][^:]*?)(:)(?=\s|$)/.exec(body);
            if (keyMatch && body.indexOf(':') === keyMatch[0].indexOf(':')) {
                var k = keyMatch[1];
                var kPost = body.slice(k.length);
                if (k[0] === '"' || k[0] === '\'') pushTok(tokens, k, 'str');
                else pushTok(tokens, k, 'prop');
                pushTok(tokens, ':', null);
                emitValue(kPost.slice(1));
                continue;
            }
            emitValue(body);
        }
        return tokens;
    }

    /* ── diff scanner ───────────────────────────────────────────── */

    function tokenizeDiff(code, tokens) {
        var lines = code.split('\n');
        for (var i = 0; i < lines.length; i++) {
            if (i > 0) pushTok(tokens, '\n', null);
            var line = lines[i];
            if (!line) continue;
            var cls = null;
            if (/^(diff --git|index |--- |\+\+\+ |Binary )/.test(line)) cls = 'meta';
            else if (line[0] === '@' && line[1] === '@') cls = 'meta';
            else if (line[0] === '+') cls = 'add';
            else if (line[0] === '-') cls = 'del';
            else if (line[0] === '\\') cls = 'com';
            pushTok(tokens, line, cls);
        }
        return tokens;
    }

    /* ── markdown scanner ───────────────────────────────────────── */

    function tokenizeMarkdownInline(text, tokens) {
        var i = 0, n = text.length;
        while (i < n) {
            var ch = text[i];
            if (ch === '`') {
                var close = text.indexOf('`', i + 1);
                if (close >= 0) { pushTok(tokens, text.slice(i, close + 1), 'str'); i = close + 1; continue; }
            }
            if (ch === '[') {
                var closeB = text.indexOf('](', i);
                if (closeB > i) {
                    var closeP = text.indexOf(')', closeB + 2);
                    if (closeP > closeB) {
                        pushTok(tokens, text.slice(i, closeB + 1), null);
                        pushTok(tokens, text.slice(closeB + 1, closeP + 1), 'url');
                        i = closeP + 1; continue;
                    }
                }
            }
            var run = i + 1;
            while (run < n && text[run] !== '`' && text[run] !== '[') run++;
            pushTok(tokens, text.slice(i, run), null);
            i = run;
        }
    }

    function tokenizeMarkdown(code, tokens) {
        var lines = code.split('\n');
        for (var i = 0; i < lines.length; i++) {
            if (i > 0) pushTok(tokens, '\n', null);
            var line = lines[i];
            if (!line) continue;
            var hm = /^(#{1,6})(\s+)(.*)$/.exec(line);
            if (hm) { pushTok(tokens, hm[1] + hm[2], 'kw'); tokenizeMarkdownInline(hm[3], tokens); continue; }
            if (/^```/.test(line)) { pushTok(tokens, line, 'meta'); continue; }
            pushTok(tokens, '', null);
            tokenizeMarkdownInline(line, tokens);
        }
        return tokens;
    }

    /* ── HTTP scanner ───────────────────────────────────────────── */

    function tokenizeHttp(code, tokens) {
        var sepIdx = code.indexOf(/\r?\n\r?\n/);
        /* find blank line */
        var m = /\r?\n\r?\n/.exec(code);
        var head = m ? code.slice(0, m.index) : code;
        var body = m ? code.slice(m.index + m[0].length) : '';
        var headLines = head.split(/\r?\n/);
        for (var i = 0; i < headLines.length; i++) {
            if (i > 0) pushTok(tokens, '\n', null);
            var line = headLines[i];
            if (!line) continue;
            if (/^HTTP\//.test(line)) {
                var hm = /^(HTTP\/[\d.]+)(\s+)(\d{3})(\s+)(.*)$/.exec(line);
                if (hm) { pushTok(tokens, hm[1], 'meta'); pushTok(tokens, hm[2], null); pushTok(tokens, hm[3], 'num'); pushTok(tokens, hm[4] + hm[5], null); continue; }
            }
            if (i === 0 && /^[A-Z]+\s+\S+\s+HTTP\//.test(line)) {
                var rm = /^([A-Z]+)(\s+)(\S+)(\s+)(.*)$/.exec(line);
                if (rm) { pushTok(tokens, rm[1], 'kw'); pushTok(tokens, rm[2], null); pushTok(tokens, rm[3], 'url'); pushTok(tokens, rm[4] + rm[5], 'meta'); continue; }
            }
            var colon = line.indexOf(':');
            if (colon > 0) { pushTok(tokens, line.slice(0, colon), 'prop'); pushTok(tokens, line.slice(colon), null); continue; }
            pushTok(tokens, line, null);
        }
        if (m) {
            pushTok(tokens, m[0], null);
            var trimmed = body.replace(/^\s+/, '');
            if (/^[[{]/.test(trimmed)) tokenizeJson(body, tokens);
            else if (/^</.test(trimmed)) tokenizeMarkup(body, tokens, 'html');
            else tokenizeGeneric(body, configFor('generic'), tokens);
        }
        return tokens;
    }

    /* ── public tokenize ────────────────────────────────────────── */

    function tokenize(code, langInput) {
        var codeText = String(code == null ? '' : code);
        var tokens = [];
        if (!codeText) return tokens;
        var lang = normalizeLang(langInput);

        if (lang === 'text') { pushTok(tokens, codeText, null); return tokens; }
        if (lang === 'curl') return tokenizeShell(codeText, { curl: true }, tokens);
        if (lang === 'bash') return tokenizeShell(codeText, {}, tokens);
        if (lang === 'powershell') return tokenizeShell(codeText, { powershell: true }, tokens);
        if (lang === 'cmd') return tokenizeShell(codeText, { cmd: true }, tokens);
        if (lang === 'json') return tokenizeJson(codeText, tokens);
        if (lang === 'json5') return tokenizeGeneric(codeText, clikeConfig({ keywords: {}, types: {}, constants: setOf('true false null Infinity NaN'), regexLiteral: false, template: false, quotes: '"\'', objectKeys: true }), tokens);
        if (lang === 'html' || lang === 'xml' || lang === 'vue' || lang === 'svelte' || lang === 'markup') return tokenizeMarkup(codeText, tokens, lang === 'markup' ? 'html' : lang);
        if (lang === 'yaml' || lang === 'toml') return tokenizeYaml(codeText, tokens, lang);
        if (lang === 'diff' || lang === 'patch') return tokenizeDiff(codeText, tokens);
        if (lang === 'markdown') return tokenizeMarkdown(codeText, tokens);
        if (lang === 'http') return tokenizeHttp(codeText, tokens);
        if (lang === 'regex') {
            var lead = /^\s*/.exec(codeText)[0], trail = /\s*$/.exec(codeText)[0];
            if (lead) pushTok(tokens, lead, null);
            var core = codeText.slice(lead.length, codeText.length - trail.length);
            if (core) pushTok(tokens, core, 'regex');
            if (trail) pushTok(tokens, trail, null);
            return tokens;
        }
        return tokenizeGeneric(codeText, configFor(lang), tokens);
    }

    function highlight(code, lang) {
        var tokens = tokenize(code, lang);
        var out = '';
        for (var i = 0; i < tokens.length; i++) {
            var tok = tokens[i];
            out += tok.cls ? '<span class="tok-' + tok.cls + '">' + escapeHtml(tok.text) + '</span>' : escapeHtml(tok.text);
        }
        return out;
    }

    var api = {
        tokenize: tokenize,
        highlight: highlight,
        normalizeLang: normalizeLang,
        escapeHtml: escapeHtml,
        LANGUAGES: LANGUAGES
    };

    if (typeof window !== 'undefined') window.DailyCodeHighlight = api;
    if (typeof globalThis !== 'undefined' && !globalThis.DailyCodeHighlight) globalThis.DailyCodeHighlight = api;
})();
