const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'developer-tools.js'), 'utf8');

function helpers() {
    const context = { window: {}, console, URL };
    vm.createContext(context);
    vm.runInContext(source, context);
    return context.window.DailyDeveloperTools.helpers;
}

test('XML fallback formatter indents nested markup and minifies without dropping content', () => {
    const h = helpers();
    const pretty = h.fallbackXml('<root><item>one</item><item><!-- note -->two</item></root>', '  ', false);
    assert.equal(pretty, [
        '<root>',
        '  <item>',
        '    one',
        '  </item>',
        '  <item>',
        '    <!-- note -->',
        '    two',
        '  </item>',
        '</root>'
    ].join('\n'));
    assert.equal(h.fallbackXml('<root>\n  <item>one</item>\n</root>', '  ', true), '<root><item>one</item></root>');
});

test('regex collection reports matches, groups and explicit invalid-pattern errors', () => {
    const h = helpers();
    const result = h.collectMatches('(?<word>\\w+)@(\\w+)', 'gi', 'Ada@example grace@navy');
    assert.equal(result.error, '');
    assert.equal(result.matches.length, 2);
    assert.equal(result.matches[0][0], 'Ada@example');
    assert.equal(result.matches[0][1], 'Ada');
    assert.equal(result.matches[0][2], 'example');
    assert.equal(result.matches[0].groups.word, 'Ada');

    const broken = h.collectMatches('(', 'g', 'text');
    assert.ok(broken.error);
    assert.equal(broken.matches.length, 0);
});

test('regex positions, URL normalization, payload prettifying and byte formatting are predictable', () => {
    const h = helpers();
    assert.equal(JSON.stringify(h.positionAt('one\ntwo\nthree', 4)), JSON.stringify({ line: 2, column: 1 }));
    assert.equal(h.normalizeUrl('example.com/api'), 'https://example.com/api');
    assert.equal(h.normalizeUrl('localhost:3000/api'), 'http://localhost:3000/api');
    assert.equal(h.normalizeUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/');
    assert.throws(() => h.normalizeUrl('   '), /Enter a request URL/);
    assert.equal(h.prettyPayload('{"ok":true}', 'application/json'), '{\n  "ok": true\n}');
    assert.equal(h.formatBytes(1536), '1.5 KB');
});

test('XML tree parser preserves nesting, attributes, comments and self-closing tags', () => {
    const h = helpers();
    const root = h.parseXmlTree('<?xml version="1.0"?><library><book id="1" open><title>Clean</title><tag /></book><!-- note --><empty></empty></library>');

    assert.equal(h.countXmlElements(root), 5);
    const library = root.children[1];
    assert.equal(library.type, 'element');
    assert.equal(library.name, 'library');

    const book = library.children[0];
    assert.equal(book.name, 'book');
    assert.equal(book.attributes.length, 2);
    assert.equal(book.attributes[0].name, 'id');
    assert.equal(book.attributes[0].value, '1');
    assert.equal(book.attributes[0].hasValue, true);
    assert.equal(book.attributes[1].name, 'open');
    assert.equal(book.attributes[1].hasValue, false);

    const title = book.children[0];
    assert.equal(title.name, 'title');
    assert.equal(title.children[0].type, 'text');
    assert.equal(title.children[0].value, 'Clean');

    const tag = book.children[1];
    assert.equal(tag.selfClosing, true);
    assert.equal(tag.children.length, 0);

    assert.equal(root.children[2], undefined);
    assert.equal(library.children[1].type, 'comment');
    assert.equal(library.children[1].value, ' note ');
    assert.equal(library.children[2].name, 'empty');

    const paths = h.collectXmlPaths(root);
    assert.equal(paths.includes('1'), true);
    assert.equal(paths.includes('1.0'), true);
    assert.equal(paths.includes('1.0.0'), true);
    assert.equal(paths.includes('1.0.1'), false);
    assert.equal(paths.includes('1.2'), false);
});

test('XML tag colours are stable per name and readable in both themes', () => {
    const h = helpers();
    const dark = h.xmlTagColor('book', false);
    assert.equal(dark, h.xmlTagColor('book', false));
    assert.match(dark, /^hsl\(\d+, 68%, 70%\)$/);
    assert.notEqual(dark, h.xmlTagColor('author', false));
    assert.match(h.xmlTagColor('book', true), /^hsl\(\d+, 58%, 34%\)$/);
});

test('JSON tree paths identify every nested container', () => {
    const h = helpers();
    const value = { a: 1, b: { c: [1, 2] }, d: [], e: null };
    assert.equal(JSON.stringify(h.jsonCollapsiblePaths(value)), JSON.stringify(['1', '1.0', '2']));
    assert.equal(JSON.stringify(h.jsonCollapsiblePaths([{ x: 1 }])), JSON.stringify(['0']));
    assert.equal(h.jsonCollapsiblePaths('text').length, 0);
});

test('YAML and SQL tokenizers classify keys, values, keywords and comments', () => {
    const h = helpers();
    const yaml = h.tokenizeYamlLine('service: "Daily" # note');
    assert.equal(JSON.stringify(yaml), JSON.stringify([
        { text: 'service', kind: 'key' },
        { text: ':', kind: 'punct' },
        { text: ' ', kind: 'plain' },
        { text: '"Daily"', kind: 'string' },
        { text: ' ', kind: 'plain' },
        { text: '# note', kind: 'comment' }
    ]));

    const item = h.tokenizeYamlLine('- enabled: true');
    assert.equal(item[0].kind, 'punct');
    assert.equal(item[1].kind, 'key');
    assert.equal(item[4].kind, 'boolean');

    const sql = h.tokenizeSql("SELECT id, 'x' AS label FROM users -- note\nWHERE id = 3");
    const kinds = sql.map(segment => segment.kind);
    assert.equal(sql[0].text, 'SELECT');
    assert.equal(sql[0].kind, 'keyword');
    assert.ok(kinds.includes('string'));
    assert.ok(kinds.includes('comment'));
    assert.ok(kinds.includes('number'));
});

test('cURL builder mirrors the request URL, method, headers, body and timeout', () => {
    const h = helpers();
    const draft = {
        method: 'POST',
        url: 'api.example.com/items',
        params: [{ enabled: true, key: 'page', value: '2' }],
        headers: [{ enabled: true, key: 'X-Test', value: 'yes' }],
        bodyType: 'json',
        body: '{"a":1}',
        auth: { type: 'none', token: '', username: '', password: '' },
        timeout: '12'
    };
    const curl = h.buildCurl(draft);
    assert.match(curl, /^curl '/);
    assert.match(curl, /https:\/\/api\.example\.com\/items\?page=2/);
    assert.match(curl, /-X POST/);
    assert.match(curl, /-H 'Content-Type: application\/json'/);
    assert.match(curl, /--data-raw '\{"a":1\}'/);
    assert.match(curl, /--max-time 12/);
});

test('cURL import reads continuations, headers, auth, body and query parameters', () => {
    const h = helpers();
    const command = [
        "curl 'https://api.example.com/items?page=2&q=ada' \\",
        "  -X POST \\",
        "  -H 'Content-Type: application/json' \\",
        "  -H 'X-Test: yes' \\",
        "  -u 'ada:secret' \\",
        '  --data-raw \'{"name":"Daily"}\' \\',
        '  --max-time 15'
    ].join('\n');

    const parsed = h.parseCurl(command);
    assert.equal(parsed.warnings.length, 0);
    assert.equal(parsed.draft.method, 'POST');
    assert.equal(parsed.draft.url, 'https://api.example.com/items');
    assert.equal(parsed.draft.bodyType, 'json');
    assert.equal(parsed.draft.body, '{"name":"Daily"}');
    assert.equal(parsed.draft.timeout, '15');
    assert.equal(parsed.draft.auth.type, 'basic');
    assert.equal(parsed.draft.auth.username, 'ada');
    assert.equal(parsed.draft.auth.password, 'secret');
    assert.equal(JSON.stringify(parsed.draft.params.map(row => [row.key, row.value])), JSON.stringify([['page', '2'], ['q', 'ada']]));
    assert.equal(parsed.draft.headers.length, 2);
    assert.equal(parsed.draft.headers[0].key, 'Content-Type');
});

test('cURL import infers POST and form encoding, and rejects non-cURL input', () => {
    const h = helpers();
    const parsed = h.parseCurl("curl 'example.com/form' -d 'a=1&b=2'");
    assert.equal(parsed.draft.method, 'POST');
    assert.equal(parsed.draft.url, 'https://example.com/form');
    assert.equal(parsed.draft.bodyType, 'form');
    assert.equal(parsed.draft.body, 'a=1&b=2');

    assert.throws(() => h.parseCurl('wget https://example.com'), /must start with curl/);
    assert.throws(() => h.parseCurl("curl 'https://example.com"), /Unterminated quote/);

    const attached = h.parseCurl("curl -XPOST -H'X-Test: yes' -d'a=1' example.com/path");
    assert.equal(attached.draft.method, 'POST');
    assert.equal(attached.draft.body, 'a=1');
    assert.equal(attached.draft.headers[0].key, 'X-Test');
    assert.equal(attached.draft.bodyType, 'form');
});

test('Base64, URL and HTML encode/decode round-trip unicode text', () => {
    const h = helpers();
    const text = 'Daily. — café ☕ 日本語 🚀';
    assert.equal(h.decodeBase64Text(h.encodeBase64Text(text)), text);
    assert.equal(h.decodeBase64Text(h.encodeBase64Text(text, true)), text);
    assert.equal(h.encodeBase64Text('', false), '');
    assert.equal(h.encodeBase64Text('hello'), 'aGVsbG8=');
    assert.equal(h.encodeBase64Text('hello', true), 'aGVsbG8');
    assert.equal(h.decodeBase64Text('data:text/plain;base64,aGVsbG8='), 'hello');
    assert.throws(() => h.decodeBase64Text('not base64!'), /not valid Base64/);

    assert.equal(h.encodeUrlText('a b&c/ç'), 'a%20b%26c%2F%C3%A7');
    assert.equal(h.decodeUrlText('a%20b%26c%2F%C3%A7'), 'a b&c/ç');
    assert.equal(h.decodeUrlText('one+two'), 'one two');

    const html = '<p class="note">Tom & Jerry\'s</p>';
    assert.equal(h.decodeHtmlText(h.encodeHtmlText(html)), html);
    assert.equal(h.decodeHtmlText('&lt;b&gt; &amp; &#65; &#x1F680;'), '<b> & A 🚀');
});

test('hash generators match known MD5, SHA-1 and SHA-256 vectors', () => {
    const h = helpers();
    assert.equal(h.hashMd5(''), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.equal(h.hashMd5('abc'), '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(h.hashMd5('The quick brown fox jumps over the lazy dog'), '9e107d9d372bb6826bd81d3542a419d6');
    assert.equal(h.hashSha1('abc'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
    assert.equal(h.hashSha1('Daily. ☕'), h.hashSha1('Daily. ☕'));
    assert.equal(h.hashSha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(h.hashSha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('JWT decoder exposes header, payload and readable time claims', () => {
    const h = helpers();
    const token = h.buildSampleJwt();
    const decoded = h.decodeJwtToken(token);
    assert.equal(decoded.ok, true);
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(decoded.payload.name, 'Ada Lovelace');
    assert.ok(decoded.signature.length > 0);
    const claims = h.jwtClaims(decoded.payload, Date.now());
    assert.equal(claims.some(claim => claim.key === 'exp'), true);
    assert.equal(claims.some(claim => claim.key === 'iat'), true);

    const expired = h.jwtClaims({ exp: Math.floor(Date.now() / 1000) - 60 }, Date.now());
    assert.equal(expired[0].state, 'bad');
    assert.match(expired[0].relative, /ago$/);

    assert.equal(h.decodeJwtToken('').ok, false);
    assert.match(h.decodeJwtToken('not-a-token').error, /header and a payload/);
});

test('UUID, ULID, password and secret generators offer valid local values', () => {
    const h = helpers();
    const uuid = h.uuidV4();
    assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const ulid = h.generateUlid(1765000000000, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(ulid.length, 26);
    assert.match(ulid, /^[0-9A-HJKMNP-TV-Z]{26}$/);
    assert.equal(h.ulidToTime(ulid), 1765000000000);

    const password = h.generatePassword({
        length: 24, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: true
    });
    assert.equal(password.length, 24);
    assert.match(password, /[a-z]/);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[0-9]/);
    assert.doesNotMatch(password, /[O0Il1|`'"]/);
    assert.ok(h.passwordEntropy(password).bits > 60);

    assert.match(h.secretFromBytes(16, 'hex'), /^[0-9a-f]{32}$/);
    assert.match(h.secretFromBytes(24, 'base64url'), /^[A-Za-z0-9_-]+$/);
});

test('timestamp parsing accepts seconds, milliseconds and ISO dates', () => {
    const h = helpers();
    assert.equal(h.parseTimestampInput('1765000000').ms, 1765000000000);
    assert.equal(h.parseTimestampInput('1765000000000').ms, 1765000000000);
    assert.equal(h.parseTimestampInput('2026-12-07T10:30:00Z').ms, Date.parse('2026-12-07T10:30:00Z'));
    assert.equal(h.parseTimestampInput('').ms, null);
    assert.ok(h.parseTimestampInput('not a date').error);
    assert.equal(h.toLocalDateTimeValue(1765000000000).length, 19);
    assert.match(h.formatDateTime(1765000000000, 'UTC'), /2025|2026/);
    assert.match(h.formatDateTime(1765000000000, 'Asia/Tokyo'), /2025|2026/);
});


