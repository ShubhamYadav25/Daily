const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'code-highlight.js'), 'utf8');

function api() {
    const context = { window: {}, console };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyCodeHighlight;
}

function classes(code, lang) {
    // [{cls, text}] only for styled tokens, trimmed of plain whitespace
    return api().tokenize(code, lang)
        .filter(tok => tok.cls)
        .map(tok => tok.cls + ':' + tok.text);
}

function roundTrip(code, lang) {
    const toks = api().tokenize(code, lang);
    assert.equal(toks.map(tok => tok.text).join(''), code, 'round-trip for ' + lang);
    return toks;
}

test('normalizeLang maps aliases and keeps unknown names', () => {
    const hl = api();
    assert.equal(hl.normalizeLang('JS'), 'javascript');
    assert.equal(hl.normalizeLang('TypeScript'), 'typescript');
    assert.equal(hl.normalizeLang('c++'), 'cpp');
    assert.equal(hl.normalizeLang('C#'), 'csharp');
    assert.equal(hl.normalizeLang('sh'), 'bash');
    assert.equal(hl.normalizeLang('yml'), 'yaml');
    assert.equal(hl.normalizeLang('py'), 'python');
    assert.equal(hl.normalizeLang(''), '');
    assert.equal(hl.normalizeLang(null), '');
    assert.equal(hl.normalizeLang('some-new-lang'), 'some-new-lang');
});

test('javascript: keywords, strings, numbers, comments, calls and templates', () => {
    const code = 'const x = 42; // hi\nfunction greet(name) { return `hi ${name}!`; }';
    roundTrip(code, 'js');
    const cls = classes(code, 'javascript');
    assert.ok(cls.includes('kw:const'), cls.join('|'));
    assert.ok(cls.includes('num:42'), cls.join('|'));
    assert.ok(cls.some(s => s.startsWith('com:')), cls.join('|'));
    assert.ok(cls.includes('kw:function'), cls.join('|'));
    assert.ok(cls.some(s => s.startsWith('fn:greet')), cls.join('|'));
    assert.ok(cls.some(s => s.startsWith('str:`hi ')), cls.join('|'));
    assert.ok(cls.includes('var:${'), cls.join('|'));

    /* regex literal after '=' is a regex; '/' as division stays an operator */
    const re = classes('const r = /a+b/gi; let y = a / b;', 'javascript');
    assert.ok(re.some(s => s.startsWith('regex:/a+b/gi')), re.join('|'));
    assert.ok(!re.some(s => s.startsWith('regex:/ b')), re.join('|'));
});

test('curl: command, url, flags, method, headers and JSON body each get their colour', () => {
    const code = [
        "curl 'https://api.example.com/items?id=1' \\",
        '  -X POST \\',
        "  -H 'Content-Type: application/json' \\",
        "  -H 'Accept: application/json' \\",
        "  --data-raw '{\"name\": \"Daily\", \"n\": 3}' \\",
        '  --max-time 10'
    ].join('\n');
    roundTrip(code, 'curl');
    const cls = classes(code, 'curl');
    assert.ok(cls.includes('builtin:curl'), cls.join('|'));
    assert.ok(cls.some(s => s === 'url:https://api.example.com/items?id=1'), cls.join('|'));
    assert.ok(cls.includes('flag:-X'), cls.join('|'));
    assert.ok(cls.includes('kw:POST'), cls.join('|'));
    assert.ok(cls.includes('flag:-H'), cls.join('|'));
    assert.ok(cls.some(s => s === 'prop:Content-Type'), cls.join('|'));
    assert.ok(cls.some(s => s === 'prop:Accept'), cls.join('|'));
    assert.ok(cls.includes('flag:--data-raw'), cls.join('|'));
    assert.ok(cls.some(s => s === 'prop:"name"'), cls.join('|'));
    assert.ok(cls.some(s => s === 'num:3'), cls.join('|'));
    assert.ok(cls.includes('flag:--max-time'), cls.join('|'));
    assert.ok(cls.includes('num:10'), cls.join('|'));
});

test('python, json, html, yaml, bash, sql, css and tsx are coloured', () => {
    assert.ok(classes('# hi\ndef f(x: int = 3):\n    return f"v {x}"', 'python').some(s => s.startsWith('com:')));
    assert.ok(classes('# hi\ndef f(x: int = 3):\n    return f"v {x}"', 'python').includes('kw:def'));
    assert.ok(classes('# hi\ndef f(x: int = 3):\n    return f"v {x}"', 'python').some(s => s === 'str:f"v {x}"'));

    const json = classes('{"a": 1, "b": [true, null, "s"]}', 'json');
    assert.ok(json.includes('prop:"a"'), json.join('|'));
    assert.ok(json.includes('num:1'), json.join('|'));
    assert.ok(json.includes('const:true'), json.join('|'));
    assert.ok(json.includes('const:null'), json.join('|'));
    assert.ok(json.includes('str:"s"'), json.join('|'));

    const html = classes('<div class="x">hi<script>const a = 1;</script></div>', 'html');
    assert.ok(html.some(s => s.startsWith('tag:<div')), html.join('|'));
    assert.ok(html.some(s => s === 'attr:class'), html.join('|'));
    assert.ok(html.some(s => s === 'str:"x"'), html.join('|'));
    assert.ok(html.includes('kw:const'), html.join('|'));

    const yaml = classes('name: Daily\ncount: 3\n# note\ndone: true', 'yaml');
    assert.ok(yaml.includes('prop:name'), yaml.join('|'));
    assert.ok(yaml.includes('num:3'), yaml.join('|'));
    assert.ok(yaml.some(s => s.startsWith('com:')), yaml.join('|'));
    assert.ok(yaml.includes('const:true'), yaml.join('|'));

    const bash = classes('export NAME="daily" # c\necho $NAME | grep -i daily', 'bash');
    assert.ok(bash.some(s => s === 'var:$NAME'), bash.join('|'));
    assert.ok(bash.includes('builtin:echo'), bash.join('|'));

    const sql = classes("SELECT id FROM users WHERE name = 'x'; -- note", 'sql');
    assert.ok(sql.some(s => s.toLowerCase() === 'kw:select'), sql.join('|'));
    assert.ok(sql.some(s => s.startsWith('com:')), sql.join('|'));

    const css = classes('.a { color: #fff; margin: 0px; }', 'css');
    assert.ok(css.includes('prop:color'), css.join('|'));
    assert.ok(css.includes('num:#fff'), css.join('|'));
    assert.ok(css.some(s => s.startsWith('num:0px')), css.join('|'));

    const tsx = classes('const el = <div className="x">{val}</div>;', 'tsx');
    assert.ok(tsx.some(s => s.startsWith('tag:<div')), tsx.join('|'));
    assert.ok(tsx.some(s => s === 'attr:className'), tsx.join('|'));
});

test('diff lines, unknown languages and plain text fences', () => {
    const diff = classes('@@ -1 +1 @@\n-old line\n+new line', 'diff');
    assert.ok(diff.some(s => s.startsWith('meta:@@')), diff.join('|'));
    assert.ok(diff.includes('del:-old line'), diff.join('|'));
    assert.ok(diff.includes('add:+new line'), diff.join('|'));

    /* unknown language still gets generic colour instead of plain text */
    const unknown = classes('let x = "hi"; // c', 'some-new-lang');
    assert.ok(unknown.length >= 2, unknown.join('|'));

    /* explicit text fence stays plain (vm-realm array: compare JSON form) */
    assert.equal(JSON.stringify(api().tokenize('let x = 1;', 'text').map(t => t.cls)), JSON.stringify([null]));
});

test('highlight escapes HTML and round-trips every sample language', () => {
    const hl = api();
    const evil = '<script>alert("x")</script>';
    const out = hl.highlight(evil, 'js');
    assert.ok(!out.includes('<script>'), out);
    assert.ok(out.includes('&lt;'), out);

    const samples = [
        ['javascript', 'const r = /a+b/gi; const s = "a\'b"; /* multi\nline */ x = a / b / c;'],
        ['python', 's = \'\'\'doc\nstring\'\'\'\nx = 1_000'],
        ['bash', 'if [ -f file.txt ]; then\n  echo "found $HOME"\nfi'],
        ['curl', 'curl -s https://example.com -H "X-A: b"'],
        ['yaml', 'list:\n  - one\n  - two: 2'],
        ['toml', '[server]\nhost = "localhost"\nport = 8080 # dev'],
        ['markdown', '# Title\nsee [docs](https://example.com) and `code`'],
        ['http', 'GET /items HTTP/1.1\nHost: example.com\n\n{"ok": true}'],
        ['go', 'package main\nimport "fmt"\nfunc main() { fmt.Println(42) }'],
        ['rust', '#[derive(Debug)]\nfn main() { let x = Some(1); }'],
        ['java', 'public class A { private int x = 42; }'],
        ['php', '<?php echo "hi"; $name = $_GET["n"]; ?>'],
        ['empty-lang', 'x = "unterminated']
    ];
    for (const [lang, code] of samples) roundTrip(code, lang);
});

test('unterminated constructs do not hang or lose text', () => {
    const hl = api();
    for (const [code, lang] of [
        ['const s = "abc', 'js'],
        ['/* open comment', 'js'],
        ['`open ${expr', 'js'],
        ["'sql open", 'sql'],
        ['<div class="x"', 'html'],
        ['curl --data-raw', 'curl']
    ]) {
        const toks = hl.tokenize(code, lang);
        assert.equal(toks.map(t => t.text).join(''), code, lang + ' / ' + JSON.stringify(code));
    }
});
