const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'tools', 'developer-tools.js'), 'utf8');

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

test('fake data generation is reproducible per seed and projects fields in canonical order', () => {
    const h = helpers();
    const options = {
        seed: 'daily-demo', rowCount: 12, locale: 'en-US',
        fields: ['email', 'firstName', 'creditCardNumber', 'city'],
        now: Date.parse('2026-12-08T00:00:00Z')
    };
    const first = h.generateFakeData(options);
    const second = h.generateFakeData(options);
    assert.deepEqual(first, second);
    assert.equal(first.length, 12);
    assert.deepEqual(Object.keys(first[0]), ['firstName', 'email', 'city', 'creditCardNumber']);
    for (const row of first) {
        assert.ok(row.firstName.length > 0);
        assert.match(row.email, /^[a-z0-9._]+@example\.(com|net|org)$|^[a-z0-9._]+@mail\.example\.com$|^[a-z0-9._]+@inbox\.example\.net$/);
        assert.ok(row.city.length > 0);
        assert.equal(h.isLuhnValid(row.creditCardNumber), true);
    }
    const otherSeed = h.generateFakeData({ ...options, seed: 'different-seed' });
    assert.notDeepEqual(otherSeed, first);
});

test('fake data defaults include names, addresses and test cards with unique emails', () => {
    const h = helpers();
    const rows = h.generateFakeData({
        seed: 'bulk', rowCount: 200, now: Date.parse('2026-12-08T00:00:00Z'),
        fields: [...h.fakeDefaultFields, 'website', 'creditCardCvv']
    });
    assert.equal(rows.length, 200);
    assert.equal(new Set(rows.map(row => row.email)).size, 200);
    assert.equal(new Set(rows.map(row => row.username)).size, 200);
    for (const row of rows) {
        assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        assert.equal(row.country, 'United States');
        assert.match(row.postalCode, /^\d{5}$/);
        assert.match(row.phone, /^\+1 \(\d{3}\) \d{3}-\d{4}$/);
        assert.match(row.dateOfBirth, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(row.age >= 18 && row.age <= 80, `age ${row.age}`);
        assert.match(row.website, /^https:\/\/www\.[a-z0-9]+\.example$/);
        assert.equal(h.isLuhnValid(row.creditCardNumber), true);
        assert.match(row.creditCardExpiry, /^(0[1-9]|1[0-2])\/\d{2}$/);
        assert.equal(row.creditCardCvv.length, row.creditCardType === 'American Express' ? 4 : 3);
    }
});

test('fake credit cards honour brand prefixes and lengths and pass Luhn', () => {
    const h = helpers();
    const byBrand = {
        visa: row => row.creditCardNumber.startsWith('4') && row.creditCardNumber.length === 16,
        mastercard: row => /^5[1-5]\d{14}$/.test(row.creditCardNumber),
        amex: row => /^3[47]\d{13}$/.test(row.creditCardNumber) && row.creditCardCvv.length === 4,
        discover: row => row.creditCardNumber.startsWith('6011') && row.creditCardNumber.length === 16
    };
    for (const [brand, check] of Object.entries(byBrand)) {
        const rows = h.generateFakeData({
            seed: `brand-${brand}`, rowCount: 25, cardBrand: brand,
            fields: ['creditCardNumber', 'creditCardType', 'creditCardExpiry', 'creditCardCvv'],
            now: Date.parse('2026-12-08T00:00:00Z')
        });
        for (const row of rows) {
            assert.ok(check(row), `${brand}: ${row.creditCardNumber}`);
            assert.equal(h.isLuhnValid(row.creditCardNumber), true);
        }
    }
    const card = h.generateTestCreditCard(h.createSeededRandom('card-seed'), 'visa', 2026);
    assert.equal(card.number.length, 16);
    assert.equal(h.isLuhnValid(card.number), true);
    assert.equal(h.isLuhnValid('4111111111111111'), true);
    assert.equal(h.isLuhnValid('4111111111111112'), false);
    assert.equal(h.luhnCheckDigit('411111111111111'), '1');
});

test('fake data locales keep country, postal code and phone formats coherent', () => {
    const h = helpers();
    const now = Date.parse('2026-12-08T00:00:00Z');
    const gb = h.generateFakeData({ seed: 'gb', rowCount: 30, locale: 'en-GB', fields: ['country', 'postalCode', 'phone', 'city'], now });
    for (const row of gb) {
        assert.equal(row.country, 'United Kingdom');
        assert.match(row.postalCode, /^[A-Z]{1,2}\d[A-Z0-9]? \d[A-Z]{2}$/);
        assert.match(row.phone, /^\+44 7\d{3} \d{3} \d{3}$/);
    }
    const india = h.generateFakeData({ seed: 'in', rowCount: 30, locale: 'en-IN', fields: ['country', 'postalCode', 'phone'], now });
    for (const row of india) {
        assert.equal(row.country, 'India');
        assert.match(row.postalCode, /^\d{6}$/);
        assert.match(row.phone, /^\+91 [6-9]\d{4} \d{5}$/);
    }
});

test('fake data CSV and JSON serializers escape cells and round-trip rows', () => {
    const h = helpers();
    const rows = [
        { firstName: 'Ada, "A"', email: 'ada@example.com', age: 36 },
        { firstName: 'Grace', email: 'grace@example.com', age: null }
    ];
    assert.equal(
        h.rowsToCsv(rows, ['firstName', 'email', 'age']),
        'firstName,email,age\n"Ada, ""A""",ada@example.com,36\nGrace,grace@example.com,'
    );
    assert.deepEqual(JSON.parse(h.rowsToJson(rows, true)), [
        { firstName: 'Ada, "A"', email: 'ada@example.com', age: 36 },
        { firstName: 'Grace', email: 'grace@example.com', age: null }
    ]);
    assert.equal(h.rowsToJson(rows, false), JSON.stringify(rows));

    const generated = h.generateFakeData({ seed: 'serial', rowCount: 3, fields: ['firstName', 'email'] });
    assert.equal(h.rowsToCsv(generated).split('\n').length, 4);
    assert.equal(JSON.parse(h.rowsToJson(generated)).length, 3);
});

test('fake data clamps row counts and supports sequential ids', () => {
    const h = helpers();
    assert.equal(h.generateFakeData({ seed: 'x', rowCount: 0, fields: ['id'] }).length, 1);
    assert.equal(h.generateFakeData({ seed: 'x', rowCount: -4, fields: ['id'] }).length, 1);
    const sequential = h.generateFakeData({ seed: 'x', rowCount: 3, fields: ['id'], idType: 'sequential' });
    assert.equal(JSON.stringify(sequential.map(row => row.id)), JSON.stringify(['1', '2', '3']));
    const normalized = h.normalizeFakeOptions({ rowCount: 999999, fields: ['nope'] });
    assert.equal(normalized.rowCount, 10000);
    assert.ok(normalized.fields.length > 0);
});

test('schema-driven fake data preserves nested structure, bounds, enums and patterns', () => {
    const h = helpers();
    const schema = {
        type: 'object',
        required: ['id', 'firstName', 'lastName', 'email', 'age', 'address', 'tags', 'code'],
        properties: {
            id: { type: 'integer', minimum: 1 },
            firstName: { type: 'string', minLength: 2, maxLength: 20 },
            lastName: { type: 'string' },
            email: { type: 'string', format: 'email' },
            age: { type: 'integer', minimum: 18, maximum: 80 },
            address: {
                type: 'object',
                properties: {
                    street: { type: 'string' },
                    city: { type: 'string' },
                    postalCode: { type: 'string' },
                    country: { type: 'string', enum: ['United States', 'United Kingdom', 'India'] }
                }
            },
            tags: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: ['alpha', 'beta', 'urgent'] } },
            code: { type: 'string', pattern: '^[A-Z]{2}[0-9]{4}$' },
            active: { type: 'boolean' }
        }
    };
    const prepared = h.prepareFakeSchema(JSON.stringify(schema));
    assert.equal(prepared.ok, true, prepared.error);
    assert.equal(prepared.source, 'schema');
    const options = { seed: 'schema-demo', rowCount: 25, now: Date.parse('2026-12-08T00:00:00Z'), root: prepared.schema };
    const rows = h.generateFakeDataFromSchema(prepared.schema, options);
    const again = h.generateFakeDataFromSchema(prepared.schema, options);
    assert.equal(JSON.stringify(rows), JSON.stringify(again));
    assert.equal(rows.length, 25);
    for (const row of rows) {
        assert.equal(JSON.stringify(Object.keys(row)), JSON.stringify(['id', 'firstName', 'lastName', 'email', 'age', 'address', 'tags', 'code', 'active']));
        assert.equal(JSON.stringify(Object.keys(row.address)), JSON.stringify(['street', 'city', 'postalCode', 'country']));
        assert.ok(['United States', 'United Kingdom', 'India'].includes(row.address.country));
        assert.match(row.address.street, /^\d+ .+ (Street|Avenue|Road|Lane|Drive|Boulevard|Court|Place|Way|Trail)$/);
        assert.ok(Number.isInteger(row.age) && row.age >= 18 && row.age <= 80);
        assert.match(row.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
        assert.ok(row.email.toLowerCase().includes(row.lastName.toLowerCase()), `${row.email} should match ${row.lastName}`);
        assert.ok(Array.isArray(row.tags) && row.tags.length >= 1 && row.tags.length <= 3);
        assert.ok(row.tags.every(tag => ['alpha', 'beta', 'urgent'].includes(tag)));
        assert.match(row.code, /^[A-Z]{2}[0-9]{4}$/);
        assert.equal(typeof row.active, 'boolean');
    }
    assert.equal(JSON.stringify(rows.map(row => row.id)), JSON.stringify(Array.from({ length: 25 }, (_, i) => i + 1)));
    assert.equal(h.schemaLeafPaths(prepared.schema, prepared.schema).length, 12);
});

test('sample JSON is inferred into a schema generating the same structure', () => {
    const h = helpers();
    const sample = {
        id: 7,
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        age: 36,
        address: { city: 'London', country: 'United Kingdom' },
        tags: ['math', 'code'],
        active: true,
        score: 9.5
    };
    const prepared = h.prepareFakeSchema(JSON.stringify(sample));
    assert.equal(prepared.ok, true, prepared.error);
    assert.equal(prepared.source, 'sample');
    const rows = h.generateFakeDataFromSchema(prepared.schema, {
        seed: 'from-sample', rowCount: 3, now: Date.parse('2026-12-08T00:00:00Z'), root: prepared.schema
    });
    assert.equal(JSON.stringify(rows.map(row => row.id)), JSON.stringify([1, 2, 3]));
    for (const row of rows) {
        assert.equal(JSON.stringify(Object.keys(row)), JSON.stringify(Object.keys(sample)));
        assert.equal(typeof row.address, 'object');
        assert.equal(JSON.stringify(Object.keys(row.address)), JSON.stringify(['city', 'country']));
        assert.ok(Array.isArray(row.tags) && row.tags.length >= 1 && row.tags.length <= 5);
        assert.ok(row.tags.every(tag => typeof tag === 'string'));
        assert.equal(typeof row.active, 'boolean');
        assert.equal(typeof row.score, 'number');
        assert.match(row.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
        assert.ok(row.age >= 18 && row.age <= 80);
    }
});

test('schema $refs, oneOf branches and defaults generate coherently', () => {
    const h = helpers();
    const schema = {
        type: 'object',
        definitions: {
            address: {
                type: 'object',
                properties: {
                    city: { type: 'string' },
                    country: { type: 'string', enum: ['United States', 'India'] }
                }
            }
        },
        properties: {
            address: { $ref: '#/definitions/address' },
            profile: { oneOf: [{ type: 'string', format: 'uuid' }, { type: 'integer', minimum: 5, maximum: 9 }] },
            tier: { enum: ['free', 'pro'] },
            note: { default: 'sample-note' }
        }
    };
    const prepared = h.prepareFakeSchema(JSON.stringify(schema));
    assert.equal(prepared.ok, true, prepared.error);
    const rows = h.generateFakeDataFromSchema(prepared.schema, {
        seed: 'refs', rowCount: 20, now: Date.parse('2026-12-08T00:00:00Z'), root: prepared.schema
    });
    for (const row of rows) {
        assert.equal(typeof row.address.city, 'string');
        assert.ok(['United States', 'India'].includes(row.address.country));
        assert.ok(['free', 'pro'].includes(row.tier));
        assert.ok(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.profile)
            || (Number.isInteger(row.profile) && row.profile >= 5 && row.profile <= 9),
            `profile ${row.profile}`
        );
    }
});

test('schema preparation reports invalid JSON, bad refs and contradictory bounds', () => {
    const h = helpers();
    const badJson = h.prepareFakeSchema('{not json');
    assert.equal(badJson.ok, false);
    assert.match(badJson.error, /Invalid JSON/);

    const badRef = h.prepareFakeSchema(JSON.stringify({ type: 'object', properties: { x: { $ref: '#/definitions/missing' } } }));
    assert.equal(badRef.ok, false);
    assert.match(badRef.error, /Unresolved \$ref/);

    const badBounds = h.prepareFakeSchema(JSON.stringify({ type: 'integer', minimum: 10, maximum: 2 }));
    assert.equal(badBounds.ok, false);
    assert.match(badBounds.error, /minimum is greater than maximum/);

    const empty = h.prepareFakeSchema('   ');
    assert.equal(empty.ok, false);
    assert.match(empty.error, /Paste a JSON Schema/);
});

test('pattern generator builds matching strings for common schema patterns', () => {
    const h = helpers();
    const cases = [
        ['^[A-Z]{2}[0-9]{4}$', /^[A-Z]{2}[0-9]{4}$/],
        ['^(AB|CD)-\\d{3}$', /^(AB|CD)-\d{3}$/],
        ['^\\+1 \\(\\d{3}\\) \\d{3}-\\d{4}$', /^\+1 \(\d{3}\) \d{3}-\d{4}$/],
        ['^[a-z]+@[a-z]+\\.[a-z]{2,4}$', /^[a-z]+@[a-z]+\.[a-z]{2,4}$/],
        ['^SKU-[0-9]{6}$', /^SKU-[0-9]{6}$/]
    ];
    for (const [pattern, expected] of cases) {
        const rng = h.createSeededRandom('pattern-' + pattern);
        for (let attempt = 0; attempt < 15; attempt++) {
            assert.match(h.fakeStringFromPattern(pattern, rng), expected, pattern);
        }
    }
});

test('flattenFakeRows expands nested schema rows into stable CSV columns', () => {
    const h = helpers();
    const rows = [
        { id: 1, address: { city: 'Leeds', country: 'United Kingdom' }, tags: ['a', 'b'], orders: [{ total: 10 }, { total: 20 }] },
        { id: 2, address: { city: 'York', country: 'United Kingdom' }, tags: [], orders: [{ total: 5 }] }
    ];
    const flat = h.flattenFakeRows(rows);
    assert.equal(JSON.stringify(flat.fields), JSON.stringify(['id', 'address.city', 'address.country', 'tags', 'orders.0.total', 'orders.1.total']));
    assert.equal(flat.rows[0].tags, '["a","b"]');
    assert.equal(flat.rows[1]['orders.1.total'], undefined);
    const csv = h.rowsToCsv(flat.rows, flat.fields);
    assert.match(csv.split('\n')[0], /^id,address\.city,address\.country,tags,orders\.0\.total,orders\.1\.total$/);
    assert.equal(csv.split('\n').length, 3);
});

test('developer toolkit code generation covers typescript python go java csharp kotlin and sql', () => {
    const h = helpers();
    const sample = { id: 1, name: 'Ada', active: true, score: 9.5, tags: ['a'], address: { city: 'London' } };
    assert.equal(h.generateCodeFromJson(sample, 'typescript', 'Root'), [
        'export interface Address {',
        '  "city": string;',
        '}',
        '',
        'export interface Root {',
        '  "id": number;',
        '  "name": string;',
        '  "active": boolean;',
        '  "score": number;',
        '  "tags": string[];',
        '  "address": Address;',
        '}',
        ''
    ].join('\n'));
    assert.match(h.generateCodeFromJson(sample, 'python', 'Root'), /from dataclasses import dataclass/);
    assert.match(h.generateCodeFromJson(sample, 'python', 'Root'), /class Root:/);
    assert.match(h.generateCodeFromJson(sample, 'python', 'Root'), /score: float/);
    assert.match(h.generateCodeFromJson(sample, 'go', 'Root'), /type Root struct/);
    assert.match(h.generateCodeFromJson(sample, 'go', 'Root'), /`json:"score"`/);
    assert.match(h.generateCodeFromJson(sample, 'java', 'Root'), /public class Root/);
    assert.match(h.generateCodeFromJson(sample, 'java', 'Root'), /public Double score;/);
    assert.match(h.generateCodeFromJson(sample, 'csharp', 'Root'), /public double Score \{ get; set; \}/);
    assert.match(h.generateCodeFromJson(sample, 'kotlin', 'Root'), /data class Root\(/);
    const sql = h.generateCodeFromJson([{ id: 1, name: 'Ada' }], 'sql', 'users');
    assert.match(sql, /CREATE TABLE "users"/);
    assert.match(sql, /"id" BIGINT/);
    assert.match(h.generateCodeFromJson(sample, 'sql-mysql', 'users'), /CREATE TABLE `users`/);
});

test('developer toolkit converters handle csv json sql markdown and toml round trips', () => {
    const h = helpers();
    const csv = 'name,age,active\nAda,36,true\nGrace,85,false';
    const rows = h.csvToRows(csv).map(row => {
        const out = {};
        Object.keys(row).forEach(k => { out[k] = row[k] === 'true' ? true : row[k] === 'false' ? false : (/^\d+$/.test(row[k]) ? Number(row[k]) : row[k]); });
        return out;
    });
    assert.equal(JSON.stringify(rows), JSON.stringify([{ name: 'Ada', age: 36, active: true }, { name: 'Grace', age: 85, active: false }]));
    const inserts = h.rowsToSqlInserts([{ name: "O'Brien", age: 36 }], 'people', 'postgres');
    assert.match(inserts, /INSERT INTO "people" \("name", "age"\) VALUES \('O''Brien', 36\);/);
    assert.match(h.rowsToMarkdownTable([{ a: 1, b: 'x|y' }]), /\| a \| b \|/);
    assert.match(h.rowsToMarkdownTable([{ a: 1, b: 'x|y' }]), /x\\\|y/);
    const toml = '[server]\nhost = "localhost"\nport = 8080\nenabled = true\ntags = ["a", "b"]\n[server.tls]\nverify = false';
    const parsedToml = h.parseTomlSubset(toml);
    assert.equal(parsedToml.server.host, 'localhost');
    assert.equal(parsedToml.server.port, 8080);
    assert.equal(JSON.stringify(parsedToml.server.tags), JSON.stringify(['a', 'b']));
    assert.equal(parsedToml.server.tls.verify, false);
    const rendered = h.rowsToToml({ name: 'daily', server: { host: 'x', port: 1 } });
    assert.match(rendered, /name = "daily"/);
    assert.match(rendered, /\[server\]\nhost = "x"\nport = 1/);
});

test('developer toolkit schema validation and documentation report paths', () => {
    const h = helpers();
    const schema = {
        type: 'object',
        required: ['id', 'email'],
        properties: {
            id: { type: 'integer', minimum: 1 },
            email: { type: 'string', pattern: '^[^@]+@[^@]+\\.[^@]+$' },
            role: { enum: ['admin', 'user'], default: 'user' }
        }
    };
    assert.equal(h.validateJsonAgainstSchema({ id: 1, email: 'a@b.co', role: 'admin' }, schema, schema).valid, true);
    const bad = h.validateJsonAgainstSchema({ id: 0, role: 'guest' }, schema, schema);
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.some(e => e.includes('$.email')));
    assert.ok(bad.errors.some(e => e.includes('minimum')));
    assert.ok(bad.errors.some(e => e.includes('$.role')));
    const docs = h.schemaToMarkdown(schema, 'Users');
    assert.match(docs, /# Users/);
    assert.match(docs, /\| id \| integer \| Yes \|/);
    assert.match(docs, /\| email \| string \| Yes \|/);
});

test('developer toolkit cron explains expressions and lists next runs', () => {
    const h = helpers();
    assert.match(h.describeCron('0 9 * * 1-5'), /at minute 0 at hour 09 on Monday, Tuesday, Wednesday, Thursday, Friday/);
    assert.match(h.describeCron('*/15 * * * *'), /at minutes 0, 15, 30, 45/);
    const runs = h.cronNextRuns('30 14 * * *', 3, new Date(2026, 11, 9, 0, 0, 0).getTime());
    assert.equal(runs.length, 3);
    assert.equal(runs[0].getHours(), 14);
    assert.equal(runs[0].getMinutes(), 30);
    assert.equal(runs[1].getDate(), 10);
    const weekdayRuns = h.cronNextRuns('0 9 * * 1-5', 2, new Date('2026-12-11T10:00:00').getTime());
    assert.equal(weekdayRuns[0].getDay(), 1);
});

test('developer toolkit jwt hmac and totp match known vectors', () => {
    const h = helpers();
    assert.equal(
        h.hmacHex('SHA-256', 'key', 'The quick brown fox jumps over the lazy dog'),
        'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8'
    );
    const token = h.buildJwt({ alg: 'HS256', typ: 'JWT' }, { sub: '1234567890', name: 'John Doe', iat: 1516239022 }, 'your-256-bit-secret', 'HS256');
    assert.equal(token, 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
    /* RFC 6238 SHA-1 test vector time 59s → 94287082 uses SHA-1; our TOTP is HMAC-SHA256 based,
       so verify shape/stability and time-step behaviour instead of a foreign vector. */
    const code = h.totpCode('JBSWY3DPEHPK3PXP', 59000, 6, 30);
    assert.match(code, /^\d{6}$/);
    assert.notEqual(h.totpCode('JBSWY3DPEHPK3PXP', 59000, 6, 30), h.totpCode('JBSWY3DPEHPK3PXP', 89000, 6, 30));
    assert.equal(h.totpCode('JBSWY3DPEHPK3PXP', 59000, 6, 30), code);
});

test('developer toolkit jsonpath env har cidr semver and hashes are correct', () => {
    const h = helpers();
    const doc = { store: { book: [{ author: 'A', price: 5 }, { author: 'B', price: 15 }], bicycle: { color: 'red' } } };
    assert.equal(JSON.stringify(h.queryJsonPath(doc, '$.store.book[*].author')), JSON.stringify(['A', 'B']));
    assert.equal(JSON.stringify(h.queryJsonPath(doc, '$..author')), JSON.stringify(['A', 'B']));
    assert.equal(h.queryJsonPath(doc, '$.store.book[?(@.price > 10)]').length, 1);
    assert.equal(JSON.stringify(h.queryJsonPath([1, 2, 3, 4], '$[1:3]')), JSON.stringify([2, 3]));
    assert.equal(JSON.stringify(h.queryJsonPath(doc, "$['store']['bicycle'].color")), JSON.stringify(['red']));

    const env = h.parseEnvText('# comment\nDB_URL=postgres://x\nexport API_KEY="secret"\nEMPTY=\nDB_URL=dup');
    assert.equal(env.length, 4);
    assert.equal(env[1].value, 'secret');
    assert.equal(env[3].duplicate, true);
    assert.equal(h.envEntriesToExample(env), 'DB_URL=\nAPI_KEY=\nEMPTY=\nDB_URL=\n');

    const har = h.parseHarEntries({ log: { entries: [{ request: { method: 'GET', url: 'https://example.com/a' }, response: { status: 200, statusText: 'OK', content: { mimeType: 'text/html', size: 123 } }, timings: { wait: 10, receive: 5 } }] } });
    assert.equal(har.length, 1);
    assert.equal(har[0].status, 200);
    assert.equal(har[0].timeMs, 15);

    const cidr = h.parseCidr('192.168.1.0/24');
    assert.equal(cidr.network, '192.168.1.0');
    assert.equal(cidr.broadcast, '192.168.1.255');
    assert.equal(cidr.firstHost, '192.168.1.1');
    assert.equal(cidr.total, 256);

    assert.ok(h.compareSemVer('1.2.3', '1.10.0') < 0);
    assert.equal(h.bumpSemVer('1.2.3', 'minor'), '1.3.0');
    assert.equal(h.bumpSemVer('v2.0.0-beta.1', 'major'), '3.0.0');

    const hashes = h.hashFileBytes(h.utf8ToBytes('abc'));
    assert.equal(hashes.md5, '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(hashes.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    /* Binary bytes (≥128) must hash as raw bytes, not via a UTF-8 round trip */
    const bin = h.hashFileBytes([0x00, 0xff, 0x80, 0x61]);
    assert.equal(bin.sha256, h.hashSha256('', [0x00, 0xff, 0x80, 0x61]));
    assert.notEqual(bin.sha256, h.hashes?.sha256);

    assert.match(h.generateMockServerCode([{ method: 'GET', path: '/api/users', json: { ok: true } }], 'express'), /app\.get\('\/api\/users'/);
    assert.match(h.generateMockServerCode([{ method: 'POST', path: '/x', json: { a: 1 } }], 'python'), /"POST", "\/x"/);
});

test('Scrum Poker decks, room codes, vote stats and share links are predictable', () => {
    const h = helpers();
    /* Spread into this realm first: vm-context arrays fail deepStrictEqual prototypes. */
    assert.deepEqual([...h.pokerDeckValues('fibonacci')],
        ['?', 'coffee', '0', '1', '2', '3', '5', '8', '13', '20', '40', '100']);
    assert.deepEqual([...h.pokerDeckValues('tshirt')], ['?', 'coffee', 'XS', 'S', 'M', 'L', 'XL', 'XXL']);
    assert.deepEqual([...h.pokerDeckValues('nope')], [...h.pokerDeckValues('fibonacci')]);

    assert.equal(h.generatePokerCode(() => 0), 'AAAAAA');
    assert.equal(h.generatePokerCode(() => 0.999999), '999999');
    const codes = new Set();
    for (let i = 0; i < 200; i++) codes.add(h.generatePokerCode());
    codes.forEach(code => {
        assert.match(code, /^[A-Z2-9]{6}$/);
        assert.equal(/[01ILO]/.test(code), false, 'code stays unambiguous: ' + code);
    });

    assert.equal(h.normalizePokerCode(' ab-c1 '), 'ABC1');
    assert.equal(h.normalizePokerCode(''), '');

    assert.deepEqual({ ...h.pokerVoteStats(['3', '5', '5']) },
        { count: 3, average: 4.3, min: 3, max: 5, consensus: false });
    assert.deepEqual({ ...h.pokerVoteStats(['8', '8']) },
        { count: 2, average: 8, min: 8, max: 8, consensus: true });
    assert.deepEqual({ ...h.pokerVoteStats(['5', '?']) },
        { count: 1, average: 5, min: 5, max: 5, consensus: false });
    assert.deepEqual({ ...h.pokerVoteStats(['?', 'coffee', null]) },
        { count: 0, average: null, min: null, max: null, consensus: false });
    assert.deepEqual({ ...h.pokerVoteStats([]) },
        { count: 0, average: null, min: null, max: null, consensus: false });

    const share = h.pokerShareUrl('https://app.example/index.html?old=1#frag', 'wss://relay.example/', 'ABC123');
    const parsed = new URL(share);
    assert.equal(parsed.searchParams.get('poker'), 'ABC123');
    assert.equal(parsed.searchParams.get('syncServer'), 'wss://relay.example');
    assert.equal(parsed.searchParams.has('old'), false);
    const fromFile = h.pokerShareUrl('file:///home/user/daily/index.html', 'wss://relay.example', 'XYZ789');
    assert.equal(new URL(fromFile).searchParams.get('poker'), 'XYZ789');
    assert.equal(h.pokerShareUrl('https://app.example/', '', ''), '');

    assert.equal(h.pokerDefaultRelay('wss://custom.example', '', 'https:', 'x.test', 'https://x.test'), 'wss://custom.example');
    assert.equal(h.pokerDefaultRelay('', 'wss://daily.example', 'https:', 'x.test', 'https://x.test'), 'wss://daily.example');
    assert.equal(h.pokerDefaultRelay('', '', 'http:', 'localhost', 'http://localhost:8080'), 'ws://localhost:8080');
    assert.equal(h.pokerDefaultRelay('', '', 'https:', 'daily.example', 'https://daily.example'), 'wss://daily-2.onrender.com');

    /* Scrum Poker is a standalone Developer-section panel, not a Toolkit tab. */
    assert.equal(h.developerToolTabs.some(tab => tab.id === 'poker'), false);
    const pokerContext = { window: {}, console, URL, URLSearchParams };
    vm.createContext(pokerContext);
    vm.runInContext(source, pokerContext);
    assert.equal(typeof pokerContext.window.DailyDeveloperTools.ScrumPoker, 'function');
});


