const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function jsonHarness(repair, json5) {
    const context = { window: { JSONRepair: repair ? { jsonrepair: repair } : undefined, JSON5: json5 } };
    vm.createContext(context);
    const start = source.indexOf('function normalizeJson(raw)');
    vm.runInContext(source.slice(start, source.indexOf('function JsonPanel', start)), context);
    const formatStart = source.indexOf('function formatJSON(el)');
    vm.runInContext(source.slice(formatStart, source.indexOf('function escH', formatStart)), context);
    return context;
}

test('JSON recovery decodes shipment escapes without changing field types or string contents', () => {
    const value = {
        costCenterCode: 'CDC-00066928', paperless: 'false', shipmentDate: '2026-11-02',
        waybills: [{ data: { declared: [{ weight: 9940, height: '30' }], services: {},
            receiver: { address: 'via bruno buozzi 44/46', note1: null,
                note2: 'Line one\nLine two', path: 'C:\\labels\\new', quote: 'Say "hello"' } } }]
    };
    const escaped = JSON.stringify(JSON.stringify(value)).slice(1, -1).replace('44/46', '44\\/46');
    const result = jsonHarness().normalizeJson(escaped);
    assert.equal(result.status, 'repaired');
    assert.equal(result.issues.length, 0);
    assert.deepEqual(JSON.parse(result.result), value);
});

test('JSON recovery handles repeated serialization and Markdown wrappers', () => {
    const value = { nested: [true, null, { text: 'hello' }] };
    const h = jsonHarness();
    let text = JSON.stringify(value);
    for (let layer = 0; layer < 5; layer++) {
        text = JSON.stringify(text);
        assert.deepEqual(JSON.parse(h.normalizeJson(text).result), value);
    }
    assert.deepEqual(JSON.parse(h.normalizeJson('```jsonc\n' + text + '\n```').result), value);
    const escaped = JSON.stringify(JSON.stringify(value)).slice(1, -1);
    assert.deepEqual(JSON.parse(h.normalizeJson(JSON.stringify(escaped)).result), value);
});

test('JSON recovery preserves valid JSON primitives and ordinary escaped strings', () => {
    const h = jsonHarness();
    for (const value of [null, true, false, 42, -1.5, 'hello', 'C:\\new\\labels', 'line\nnext', {}, []]) {
        const result = h.normalizeJson(JSON.stringify(value));
        assert.equal(result.status, 'valid');
        assert.deepEqual(JSON.parse(result.result), value);
    }
});

test('JSON recovery preserves JSON-looking strings unless they encode a complete container', () => {
    const h = jsonHarness();
    for (const value of ['{not JSON', '[unfinished', '"quoted"', '\\network\\share', '```json\nnot JSON\n```', '{"unfinished":']) {
        const result = h.normalizeJson(JSON.stringify(value));
        assert.equal(result.status, 'valid', value);
        assert.equal(JSON.parse(result.result), value);
        assert.equal(result.steps.length, 0);
    }
});

test('JSON recovery round-trips generated nested values and serialization variants', () => {
    const h = jsonHarness();
    const strings = ['', '{unfinished', '[unfinished', '"quoted"', '\\path', '\n\t\r', '44/46', '<script>', '雪', 'true'];
    for (let index = 0; index < 200; index++) {
        const value = { index, text: strings[index % strings.length], nested: [null, index % 2 === 0, index / 10,
            { text: strings[(index + 3) % strings.length], empty: {} }] };
        let text = JSON.stringify(value);
        for (let layer = 0; layer < 4; layer++) {
            const result = h.normalizeJson(text);
            assert.deepEqual(JSON.parse(result.result), value, 'case ' + index + ', layer ' + layer);
            assert.equal(result.issues.length, 0);
            text = JSON.stringify(text);
        }
        const escaped = JSON.stringify(JSON.stringify(value)).slice(1, -1);
        assert.deepEqual(JSON.parse(h.normalizeJson(escaped).result), value);
    }
});

test('JSON recovery attempts library repair for every root syntax, not just selected prefixes', () => {
    const cases = new Map([
        ['/* comment */ true', true], ['// comment\n42', 42], ['+2', 2], ['.5', 0.5],
        ['undefined', null], ['NaN', null], ['FALSE', false], ['/* comment */ {a:1}', { a: 1 }]
    ]);
    const h = jsonHarness(text => {
        if (!cases.has(text)) throw new Error('Unrecognized input');
        return JSON.stringify(cases.get(text));
    });
    for (const [text, expected] of cases) {
        const result = h.normalizeJson(text);
        assert.deepEqual(JSON.parse(result.result), expected, text);
    }
});

test('JSON recovery falls back to original input when output nesting exceeds serialization limits', () => {
    const raw = '['.repeat(8000) + '0' + ']'.repeat(8000);
    const result = jsonHarness().normalizeJson(raw);
    assert.equal(result.status, 'partial');
    assert.equal(result.original, raw);
    assert.equal(JSON.parse(result.result), raw);
});

test('JSON recovery supports a JSON5 parser and retains non-finite numbers as reported text', () => {
    const values = new Map([['+2', 2], ['.5', 0.5], ['0xff', 255], ['NaN', NaN], ['Infinity', Infinity],
        ['{value:NaN}', { value: NaN }]]);
    const h = jsonHarness(undefined, { parse: text => {
        if (!values.has(text)) throw new Error('Unrecognized JSON5');
        return values.get(text);
    } });
    for (const [text, expected] of values) {
        const result = h.normalizeJson(text);
        const nonFinite = text.includes('NaN') || text.includes('Infinity');
        assert.equal(result.status, nonFinite ? 'partial' : 'repaired', text);
        assert.deepEqual(JSON.parse(result.result), text === '{value:NaN}' ? { value: 'NaN' } : nonFinite ? text : expected);
        assert.deepEqual(JSON.parse(JSON.stringify(result.parsed)), JSON.parse(result.result));
        if (nonFinite) assert.equal(result.original, text);
    }
});

test('JSON recovery retains the source when validation detects data loss', () => {
    const h = jsonHarness();
    for (const [text, code] of [['{"a":1,"a":2}', 'W060'], ['{"id":9007199254740993}', 'W050']]) {
        h.window.JSONLint = { validate: () => ({ diagnostics: [
            { code, severity: 'warning', start: 0, message: 'Potential data loss' }
        ] }), lineColumn: () => ({ line: 1, column: 1 }) };
        const result = h.normalizeJson(text);
        assert.equal(result.status, 'partial');
        assert.equal(result.original, text);
        assert.equal(result.issues[0].raw, text);
    }
});

test('JSON recovery bounds serialization layers without discarding the remainder', () => {
    let text = '{"ok":true}';
    for (let layer = 0; layer < 17; layer++) text = JSON.stringify(text);
    const result = jsonHarness().normalizeJson(text);
    assert.equal(result.status, 'partial');
    assert.match(result.issues[0].reason, /Serialization limit/);
    assert.equal(result.original, text);
    assert.equal(JSON.parse(result.result), result.parsed);
});

test('JSON recovery retains unrecognized fragments and separates multiple documents', () => {
    const h = jsonHarness();
    const partial = h.normalizeJson('{"good":1, broken, "tail":true}');
    assert.equal(partial.status, 'partial');
    assert.deepEqual(JSON.parse(partial.result), { good: 1, tail: true });
    assert.ok(partial.issues.some(issue => issue.raw.includes('broken')));
    const documents = h.normalizeJson('log entry {"first":1}\n{"second":2} trailing');
    assert.equal(documents.status, 'partial');
    assert.deepEqual(JSON.parse(documents.result), [{ first: 1 }, { second: 2 }]);
    assert.equal(documents.original, 'log entry {"first":1}\n{"second":2} trailing');
});

test('JSON editor formatting uses recovery and includes a report for uncertain data', () => {
    const h = jsonHarness();
    const result = h.formatJSON({ value: String.raw`{\"ok\":true}`, selectionStart: 0, selectionEnd: 0 });
    assert.deepEqual(JSON.parse(result.result), { ok: true });
    assert.equal(result.full, true);
    const partial = h.formatJSON({ value: '{"good":1, broken}', selectionStart: 0, selectionEnd: 0 });
    const report = JSON.parse(partial.result);
    assert.equal(report.status, 'partial');
    assert.equal(report.original, '{"good":1, broken}');
    assert.ok(report.unparsed.length);
});

function barcodeHarness(decodeSingle) {
    const state = { busy: false, data: '', error: '', logs: [], toasts: [], timerCleared: false };
    let timeout;
    const context = {
        imgSrc: 'data:image/png;base64,test',
        Quagga: decodeSingle ? { decodeSingle } : undefined,
        setBusy: value => { state.busy = value; },
        setScannedData: value => { state.data = value; },
        setError: value => { state.error = value; },
        addToast: (...args) => state.toasts.push(args),
        console: { error: (...args) => state.logs.push(args) },
        setTimeout: callback => { timeout = callback; return 1; },
        clearTimeout: () => { state.timerCleared = true; },
    };
    const start = source.indexOf('async function scanBarcode(');
    vm.createContext(context);
    vm.runInContext(source.slice(start, source.indexOf('function copyText()', start)), context);
    return { state, scan: () => context.scanBarcode(), timeout: () => timeout() };
}

test('barcode scan uses valid Quagga 0.12.1 readers and returns the decoded value', async () => {
    const h = barcodeHarness((config, callback) => {
        assert.deepEqual(Array.from(config.decoder.readers), [
            'code_128_reader', 'ean_reader', 'ean_8_reader', 'upc_reader', 'upc_e_reader',
            'codabar_reader', 'code_39_reader', 'code_39_vin_reader', '2of5_reader',
            'i2of5_reader', 'code_93_reader',
        ]);
        assert.equal(config.numOfWorkers, 0);
        assert.equal(config.inputStream.size, 2000);
        assert.equal(config.locator.halfSample, false);
        assert.equal(config.locator.patchSize, 'medium');
        callback({ codeResult: { code: 'DAILY123456' } });
    });
    await h.scan();
    assert.equal(h.state.data, 'DAILY123456');
    assert.equal(h.state.error, '');
    assert.equal(h.state.busy, false);
    assert.equal(h.state.timerCleared, true);
});

test('barcode scan reports missing decoder without calling an inaccessible loader', async () => {
    const h = barcodeHarness();
    await h.scan();
    assert.match(h.state.error, /decoder not loaded/);
    assert.equal(h.state.busy, false);
    assert.equal(h.state.logs.length, 1);
});

test('barcode scan reports empty results instead of returning placeholder text', async () => {
    for (const result of [null, {}, { codeResult: {} }, { codeResult: { code: '' } }]) {
        const h = barcodeHarness((_, callback) => callback(result));
        await h.scan();
        assert.match(h.state.error, /No barcode detected/);
        assert.equal(h.state.data, '');
        assert.equal(h.state.busy, false);
        assert.equal(h.state.timerCleared, true);
    }
});

test('barcode scan catches decoder exceptions and clears the busy state', async () => {
    const h = barcodeHarness(() => { throw new TypeError('Decoder failed'); });
    await h.scan();
    assert.match(h.state.error, /Decoder failed/);
    assert.equal(h.state.busy, false);
    assert.equal(h.state.timerCleared, true);
    assert.equal(h.state.logs.length, 1);
});

test('barcode scan times out without accepting a late callback', async () => {
    let complete;
    const h = barcodeHarness((_, callback) => { complete = callback; });
    const scan = h.scan();
    assert.equal(h.state.busy, true);
    h.timeout();
    await scan;
    assert.match(h.state.error, /timed out/);
    assert.equal(h.state.busy, false);
    complete({ codeResult: { code: 'LATE' } });
    assert.equal(h.state.data, '');
});

function scanHelperHarness() {
    const context = {};
    vm.createContext(context);
    const shapeStart = source.indexOf('function scanFindShape(');
    vm.runInContext(source.slice(shapeStart, source.indexOf('async function nativeScanDetect(', shapeStart)), context);
    const checkStart = source.indexOf('function scanCodeChecksumOk(');
    vm.runInContext(source.slice(checkStart, source.indexOf('let scanAudioContext', checkStart)), context);
    return context;
}

function syntheticScanFrame(paint) {
    return (w, h) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255; data[i * 4 + 3] = 255; }
        const set = (x, y, v) => { const p = (y * w + x) * 4; data[p] = data[p + 1] = data[p + 2] = v; };
        paint(set);
        return { data, width: w, height: h };
    };
}

function scanShapeFor(mode, paint) {
    const h = scanHelperHarness();
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { }, getImageData: (_x, _y, w, hh) => syntheticScanFrame(paint)(w, hh) }) };
    return h.scanFindShape({ videoWidth: 1280, videoHeight: 960 }, mode, canvas);
}

test('barcode checksum verification accepts valid EAN/UPC and rejects bad check digits', () => {
    const h = scanHelperHarness();
    assert.equal(h.scanCodeChecksumOk('5901234123457', 'EAN_13'), true);
    assert.equal(h.scanCodeChecksumOk('5901234123458', 'EAN_13'), false);
    assert.equal(h.scanCodeChecksumOk('96385074', 'EAN_8'), true);
    assert.equal(h.scanCodeChecksumOk('96385075', 'EAN_8'), false);
    assert.equal(h.scanCodeChecksumOk('012345678905', 'UPC_A'), true);
    assert.equal(h.scanCodeChecksumOk('012345678904', 'UPC_A'), false);
    assert.equal(h.scanCodeChecksumOk('01234565', 'UPC_E'), true);
    assert.equal(h.scanCodeChecksumOk('01234564', 'UPC_E'), false);
    assert.equal(h.scanCodeChecksumOk('DAILY123456', 'CODE_128'), null);
    assert.equal(h.scanCodeChecksumOk('anything', 'QR_CODE'), null);
});

test('shape pre-scan finds a barcode band and a QR module cluster, and ignores blank frames', () => {
    const band = scanShapeFor('barcode', set => {
        for (let y = 90; y < 150; y++) for (let x = 80; x < 240; x++) if (Math.floor(x / 4) % 2 === 0) set(x, y, 0);
    });
    assert.ok(band, 'barcode band should be found');
    assert.ok(band.sx <= 320 && band.sx + band.sw >= 960, JSON.stringify(band));
    assert.ok(band.sy < 360 && band.sy + band.sh > 600, JSON.stringify(band));
    assert.ok(band.hx >= band.sx && band.hx + band.hw <= band.sx + band.sw, JSON.stringify(band));
    assert.ok(band.hy >= band.sy && band.hy + band.hh <= band.sy + band.sh, JSON.stringify(band));
    assert.ok(band.hw < band.sw && band.hh < band.sh, 'highlight box should hug the bars, tighter than the decode region');

    const qr = scanShapeFor('qr', set => {
        for (let y = 70; y < 170; y++) for (let x = 110; x < 210; x++) if ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0) set(x, y, 0);
    });
    assert.ok(qr, 'qr cluster should be found');
    const cx = (qr.sx + qr.sw / 2) / 1280, cy = (qr.sy + qr.sh / 2) / 960;
    assert.ok(Math.abs(cx - 0.5) <= 0.12 && Math.abs(cy - 0.5) <= 0.12, `qr centre ${cx},${cy}`);

    assert.equal(scanShapeFor('barcode', () => { }), null);
    assert.equal(scanShapeFor('qr', () => { }), null);
});

test('scanner enhancement stretches contrast and multi-code dedupe keeps reading order', () => {
    const ctx = {};
    vm.createContext(ctx);
    const start = source.indexOf('function enhanceScanPixels(');
    assert.ok(start !== -1, 'enhanceScanPixels should exist');
    vm.runInContext(source.slice(start, source.indexOf('function prepOcrImage(', start)), ctx);
    const w = 4, data = new Uint8ClampedArray([
        100, 100, 100, 255, 100, 100, 100, 255, 156, 156, 156, 255, 156, 156, 156, 255
    ]);
    const out = ctx.enhanceScanPixels(data, w, 1);
    assert.equal(out.length, data.length);
    assert.equal(out[3], 255);
    assert.equal(out[0], 0);
    assert.equal(out[8], 255);
    assert.equal(
        JSON.stringify(ctx.dedupeScanCodes([
            { data: 'b', x: 0.7, y: 0.1 }, { data: 'a', x: 0.1, y: 0.1 },
            { data: 'b', x: 0.2, y: 0.9 }, { data: 'c', x: 0.5, y: 0.5 }
        ])),
        JSON.stringify(['a', 'b', 'c'])
    );
    assert.equal(ctx.scanTileRegions().length, 9);
});

function jsonGraphHarness() {
    const context = {};
    vm.createContext(context);
    const start = source.indexOf('function buildJsonGraph(');
    vm.runInContext(source.slice(start, source.indexOf('function loadSnapshots()', start)), context);
    return context;
}

test('json graph builder keeps primitives as parent rows and containers as linked nodes', () => {
    const h = jsonGraphHarness();
    const graph = h.buildJsonGraph({ name: 'Aegis', port: 8001, tags: ['a', 'b'], db: { host: 'x', opts: { ssl: true } }, empty: [], nothing: null });
    const byId = {};
    graph.nodes.forEach(node => { byId[node.id] = node; });
    assert.equal(graph.rootId, 'root');
    assert.equal(JSON.stringify(byId.root.rows.map(row => row.key)), JSON.stringify(['name', 'port', 'nothing']));
    assert.equal(byId.root.rows[0].vkind, 'string');
    assert.equal(byId.root.rows[1].text, '8001');
    assert.equal(byId.root.rows[2].vkind, 'null');
    assert.equal(JSON.stringify([...byId.root.children].sort()), JSON.stringify(['db', 'empty', 'tags']));
    assert.equal(byId.db.kind, 'object');
    assert.equal(byId.tags.kind, 'array');
    assert.equal(JSON.stringify(byId.tags.rows.map(row => row.key)), JSON.stringify(['0', '1']));
    assert.equal(byId.empty.rows.length, 0);
    assert.equal(byId['db.opts'].parentId, 'db');
    assert.equal(byId['db.opts'].rows[0].vkind, 'boolean');
    assert.ok(graph.edges.some(edge => edge.from === 'root' && edge.to === 'db' && edge.label === 'db'));
    assert.ok(graph.edges.some(edge => edge.from === 'db' && edge.to === 'db.opts' && edge.label === 'opts'));

    const primitive = h.buildJsonGraph('hello');
    assert.equal(primitive.nodes.length, 1);
    assert.equal(primitive.nodes[0].kind, 'value');
    assert.equal(primitive.nodes[0].rows[0].text, '"hello"');

    const capped = h.buildJsonGraph({ a: { b: { c: { d: 1 } } }, e: { f: 1 } }, 3);
    assert.equal(capped.nodes.length, 3);
    assert.equal(capped.truncated, true);
});

test('json graph layout places children right of parents without sibling overlap and honours collapse', () => {
    const h = jsonGraphHarness();
    const graph = h.buildJsonGraph({ name: 'Aegis', db: { host: 'x', opts: { ssl: true } }, empty: [], tags: ['a'] });
    const layout = h.layoutJsonGraph(graph, {});
    assert.ok(layout.positions.root && layout.positions.db && layout.positions['db.opts']);
    assert.ok(layout.positions.db.x > layout.positions.root.x + layout.positions.root.w);
    assert.ok(layout.positions['db.opts'].x > layout.positions.db.x + layout.positions.db.w);
    const siblings = ['db', 'empty', 'tags'].map(id => layout.positions[id]).sort((a, b) => a.y - b.y);
    for (let i = 1; i < siblings.length; i++) {
        assert.ok(siblings[i].y >= siblings[i - 1].y + siblings[i - 1].h, 'sibling nodes overlap');
    }
    const collapsedLayout = h.layoutJsonGraph(graph, { db: true });
    assert.ok(collapsedLayout.positions.db);
    assert.equal(collapsedLayout.positions['db.opts'], undefined);
});

test('organization helpers convert relay urls and round-trip the stored session', () => {
    const store = new Map();
    const context = {
        localStorage: {
            getItem: key => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        },
        window: { crypto: { randomUUID: () => 'abcd-ef01-2345' } },
        fetch: () => Promise.reject(new Error('unused'))
    };
    vm.createContext(context);
    const start = source.indexOf('function orgApiBase(');
    vm.runInContext(source.slice(start, source.indexOf('function loadSnapshots()', start)), context);
    assert.equal(context.orgApiBase('wss://daily-2.onrender.com'), 'https://daily-2.onrender.com');
    assert.equal(context.orgApiBase('ws://localhost:3000/'), 'http://localhost:3000');
    assert.equal(context.orgApiBase(''), '');
    assert.equal(context.orgDefaultBase('https://daily-2.onrender.com', 'file:', ''), 'http://127.0.0.1:8080');
    assert.equal(context.orgDefaultBase('https://daily-2.onrender.com', 'http:', 'http://127.0.0.1:9000/'), 'http://127.0.0.1:9000');
    assert.equal(context.orgDefaultBase('https://daily-2.onrender.com', 'http:', ''), 'https://daily-2.onrender.com');
    assert.equal(context.orgDefaultBase('https://daily-2.onrender.com/', 'https:', ''), 'https://daily-2.onrender.com');
    assert.equal(context.orgSessionLoad(), null);
    const session = { token: 'tok', org: { id: 'org-1', name: 'Acme' }, user: { id: 'user-1', role: 'owner' }, relay: 'https://relay.test' };
    context.orgSessionSave(session);
    assert.deepEqual(JSON.parse(JSON.stringify(context.orgSessionLoad())), session);
    context.orgSessionSave(null);
    assert.equal(context.orgSessionLoad(), null);

    /* Individual session persists until sign-out, and the account id is
       reused afterwards so the Vault/groups come back on the same device. */
    assert.equal(context.guestSessionLoad(), null);
    const guest = { id: 'guest-abcd1234', name: 'Alex' };
    context.guestSessionSave(guest);
    assert.deepEqual(JSON.parse(JSON.stringify(context.guestSessionLoad())), guest);
    const accountId = context.guestAccountId();
    assert.match(accountId, /^guest-/);
    assert.equal(context.guestAccountId(), accountId);
    context.guestSessionSave(null);
    assert.equal(context.guestSessionLoad(), null);
    assert.equal(context.guestAccountId(), accountId);

    assert.equal(JSON.stringify(context.orgAssignableMembers([
        { id: '1', name: 'Ada Admin', role: 'admin' },
        { id: '2', name: 'Ollie Owner', role: 'owner' },
        { id: '3', name: 'Mia Member', role: 'member' },
        { id: '4', name: 'No Role' }
    ])), JSON.stringify([
        { id: '2', name: 'Ollie Owner' },
        { id: '3', name: 'Mia Member' },
        { id: '4', name: 'No Role' }
    ]));
    assert.equal(JSON.stringify(context.orgAssignableMembers(null)), '[]');
    assert.equal(context.orgShareUrl('http://127.0.0.1:8080/', 'tok en'), 'http://127.0.0.1:8080/?orgShare=tok%20en');
    assert.equal(context.orgShareUrl('https://daily-2.onrender.com', 'abc'), 'https://daily-2.onrender.com/?orgShare=abc');
});

test('card planning helpers: due state, subtasks, blockers, labels and board filters', () => {
    const context = {};
    vm.createContext(context);
    const start = source.indexOf('const CARD_LABEL_PALETTE');
    vm.runInContext(source.slice(start, source.indexOf('function CardModal({', start)), context);
    const now = new Date(2026, 11, 13, 12).getTime();
    const overdue = context.cardDueInfo({ dueDate: '2026-12-10' }, now);
    assert.equal(overdue.overdue, true);
    assert.equal(overdue.days, -3);
    assert.equal(context.cardDueInfo({ dueDate: '2026-12-13' }, now).today, true);
    assert.equal(context.cardDueInfo({ dueDate: '2026-12-20' }, now).soon, true);
    assert.equal(context.cardDueInfo({ dueDate: '2026-12-10', doneAt: '2026-12-11T00:00:00Z' }, now).overdue, false);
    assert.equal(context.cardDueInfo({}, now), null);
    assert.deepEqual(JSON.parse(JSON.stringify(context.cardSubtaskProgress({ subtasks: [{ done: true }, { done: false }, {}] }))), { total: 3, done: 1 });
    const byId = { a: { id: 'a', task: 'A', doneAt: 'x' }, b: { id: 'b', task: 'B' } };
    assert.equal(JSON.stringify(context.cardOpenBlockers({ id: 'c', blockedBy: ['a', 'b', 'c', 'missing'] }, byId).map(c => c.id)), JSON.stringify(['b']));
    assert.deepEqual(context.cleanCardLabels([' Bug ', 'Bug', '', 'Design', 'x'.repeat(40)]).length, 3);
    const grouped = context.groupBacklogCards(
        [{ id: '1', backlogGroup: 'Bugs' }, { id: '2' }, { id: '3', backlogGroup: 'Next Sprint' }, { id: '4', backlogGroup: 'Bugs' }, { id: '5', backlogGroup: 'Later' }],
        ['Next Sprint', 'Backlog']);
    assert.equal(JSON.stringify(grouped.map(g => g.name)), JSON.stringify(['Next Sprint', 'Bugs', 'Later', 'Backlog']));
    assert.equal(JSON.stringify(grouped.map(g => g.cards.map(c => c.id))), JSON.stringify([['3'], ['1', '4'], ['5'], ['2']]));
    assert.equal(JSON.stringify(context.groupBacklogCards([], ['Backlog']).map(g => g.name)), JSON.stringify(['Backlog']));
});

test('backlog tab wiring: groups persisted, tickets move to board columns', () => {
    assert.ok(source.includes('function BacklogView'));
    assert.ok(source.includes('daily_backlog_groups_v1'));
    assert.ok(source.includes('function moveBacklogCardToBoard'));
    assert.ok(source.includes("['backlog', 'Backlog', 'Layers']"));
    assert.ok(source.includes('New epic — e.g. Mobile app'));
    assert.ok(source.includes("label: 'Move to board'"));
    assert.ok(source.includes("{orgSession && boardTab === 'backlog' ? ("), 'backlog view only for org sessions');
    assert.equal(source.includes("label: 'TO DO'"), false);
});

test('board toolbar features were removed (no views, filters, templates or inbox)', () => {
    assert.equal(source.includes('daily_board_view'), false);
    assert.equal(source.includes('daily_saved_filters'), false);
    assert.equal(source.includes('daily_inbox_v1'), false);
    assert.equal(source.includes('function BoardCalendarView'), false);
    assert.equal(source.includes('Add template columns'), false);
    /* Card face actions live in the ⋯ menu, not as inline meta buttons. */
    assert.ok(source.includes("aria-label={'Card actions: ' + card.task}"));
    assert.ok(source.includes('Move to column…'));
    assert.equal(source.includes('title="Move to any column"'), false);
    /* Card detail: no subtitle/due pill up top; subtasks/deps/comments behind buttons. */
    assert.equal(source.includes('Set due date'), false);
    assert.equal(source.includes('{colData.label} · Created {age}'), false);
    assert.ok(source.includes('const [showSubtasks, setShowSubtasks] = useState(false)'));
    assert.ok(source.includes('const [showDeps, setShowDeps] = useState(false)'));
    /* Card description focus mode mirrors Scratch Pad: a full-viewport portal
       (fixed overlay fallback where native fullscreen is unavailable). */
    assert.ok(source.includes('className="card-desc-focus"'));
    assert.ok(source.includes('ReactDOM.createPortal('));
    assert.ok(source.includes('descFocusRef.current?.requestFullscreen'));
    assert.ok(source.includes('teamAvatar(assignee, true)'));
    assert.equal(/\.card-age \{[^}]*margin-left: auto/.test(source), false, 'age must sit flush left, not auto-centered');
    assert.ok(source.includes('const [showDeps, setShowDeps]'));
    assert.ok(source.includes("const [commentsOpen, setCommentsOpen] = useState(false)"));
    /* Card face: subtask count text only (no progress bar), age first in meta row. */
    assert.equal(source.includes('className="card-subtask-bar"'), false);
    const cardFn = source.slice(source.indexOf('function Card({'), source.indexOf('/* ── COLUMN ── */'));
    assert.ok(cardFn.indexOf('card-age') > -1 && cardFn.indexOf('card-age') < cardFn.indexOf('due-badge'));
    /* Due-date editors and the color clear button are gone from the card UI. */
    assert.equal(source.includes('aria-label="Due date"'), false);
    assert.equal(source.includes('aria-label="Clear due date"'), false);
    const cardModalStart = source.indexOf('function CardModal({');
    const cardModalSegment = source.slice(cardModalStart, source.indexOf('function AddCardModal({', cardModalStart));
    assert.equal(cardModalSegment.includes('aria-label="Clear card color"'), false);
    /* Add Card opens the same CardModal editing dialog in draft (isNew) mode. */
    const addCardSegment = source.slice(source.indexOf('function AddCardModal({'), source.indexOf('function AddColModal({'));
    assert.ok(addCardSegment.includes('<CardModal'));
    assert.ok(addCardSegment.includes('isNew'));
    assert.equal(source.includes('Labels (comma-separated)'), false);
});

test('floating pill dropdown replaces native selects in card editor and org screens', () => {
    const pillSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'pill-select.js'), 'utf8');
    assert.ok(pillSource.includes('function PillSelect(props)'));
    assert.ok(pillSource.includes('root.PillSelect = PillSelect'));
    assert.ok(pillSource.includes("e.key === 'ArrowDown'"));
    assert.ok(pillSource.includes("'aria-activedescendant'"));
    assert.ok(pillSource.includes('maxHeight: 280'));
    assert.ok(pillSource.includes("overflowY: 'auto'"));
    assert.ok(pillSource.includes("overscrollBehavior: 'contain'"));
    assert.ok(pillSource.includes('scrollIntoView'));
    assert.ok(source.includes('src/core/pill-select.js'));
    assert.ok(source.includes('window.DailyIcon = Icon'));
    assert.ok(source.includes('ariaLabel="Status"'));
    assert.ok(source.includes('ariaLabel="Assigned to"'));
    assert.ok(source.includes('ariaLabel="Priority"'));
    assert.ok(source.includes('ariaLabel="Auto-delete"'));
    assert.ok(source.includes('ariaLabel="Choose a team member"'));
    assert.ok(source.includes('ariaLabel="New member role"'));
    assert.equal(source.includes('aria-label="Auto-delete" value='), false);
});

test('fast boot: animated boot icon, parallel script prefetch, network-first navigation cache', () => {
    assert.ok(source.includes('class="boot-icon"'));
    assert.ok(source.includes('@keyframes bootIconReveal'));
    assert.ok(source.includes('Promise.all(SCRIPTS.map(function (spec)'));
    assert.ok(source.includes("navigator.serviceWorker.register('./sw.js')"));
    assert.equal(source.includes('daily-shell-v14'), false);
    const swSource = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    assert.ok(swSource.includes('daily-shell-v17'));
    assert.ok(swSource.includes('daily-offline-v12'));
    assert.ok(swSource.includes('url.origin !== self.location.origin'));
    assert.ok(source.includes('daily_prefetch_basics_at'));
    assert.ok(source.includes('staleWeather'));
    assert.ok(source.includes("url: './vendor/react.production.min.js'"));
    assert.ok(source.includes("url: './vendor/babel.min.js'"));
    assert.equal(source.includes('https://unpkg.com/react@'), false);
    assert.ok(swSource.includes("request.mode === 'navigate'"));
    assert.ok(source.includes('<script defer src="./src/core/pill-select.js"></script>'));
    /* Boot logo animation: 3D tile reveal, masked letter rise, dropping dot,
       static aurora backdrop, and a reduced-motion fallback. */
    assert.ok(source.includes('@keyframes bootRise'));
    assert.ok(source.includes('@keyframes bootDotDrop'));
    assert.equal(source.includes('@keyframes bootRuleDraw'), false);
    /* Smoothness: no animated filters or giant moving layers in the boot
       animation — transform/opacity only, static baked-in aurora. */
    assert.equal(source.includes('@keyframes bootAuroraA'), false);
    assert.equal(source.includes('will-change: transform, filter'), false);
    assert.equal(source.includes('filter: blur(7px)'), false);
    assert.ok(source.includes('class="boot-letter"'));
    assert.ok(source.includes('class="boot-mask"'));
    assert.ok(source.includes('prefers-reduced-motion'));
    assert.equal(source.includes('@keyframes bootRing'), false);
    assert.equal(source.includes('@keyframes bootShine'), false);
});

test('optional bootstrap scripts are loaded with their spec (not the array index)', () => {
    /* Array.map passes (spec, index, array); loadScript(spec, prefetchedCode)
       would treat the index as prefetched code and never fetch the script. */
    assert.ok(!source.includes('OPTIONAL_SCRIPTS.map(loadScript)'),
        'passing loadScript directly skips fetching the optional scripts');
    assert.ok(source.includes('OPTIONAL_SCRIPTS.map(function (spec) { return loadScript(spec); })'));
});

test('label preview supports rotate and mouse-wheel zoom', () => {
    assert.ok(source.includes('aria-label="Rotate label"'));
    assert.ok(source.includes("addEventListener('wheel', onWheel, { passive: false })"));
    assert.ok(source.includes('rotate(${rotation}deg) scale(${scale})'));
    assert.ok(source.includes('aria-label="Zoom in"'));
    assert.ok(source.includes('aria-label="Zoom out"'));
});

test('organization account page renders in the main area instead of a fixed overlay', () => {
    assert.ok(source.includes('organization: showOrgPanel'), 'organization joins the one-feature-at-a-time views');
    assert.ok(source.includes('{showOrgPanel && <div className="feature-view-host"><OrgPanel'));
    assert.ok(!source.includes("position: 'fixed', inset: 0, zIndex: 2000"),
        'the account page must not cover the app as a separate full-screen overlay');
    /* Email sign-in is the focused primary action on the choose screen, and
       the email field takes focus once it (or org sign-in) is opened. */
    assert.ok(source.includes("className=\"btn primary\" autoFocus style={{ padding: '6px 14px', fontSize: 12 }} onClick={() => { setError(''); setView('personal'); }}"));
    assert.ok(source.includes('value={personalEmail} placeholder="you@example.com"'));
    assert.ok(source.includes("autoFocus={personalMode === 'login'}"));
});

test('CardModal derived color values are declared after the color state (no TDZ)', () => {
    const start = source.indexOf('function CardModal({');
    const colorState = source.indexOf("const [color, setColor] = useState(card.color || '');", start);
    const colorName = source.indexOf('const cardColorName', start);
    assert.ok(colorState > start && colorName > colorState, 'cardColorName must come after the color useState');
    assert.ok(source.indexOf('const priorityFlagColor', start) > colorState);
});

test('share join view survives the signed-out session effect', () => {
    assert.ok(source.includes("if (!sessionToken && !(session && session.org)) { if (!shareToken) setView('choose'); return; }"),
        'signed-out recipients of a share link must stay on the join view');
    assert.ok(source.includes("if (!shareToken) setView('home')"));
    assert.ok(source.includes("?orgShare=") || source.includes("get('orgShare')"));
});

const featureSource = source.slice(source.indexOf('const APP_FEATURES = ['), source.indexOf('function useGuideFocus'));
const features = vm.runInNewContext(featureSource + '\nAPP_FEATURES');
const actionSource = source.slice(source.indexOf('function runFeature(id)'), source.indexOf('function addToast(msg'));
const keyStart = source.indexOf('if (showTour || e.defaultPrevented');
const keySource = source.slice(source.lastIndexOf('useEffect(() => {', keyStart), source.indexOf('function closeFeaturePanels'));

function harness(overrides = {}) {
    const calls = [];
    let listener;
    const context = {
        APP_FEATURES: features, cols: [{ id: 'todo' }], activeRoom: '', conflicts: [],
        showTour: false, openCard: null, quickMove: null, addCardCol: null,
        showAddCol: false, showShortcuts: false, showEditor: false, showDraw: false,
        showAi: false, showKroki: false, showBase64: false, showZpl: false,
        showPdf: false, showImage: false,
        showJson: false, showCalendar: false, showOcr: false, showDiff: false,
        showXml: false, showYaml: false, showRegex: false, showSql: false, showApi: false,
        showCase: false, showFileSharing: false, showEncoding: false, showFakeData: false, showDevToolkit: false, showPoker: false, showTeamPanelState: false, showCommandPalette: false, baseView: 'board', showColor: false, showTypography: false, showLayout: false, showEffects: false, showAssets: false, showDesignSystem: false, showHrSurvey: false, showHrPoll: false, showPersonalVault: false, showPersonalSplit: false, showPersonalConversion: false, showPersonalUnits: false,
        openFeatureCategory: null, mobileFeatureMenuOpen: false,
        showSyncModal: false, showConflicts: false,
        commitRef: { current: null },
        document: { querySelector: () => null },
        window: { addEventListener: (_, fn) => { listener = fn; }, removeEventListener: () => {} },
        useEffect: fn => fn(), setTimeout: fn => fn(),
        searchRef: { current: { focus: () => calls.push(['focusSearch']) } },
    };
    for (const name of new Set(actionSource.match(/\bset[A-Z]\w+/g))) {
        if (context[name]) continue;
        context[name] = value => calls.push([name, typeof value === 'function' ? value(false) : value]);
    }
    for (const name of ['closeFeaturePanels', 'addToast', 'refreshAge', 'enableNotifications',
        'importJSON', 'exportJSON', 'installPwa', 'setSearch']) {
        context[name] = (...args) => calls.push([name, ...args]);
    }
    Object.assign(context, overrides);
    vm.createContext(context);
    vm.runInContext(actionSource + '\n' + keySource, context);
    return {
        calls,
        run: id => context.runFeature(id),
        press: (key, extra = {}) => listener({
            key, ctrlKey: false, metaKey: false, altKey: false,
            target: { closest: () => null },
            preventDefault: () => calls.push(['preventDefault']),
            ...extra,
        }),
    };
}

test('every feature has a unique shortcut, description, tour step and executable action', () => {
    assert.equal(new Set(features.map(f => f.key)).size, features.length);
    assert.equal(new Set(features.map(f => f.id)).size, features.length);
    const stepsSource = source.match(/const TOUR_STEPS = useMemo\(\(\) => (\[[\s\S]*?\n            \]), \[\]\)/)[1];
    const steps = vm.runInNewContext(stepsSource, { APP_FEATURES: features });
    for (const feature of features) {
        assert.ok(feature.body.length > 20, feature.id);
        assert.ok(steps.some(step => step.title === feature.label && step.shortcut === feature.key), feature.id);
        const h = harness();
        h.run(feature.id);
        assert.ok(h.calls.length, feature.id);
        assert.ok(!h.calls.some(call => call[1] === 'This feature is not available.'), feature.id);
    }
});

test('letter shortcuts are case-insensitive and cover every registered feature', () => {
    for (const feature of features) {
        const expected = harness();
        expected.run(feature.id);
        const actual = harness();
        actual.press(feature.key.toUpperCase());
        assert.deepEqual(actual.calls.slice(1), expected.calls, feature.id);
        assert.equal(actual.calls[0][0], 'preventDefault');
    }
});

test('typing, modal editing, tour, composition, repeats and browser shortcuts do not launch features', () => {
    for (const overrides of [{ showTour: true }, { openCard: {} }, { quickMove: {} }, { showEditor: true },
        { showCalendar: true }, { showDraw: true }, { showSyncModal: true }, { showShortcuts: true },
        { showPdf: true }, { showImage: true }, { showFakeData: true }, { showDevToolkit: true }, { showPoker: true }, { showColor: true }, { showTypography: true }, { showLayout: true }, { showEffects: true }, { showAssets: true }, { showDesignSystem: true }, { showHrSurvey: true }, { showHrPoll: true }, { showPersonalVault: true }, { showPersonalSplit: true }]) {
        const h = harness(overrides);
        h.press('n');
        assert.deepEqual(h.calls, []);
    }
    for (const extra of [{ ctrlKey: true }, { metaKey: true }, { altKey: true },
        { isComposing: true }, { repeat: true }, { defaultPrevented: true },
        { target: { closest: () => ({}) } }]) {
        const h = harness();
        h.press('n', extra);
        assert.deepEqual(h.calls, []);
    }
});

test('Escape closes tools even from an input, but not over a tour or confirmation', () => {
    const h = harness();
    h.press('Escape', { target: { closest: () => ({}) } });
    assert.ok(h.calls.some(call => call[0] === 'closeFeaturePanels'));
    assert.ok(h.calls.some(call => call[0] === 'setSearch' && call[1] === ''));
    const confirmation = harness({ document: { querySelector: () => ({}) } });
    confirmation.press('Escape');
    assert.deepEqual(confirmation.calls, []);
});

test('new card without columns opens column creation and reports the requirement', () => {
    const h = harness({ cols: [] });
    h.run('card');
    assert.ok(h.calls.some(call => call[0] === 'addToast' && call[2] === 'error'));
    assert.ok(h.calls.some(call => call[0] === 'setShowAddCol' && call[1] === true));
});

test('history opens Time Machine and calendar opens Events', () => {
    for (const [id, tab] of [['history', 'timemachine'], ['calendar', 'events']]) {
        const h = harness();
        h.run(id);
        assert.ok(h.calls.some(call => call[0] === 'setCalendarInitialTab' && call[1] === tab));
        assert.ok(h.calls.some(call => call[0] === 'setShowCalendar' && call[1] === true));
    }
});

test('tour resolves targets in priority order instead of matching the first DOM container', () => {
    const helper = source.slice(source.indexOf('function findTourTarget('), source.indexOf('function Tour('));
    const icon = { getBoundingClientRect: () => ({ width: 30, height: 30 }) };
    const menu = { getBoundingClientRect: () => ({ width: 200, height: 32 }) };
    const hidden = { getBoundingClientRect: () => ({ width: 0, height: 0 }) };
    const elements = { icon: [icon], menu: [menu], hidden: [hidden] };
    const context = {
        document: { querySelectorAll: selector => elements[selector] || [] },
        getComputedStyle: () => ({ visibility: 'visible', display: 'block' }),
    };
    vm.createContext(context);
    vm.runInContext(helper, context);
    assert.equal(context.findTourTarget('icon, menu'), icon);
    assert.equal(context.findTourTarget('hidden, menu'), menu);
    assert.equal(context.findTourTarget('missing'), null);
    assert.equal(context.findTourTarget(null), null);
    context.getComputedStyle = element => ({ visibility: element === icon ? 'hidden' : 'visible' });
    assert.equal(context.findTourTarget('icon, menu'), menu);
});

test('feature tour points to exact controls and menu entries, never a generic tools container', () => {
    const stepsSource = source.match(/const TOUR_STEPS = useMemo\(\(\) => (\[[\s\S]*?\n            \]), \[\]\)/)[1];
    const steps = vm.runInNewContext(stepsSource, { APP_FEATURES: features });
    for (const feature of features) {
        const step = steps.find(step => step.title === feature.label);
        assert.equal(step.target, `[data-tour="${feature.target || feature.id}"], [data-tour="menu:${feature.id}"]`);
        assert.equal(step.icon, feature.icon);
        assert.equal(step.menuTarget, feature.id !== 'tools');
    }
    assert.ok(source.includes('data-tour-connector'));
    assert.ok(source.includes('data-tour="add-column"'));
    assert.ok(!source.includes('target: `[data-tour="${feature.target || feature.id}"], [data-tour="mobile-menu"]'));
});

test('Device Sync and Collaborate have different launchers and keyboard shortcuts', () => {
    const sync = harness();
    sync.run('sync');
    assert.ok(sync.calls.some(call => call[0] === 'setSyncDialog' && call[1] === 'device'));
    const collab = harness();
    collab.run('collaborate');
    assert.ok(collab.calls.some(call => call[0] === 'setSyncDialog' && call[1] === 'collaborate'));
    assert.notEqual(features.find(feature => feature.id === 'sync').key, features.find(feature => feature.id === 'collaborate').key);
    assert.ok(!source.includes('Existing device sync (merge personal boards)'));
});

function finalBoardHarness(failKey) {
    const DailySync = require('../src/core/sync-engine');
    const { diffChars } = require('../Backend/node_modules/diff');
    const engine = DailySync.createEngine({ actor: 'test', diffChars });
    const snapshot = { cols: [{ id: 'todo', label: 'Todo' }], cards: { todo: [{ id: 'a', task: 'Agreed final value' }] }, scratch: 'Shared final scratch',
        scratchTabs: [{ id: 'notes', label: 'Final notes', content: 'Agreed second tab' }] };
    engine.capture({ cols: [], cards: {}, scratch: '' }, snapshot);
    const data = new Map([['daily_v5', 'old board'], ['daily_scratch', 'old scratch'], ['daily_sync_v2', 'old records']]);
    let failed = false;
    const storage = {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => {
            if (key === failKey && !failed) { failed = true; throw new Error('Storage full'); }
            data.set(key, value);
        },
        removeItem: key => data.delete(key),
    };
    const helper = source.slice(source.indexOf('function saveFinalDeviceBoard('), source.indexOf('function DeviceSyncModal('));
    const context = { DailySync, Diff: { diffChars }, console };
    vm.createContext(context);
    vm.runInContext(helper, context);
    return { data, records: engine.getRecords(), save: records => context.saveFinalDeviceBoard(storage, records) };
}

test('explicit final commit persists original board, scratch and causal records together', () => {
    const h = finalBoardHarness();
    h.save(h.records);
    assert.equal(JSON.parse(h.data.get('daily_v5')).cards.todo[0].task, 'Agreed final value');
    assert.equal(h.data.get('daily_scratch'), 'Shared final scratch');
    assert.deepEqual(JSON.parse(h.data.get('daily_sync_v2')).records, JSON.parse(JSON.stringify(h.records)));
    const engine = require('../src/core/sync-engine').createEngine({ actor: 'reload', records: JSON.parse(h.data.get('daily_sync_v2')).records });
    assert.equal(engine.materialize().scratchTabs[0].content, 'Agreed second tab');
    assert.equal(JSON.parse(h.data.get('daily_device_commit_backup')).daily_v5, 'old board');
});

const moveSource = source.slice(source.indexOf('function moveBoardColumn('), source.indexOf('function QuickMoveModal('));
const moves = vm.runInNewContext(moveSource + '\n({ moveBoardColumn, moveBoardCard })');
const moveColumns = [{ id: 'TODO', label: 'Todo' }, { id: 'DONE', label: 'Done' }, { id: 'OTHER', label: 'Other', locked: true }];
const moveCards = { TODO: [{ id: 'a', task: 'A', comments: [{ id: 'note', text: 'Keep me' }] }, { id: 'b', task: 'B' }, { id: 'c', task: 'C' }], DONE: [{ id: 'd', task: 'D' }], OTHER: [] };
const ids = cards => Array.from(cards, card => card.id);

test('one-click card destinations append, preserve details and update Done timestamps', () => {
    const next = moves.moveBoardCard(moveCards, moveColumns, 'a', 'TODO', 'DONE', undefined, 'now');
    assert.deepEqual(ids(next.DONE), ['d', 'a']);
    assert.deepEqual(ids(next.TODO), ['b', 'c']);
    assert.equal(next.DONE[1].comments[0].text, 'Keep me');
    assert.equal(next.DONE[1].doneAt, 'now');
    const back = moves.moveBoardCard(next, moveColumns, 'a', 'DONE', 'OTHER', undefined, 'later');
    assert.deepEqual(ids(back.OTHER), ['a']);
    assert.equal(back.OTHER[0].doneAt, undefined);
    assert.deepEqual(ids(moveCards.TODO), ['a', 'b', 'c']);
});

const pdfContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8'), pdfContext);
const pdfTools = pdfContext.window.DailyPdfTools;

test('PDF manual replacement warning requires an open page and a matching pending replacement', () => {
    const editorSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8');
    const condition = editorSource.match(/\n\s+([^\n]+) && h\('div', \{ className: 'pdf-manual-replacement'/)[1];
    const visible = (page, manualReplacement) => !!vm.runInNewContext(condition, { page, manualReplacement });
    assert.equal(visible(undefined, null), false);
    assert.equal(visible(undefined, { pageId: 'old-page' }), false);
    assert.equal(visible({ id: 'page-1' }, null), false);
    assert.equal(visible({ id: 'page-1' }, { pageId: 'old-page' }), false);
    assert.equal(visible({ id: 'page-1' }, { pageId: 'page-1' }), true);
});

test('PDF text color detection accepts anti-aliased ink and rejects genuinely different colors and unsafe backgrounds', () => {
    const context = { window: {} };
    let pixels;
    context.document = { createElement: () => ({ getContext: () => ({
        scale() {}, rotate() {}, translate() {}, drawImage() {},
        getImageData: () => ({ data: pixels })
    }) }) };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8'), context);
    const tools = context.window.DailyPdfTools;
    const target = { x: 10, y: 10, width: 10, height: 10, angle: 0 };
    const width = 36, height = 39;
    const fixture = (paper, ink, shades) => {
        pixels = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const inside = x >= 5 && x < width - 5 && y >= 5 && y < height - 5;
            const color = inside ? shades[(x + y) % shades.length] || ink : paper;
            pixels.set([...color, 255], (y * width + x) * 4);
        }
    };
    fixture([255, 255, 255], [0, 0, 0], [[0, 0, 0], [65, 65, 65], [120, 120, 120]]);
    assert.equal(tools.textPatchColors(target, {}, 100, 100).fill, '#000000');
    fixture([255, 255, 255], [180, 20, 40], [[180, 20, 40], [195, 67, 83], [217, 138, 148]]);
    assert.equal(tools.textPatchColors(target, {}, 100, 100).fill, '#b41428');
    fixture([255, 255, 255], [0, 0, 0], [[0, 0, 0], [255, 0, 0]]);
    assert.throws(() => tools.textPatchColors(target, {}, 100, 100), /multiple colors or artwork/);
    for (let x = 0; x < width; x++) pixels.set([0, 0, 0, 255], x * 4);
    assert.throws(() => tools.textPatchColors(target, {}, 100, 100), /complex background/);
    pixels[3] = 0;
    assert.throws(() => tools.textPatchColors(target, {}, 100, 100), /page edge/);
});

test('PDF text detects named font families and original bold/italic styles', () => {
    for (const [name, family, weight, style] of [
        ['ABCDEF+Arial-BoldItalicMT', 'Arial', 'bold', 'italic'],
        ['Consolas-Italic', 'Consolas', 'normal', 'italic'],
        ['SegoeUI-Semibold', 'Segoe UI', 'bold', 'normal'],
        ['Garamond', 'Garamond', 'normal', 'normal'],
        ['Times-BoldItalic', 'Times New Roman', 'bold', 'italic'],
        ['Courier-Oblique', 'Courier New', 'normal', 'italic']
    ]) {
        const detected = pdfTools.sourceFontStyle(name);
        assert.equal(detected.family, family, name);
        assert.equal(detected.weight, weight, name);
        assert.equal(detected.style, style, name);
    }
});

test('PDF subset fonts keep available glyphs when typing missing characters and match a full device font when available', () => {
    const original = { parsed: { hasGlyphForCodePoint: code => code === 65 }, face: {},
        family: 'RecoveredFont', fallback: 'Garamond' };
    const exact = pdfTools.sourceTextFont(original, 'A A');
    assert.equal(exact.fontFamily, 'RecoveredFont');
    assert.equal(exact.sourceFontExact, true);
    const partial = pdfTools.sourceTextFont(original, 'AB');
    assert.equal(partial.fontFamily, 'RecoveredFont, "Garamond"');
    assert.equal(partial.sourceFontMethod, 'partial');
    assert.equal(partial.sourceFontExact, false);
    assert.equal(pdfTools.sourceTextFont(original, 'B').fontFamily, 'Garamond');
    original.localFace = {}; original.localFamily = 'FullDeviceFont';
    const device = pdfTools.sourceTextFont(original, 'AB');
    assert.equal(device.fontFamily, 'FullDeviceFont');
    assert.equal(device.sourceFontMethod, 'device');
    assert.equal(device.sourceFontExact, true);
    assert.equal(pdfTools.sourceTextFont(original, 'A').fontFamily, 'RecoveredFont');
});

test('PDF replacement text keeps detected styling and width without bitmap object caching', () => {
    class ObjectStub {
        constructor(text, properties) {
            if (typeof text === 'string') { this.text = text; this.width = text.length * 5; }
            else properties = text;
            Object.assign(this, { lineHeight: 1, _fontSizeFraction: 0.2 }, properties);
        }
        set(key, value) { Object.assign(this, typeof key === 'string' ? { [key]: value } : key); }
        _getLeftOffset() { return 0; }
        _getTopOffset() { return 0; }
        getHeightOfLine() { return 10; }
        calcTransformMatrix() { return [this.scaleX, 0, 0, 1, this.left, this.top]; }
    }
    const context = { window: {}, crypto: { randomUUID: () => 'mask-id' }, fabric: {
        IText: ObjectStub, Rect: ObjectStub, Point: class { constructor(x, y) { Object.assign(this, { x, y }); } },
        util: { transformPoint: (point, matrix) => ({ x: point.x * matrix[0] + matrix[4], y: point.y + matrix[5] }) }
    } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8'), context);
    const target = { text: 'Original', x: 40, y: 80, width: 60, height: 12, angle: 0,
        fontFamily: 'Recovered', fontWeight: 'bold', fontStyle: 'italic', sourceFontExact: true, sourceFontMethod: 'embedded' };
    const { object, mask } = context.window.DailyPdfTools.replacementObjects(target, '#ddeeff', '#bb2244');
    assert.equal(object.fontFamily, 'Recovered');
    assert.equal(object.fontWeight, 'bold');
    assert.equal(object.fontStyle, 'italic');
    assert.equal(object.fill, '#bb2244');
    assert.equal(object.fontSize, 12);
    assert.equal(object.width * object.scaleX, 60);
    assert.equal(object.objectCaching, false);
    assert.equal(object.top + 8, target.y + target.height);
    assert.equal(mask.fill, '#ddeeff');
    assert.equal(mask.selectable, false);
    assert.equal(object.replacementMask, mask.name);
});

test('PDF font recovery retries converted font data and extracts embedded fonts even without PDF.js font data', async () => {
    const attempts = [], added = [];
    const context = { window: {}, crypto: { randomUUID: () => String(attempts.length) },
        document: { fonts: { add: face => added.push(face) } } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8'), context);
    let embeddedBytes = new Uint8Array([1]);
    const descriptor = { lookupMaybe: key => key === 'FontFile2' ? {} : undefined };
    const font = { get: () => ({ decodeText: () => 'TestFont' }),
        lookupMaybe: key => key === 'FontDescriptor' ? descriptor : undefined };
    const resources = { lookupMaybe: key => key === 'Font' ? { entries: () => [[{}, font]] } : undefined };
    const pdf = { getPage: () => ({ node: { Resources: () => resources } }), context: { lookup: value => value } };
    context.PDFLib = { PDFName: { of: key => key }, decodePDFRawStream: () => ({ decode: () => embeddedBytes }) };
    context.FontFace = class {
        constructor(family, bytes, descriptors) { Object.assign(this, { family, bytes, descriptors }); }
        async load() { if (typeof this.bytes === 'string') throw new Error('Device font not installed'); return this; }
    };
    context.window.fontkit = { create: bytes => {
        attempts.push(bytes[0]);
        if (bytes[0] === 1) throw new Error('Unsupported original font program');
        return { subfamilyName: 'Bold Italic', fullName: 'TestFont Bold Italic', hasGlyphForCodePoint: () => true };
    } };
    const tools = context.window.DailyPdfTools;
    const detected = tools.sourceFontStyle('TestFont-BoldItalic');
    const recovered = await tools.recoverSourceFont(pdf, 1, { name: 'TestFont', data: new Uint8Array([2]) }, detected);
    assert.deepEqual(attempts, [1, 2]);
    assert.equal(recovered.bytes[0], 2);
    assert.equal(recovered.fontWeight, 'bold');
    assert.equal(recovered.fontStyle, 'italic');
    assert.match(recovered.recoveryErrors[0], /Unsupported original font/);
    assert.equal(added.length, 1);
    attempts.length = 0; embeddedBytes = new Uint8Array([2]);
    const embeddedOnly = await tools.recoverSourceFont(pdf, 1, { name: 'TestFont' }, detected);
    assert.deepEqual(attempts, [2]);
    assert.ok(embeddedOnly.face);
    embeddedBytes = null;
    context.FontFace = class {
        constructor(family, source, descriptors) { Object.assign(this, { family, source, descriptors }); }
        async load() {
            if (this.source !== 'local("Garamond Italic")' && this.source !== 'local("Helvetica")') throw new Error('Font not installed');
            return this;
        }
    };
    const installed = await tools.recoverSourceFont(pdf, 1, { name: 'Garamond-Italic' }, tools.sourceFontStyle('Garamond-Italic'));
    assert.ok(installed.localFace);
    assert.equal(installed.localFace.descriptors.style, 'italic');
    const unavailable = await tools.recoverSourceFont(pdf, 1, { name: 'UnknownCustom' }, tools.sourceFontStyle('UnknownCustom'));
    assert.equal(unavailable.localFace, undefined, 'A generic fallback must not be reported as an exact device font match');
});

test('Layout-preserving Markdown keeps stable block identities and rejects structural changes', () => {
    const blocks = [{ id: 'text-1', source: 'Title' }, { id: 'text-2', source: 'Body' }];
    const source = pdfTools.layoutSource(blocks);
    assert.deepEqual(Array.from(pdfTools.parseLayoutSource(source, blocks)), ['Title', 'Body']);
    assert.deepEqual(Array.from(pdfTools.parseLayoutSource(source.replace('Body', '**Edited**'), blocks)), ['Title', '**Edited**']);
    assert.throws(() => pdfTools.parseLayoutSource(source.replace('<!-- pdf-block:text-2 -->', ''), blocks), /Keep each pdf-block/);
    assert.throws(() => pdfTools.parseLayoutSource(source.replace('text-2', 'text-3'), blocks), /original order/);
    assert.throws(() => pdfTools.parseLayoutSource('New paragraph\n' + source, blocks), /Keep each pdf-block/);
});

test('Layout-preserving Markdown changes only edited annotations and rejects overflow atomically', async () => {
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'editors', 'pdf-editor.js'), 'utf8'), context);
    const tools = context.window.DailyPdfTools;
    class Text {
        constructor(data) { Object.assign(this, JSON.parse(JSON.stringify(data))); this.initDimensions(); }
        set(properties) { Object.assign(this, properties); return this; }
        initDimensions() { this._textLines = this.text.split('\n'); this.width = Math.max(...this._textLines.map(line => line.length)) * 6; this.height = this._textLines.length * 12; }
        setCoords() {}
        toObject() { const { _textLines, ...data } = this; return data; }
    }
    context.fabric = { util: { enlivenObjects: (objects, callback) => callback(objects.map(object => new Text(object))) } };
    const object = { type: 'i-text', name: 'annotation-1', text: 'Original label', left: 60, top: 90, fill: '#cc2233', fontSize: 12, fontFamily: 'TestFont' };
    const originalOverlay = { objects: [
        { type: 'rect', name: 'artwork', left: 10, top: 10, fill: '#124488', width: 200, height: 100 },
        object, { type: 'image', name: 'picture', src: 'fixture', left: 220, top: 140 }
    ] };
    const blocks = [{ id: 'text-1', source: 'Original label', object }];
    const markdown = { blocks, originalOverlay, source: tools.layoutSource(blocks) };
    const noChange = await tools.layoutEdits(markdown, () => { throw new Error('Unchanged blocks must not be re-rendered'); });
    assert.deepEqual(JSON.parse(JSON.stringify(noChange)), originalOverlay);
    const lexer = text => [{ type: 'paragraph', tokens: [{ type: 'text', text }] }];
    markdown.source = tools.layoutSource([{ ...blocks[0], source: 'Edited' }]);
    const edited = await tools.layoutEdits(markdown, lexer);
    assert.deepEqual(JSON.parse(JSON.stringify(edited.objects[0])), originalOverlay.objects[0]);
    assert.deepEqual(JSON.parse(JSON.stringify(edited.objects[2])), originalOverlay.objects[2]);
    assert.equal(edited.objects[1].text, 'Edited');
    assert.equal(edited.objects[1].fill, '#cc2233');
    assert.equal(edited.objects[1].fontFamily, 'TestFont');
    assert.equal(edited.objects[1].left, 60);
    assert.equal(edited.objects[1].top, 90);
    markdown.source = tools.layoutSource([{ ...blocks[0], source: 'Far too much text to fit the original annotation block' }]);
    await assert.rejects(tools.layoutEdits(markdown, lexer), /overflows.*Apply is blocked/);
    assert.equal(originalOverlay.objects[1].text, 'Original label');
    markdown.source = tools.layoutSource([{ ...blocks[0], source: 'Line one\nLine two' }]);
    await assert.rejects(tools.layoutEdits(markdown, lexer), /overflows/);
    markdown.source = tools.layoutSource([{ ...blocks[0], source: '' }]);
    const deleted = await tools.layoutEdits(markdown, lexer);
    assert.equal(deleted.objects.length, 2);
    assert.equal(originalOverlay.objects.length, 3);
});

test('PDF font choices cover at least 30 unique font families', () => {
    assert.ok(pdfTools.FONT_CHOICES.length >= 30);
    assert.equal(new Set(pdfTools.FONT_CHOICES.map(font => font.family)).size, pdfTools.FONT_CHOICES.length);
    for (const family of ['Consolas', 'Garamond', 'Segoe UI', 'DM Sans']) {
        assert.ok(pdfTools.FONT_CHOICES.some(font => font.family === family));
    }
});

test('Markdown blocks retain formatting, nested lists and code without interpreting HTML or images', () => {
    const tokens = [
        { type: 'heading', depth: 1, tokens: [{ type: 'text', text: 'Title' }] },
        { type: 'paragraph', tokens: [{ type: 'strong', tokens: [{ type: 'text', text: 'Bold' }] },
            { type: 'em', tokens: [{ type: 'text', text: 'Italic' }] },
            { type: 'html', text: '<script>danger()</script>' }] },
        { type: 'list', ordered: true, start: 3, items: [{ tokens: [
            { type: 'text', tokens: [{ type: 'text', text: 'Third' }] },
            { type: 'list', ordered: false, items: [{ task: true, checked: true, tokens: [{ type: 'text', text: 'Nested' }] }] }
        ] }] },
        { type: 'code', text: 'const x = 1;\nconsole.log(x);' }
    ];
    const blocks = pdfTools.markdownBlocks('fixture', () => tokens);
    assert.equal(blocks[0].fontSize, 28);
    assert.equal(blocks[0].fontWeight, 'bold');
    assert.equal(blocks[1].runs[0].style.fontWeight, 'bold');
    assert.equal(blocks[1].runs[1].style.fontStyle, 'italic');
    assert.equal(blocks[1].runs[2].text, '<script>danger()</script>');
    assert.equal(blocks[2].runs.map(run => run.text).join(''), '3. Third');
    assert.equal(blocks[3].runs.map(run => run.text).join(''), '[x] Nested');
    assert.ok(blocks[3].indent > blocks[2].indent);
    assert.equal(blocks[4].fontFamily, 'Courier New');
});

test('Markdown image references use session assets, support removal and reject missing images', () => {
    const image = { object: { type: 'image', width: 100, height: 50, src: 'data:image/png;base64,fixture' }, fixed: true, top: 100, bottom: 150 };
    const tokens = [{ type: 'paragraph', tokens: [{ type: 'image', text: 'Picture', href: 'pdf-image:fixture' }] }];
    const blocks = pdfTools.markdownBlocks('![Picture](pdf-image:fixture)', () => tokens, { 'pdf-image:fixture': image });
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].image, image);
    assert.equal(blocks[0].href, 'pdf-image:fixture');
    assert.throws(() => pdfTools.markdownBlocks('![Picture](pdf-image:fixture)', () => tokens), /not available/);
    assert.equal(pdfTools.markdownBlocks('Text only', () => [{ type: 'paragraph', tokens: [{ type: 'text', text: 'Text only' }] }],
        { 'pdf-image:fixture': image }).some(block => block.image), false);
    assert.throws(() => pdfTools.markdownBlocks('table', () => [{ type: 'table', header: [{ tokens: tokens[0].tokens }], rows: [] }],
        { 'pdf-image:fixture': image }), /outside tables/);
});

test('PDF page conversion escapes literal Markdown and preserves inline formatting', () => {
    const text = pdfTools.pageMarkdown([
        { type: 'textbox', top: 50, left: 40, text: '# literal *content*', fontWeight: 'normal' },
        { type: 'textbox', top: 100, left: 40, text: 'Bold', styles: { 0: { 0: { fontWeight: 'bold' }, 1: { fontWeight: 'bold' },
            2: { fontWeight: 'bold' }, 3: { fontWeight: 'bold' } } } }
    ], {});
    assert.equal(text, '\\# literal \\*content\\*\n\n**Bold**');
    const wrapped = pdfTools.pageMarkdown([
        { type: 'textbox', top: 48, left: 48, fontSize: 12, lineHeight: 1.35, text: 'First line', styles: [{ start: 0, end: 5, style: { fontWeight: 'bold' } }] },
        { type: 'textbox', top: 66.3, left: 48, fontSize: 12, lineHeight: 1.35, text: 'wrapped continuation' },
        { type: 'textbox', top: 96, left: 48, fontSize: 12, lineHeight: 1.35, text: 'Next paragraph' }
    ], {});
    assert.equal(wrapped, '**First** line\nwrapped continuation\n\nNext paragraph');
});

test('PDF page image conversion reports malformed clipping paths and unsupported masks', async () => {
    pdfContext.pdfjsLib = { Util: { transform: () => [] }, OPS: { clip: 1, paintImageXObject: 2, paintImageMaskXObject: 3 } };
    const source = operators => ({ getViewport: () => ({}), getOperatorList: async () => operators });
    await assert.rejects(pdfTools.pageImages(source({ fnArray: [1, 2], argsArray: [[], ['image']] }), 0), /clipping path is missing/);
    await assert.rejects(pdfTools.pageImages(source({ fnArray: [3], argsArray: [[]] }), 0), /grouped or masked/);
});

test('PDF image clipping replays paths, even-odd rules and nested form bounds without leaking saved clips', async t => {
    const previous = { pdfjsLib: pdfContext.pdfjsLib, document: pdfContext.document, Path2D: pdfContext.Path2D, fabric: pdfContext.fabric };
    t.after(() => Object.assign(pdfContext, previous));
    const paths = [], contexts = [];
    pdfContext.Path2D = class {
        constructor(path) { this.commands = path ? path.commands.slice() : []; paths.push(this); }
        moveTo(...args) { this.commands.push(['move', ...args]); }
        lineTo(...args) { this.commands.push(['line', ...args]); }
        closePath() { this.commands.push(['close']); }
        bezierCurveTo(...args) { this.commands.push(['curve', ...args]); }
    };
    const ops = Object.fromEntries(['save', 'restore', 'transform', 'constructPath', 'rectangle', 'moveTo', 'lineTo',
        'curveTo', 'curveTo2', 'curveTo3', 'closePath', 'clip', 'eoClip', 'endPath',
        'paintFormXObjectBegin', 'paintFormXObjectEnd', 'paintInlineImageXObject'].map((name, index) => [name, index + 1]));
    const multiply = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    pdfContext.pdfjsLib = { OPS: ops, Util: { transform: multiply,
        applyTransform: ([x, y], m) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] } };
    pdfContext.document = { createElement: () => {
        const canvas = { width: 0, height: 0 };
        const context = { clips: [], scale() {}, translate() {}, transform() {}, drawImage() {},
            clip(path, rule) { this.clips.push({ path, rule }); },
            getImageData() { return { data: new Uint8Array(canvas.width * canvas.height * 4).fill(255) }; } };
        contexts.push(context); canvas.getContext = () => context;
        return canvas;
    } };
    pdfContext.fabric = { Image: class {
        constructor(canvas, options) { Object.assign(this, options, { width: canvas.width, height: canvas.height }); }
        toObject() { return { ...this }; }
    } };
    const image = { width: 10, height: 10, bitmap: {} };
    const sequence = [
        ['save', []], ['transform', [100, 0, 0, 100, 20, 30]],
        ['constructPath', [[ops.rectangle], [0, 0, 0.5, 1]]], ['clip', []], ['endPath', []],
        ['paintInlineImageXObject', [image]], ['restore', []],
        ['transform', [100, 0, 0, 100, 0, 0]], ['paintInlineImageXObject', [image]],
        ['save', []], ['constructPath', [[ops.moveTo, ops.curveTo, ops.closePath], [0, 0, 0, 1, 1, 1, 1, 0]]],
        ['eoClip', []], ['endPath', []],
        ['paintFormXObjectBegin', [[1, 0, 0, 1, 0, 0], [0, 0, 0.8, 0.8]]],
        ['paintInlineImageXObject', [image]], ['paintFormXObjectEnd', []],
        ['paintInlineImageXObject', [image]], ['restore', []]
    ];
    const result = await pdfTools.pageImages({
        getViewport: () => ({ width: 300, height: 300, transform: [1, 0, 0, 1, 0, 0] }),
        getOperatorList: async () => ({ fnArray: sequence.map(([name]) => ops[name]), argsArray: sequence.map(([, args]) => args) })
    }, 0);
    assert.equal(result.length, 4);
    const rendered = contexts.filter(context => context.clips.length);
    assert.deepEqual(rendered.map(context => context.clips.length), [1, 2, 1]);
    assert.deepEqual(rendered.map(context => context.clips.map(clip => clip.rule)), [['nonzero'], ['evenodd', 'nonzero'], ['evenodd']]);
    assert.deepEqual(Array.from(rendered[0].clips[0].path.commands[0]), ['move', 20, 30]);
    assert.ok(paths.some(path => path.commands.some(command => command[0] === 'curve')));
});

test('Markdown reports blank and oversized source and converts tables to text', () => {
    assert.throws(() => pdfTools.markdownBlocks('  \n', () => []), /Write some Markdown/);
    assert.throws(() => pdfTools.markdownBlocks('x'.repeat(100001), () => []), /100,000/);
    const cell = text => ({ tokens: [{ type: 'text', text }] });
    const blocks = pdfTools.markdownBlocks('table', () => [
        { type: 'table', header: [cell('A'), cell('B')], rows: [[cell('1'), cell('2')]] }
    ]);
    assert.equal(blocks[0].runs[0].text, 'A | B\n1 | 2');
});

test('Markdown layout paginates at A4 margins and keeps unstyled text eligible for vector export', () => {
    class Textbox {
        constructor(text, options) {
            Object.assign(this, options, { text });
            this._textLines = text.split('\n').map(line => Array.from(line));
            this._styleMap = this._textLines.map((line, index) => ({ line: index, offset: 0 }));
        }
        getHeightOfLine() { return this.fontSize * this.lineHeight; }
        getLineWidth(index) { return this._textLines[index].length * this.fontSize / 2; }
        toObject() { return { text: this.text, top: this.top, left: this.left, styles: this.styles, height: this.getHeightOfLine() }; }
    }
    pdfContext.fabric = { Textbox };
    const lines = Array.from({ length: 60 }, (_, index) => 'Line ' + index);
    const pages = pdfTools.layoutMarkdown([{ runs: [{ text: lines.join('\n'), style: {} }], indent: 0, fontSize: 20, fontFamily: 'Helvetica' }]);
    assert.equal(pages.length, 3);
    const objects = Array.from(pages).flatMap(page => Array.from(page.objects));
    assert.deepEqual(objects.map(object => object.text), lines);
    for (const object of objects) {
        assert.ok(object.top >= 48);
        assert.ok(object.top + object.height <= 793.89);
        assert.equal(Object.keys(object.styles).length, 0);
    }
    const styled = pdfTools.layoutMarkdown([{ runs: [{ text: 'Bold', style: { fontWeight: 'bold' } }], indent: 999, fontSize: 20, fontFamily: 'Helvetica' }]);
    assert.equal(styled[0].objects[0].styles[0][0].fontWeight, 'bold');
    assert.ok(styled[0].objects[0].left <= 228);
    assert.throws(() => pdfTools.layoutMarkdown([{ runs: [{ text: 'x\n'.repeat(6000), style: {} }], indent: 0, fontSize: 20, fontFamily: 'Helvetica' }]), /200-page/);
    const image = { object: { type: 'image', left: 80, top: 48, width: 100, height: 100, src: 'fixture' }, fixed: true, top: 48, bottom: 148 };
    const retained = pdfTools.layoutMarkdown([{ image, href: 'pdf-image:fixture' },
        { runs: [{ text: 'Below image', style: {} }], indent: 0, fontSize: 20, fontFamily: 'Helvetica' }]);
    assert.equal(retained[0].objects[0].left, 80);
    assert.equal(retained[0].objects[0].top, 48);
    assert.ok(retained[0].objects[1].top > 148);
});

test('quick move inserts cards at exact first, middle and last positions without duplicates or mutation', () => {
    for (const [position, expected] of [[0, ['c', 'a', 'b']], [1, ['a', 'c', 'b']], [2, ['a', 'b', 'c']]]) {
        const next = moves.moveBoardCard(moveCards, moveColumns, 'c', 'TODO', 'TODO', position, 'now');
        assert.deepEqual(ids(next.TODO), expected);
        assert.equal(new Set(ids(next.TODO)).size, 3);
    }
    for (const [position, expected] of [[0, ['a', 'd']], [1, ['d', 'a']]]) {
        const next = moves.moveBoardCard(moveCards, moveColumns, 'a', 'TODO', 'DONE', position, 'now');
        assert.deepEqual(ids(next.DONE), expected);
        assert.deepEqual(ids(next.TODO), ['b', 'c']);
        assert.equal(next.DONE.find(card => card.id === 'a').comments[0].text, 'Keep me');
        assert.equal(next.DONE.find(card => card.id === 'a').doneAt, 'now');
        const back = moves.moveBoardCard(next, moveColumns, 'a', 'DONE', 'OTHER', 0, 'later');
        assert.equal(back.OTHER[0].doneAt, undefined);
    }
    assert.deepEqual(ids(moveCards.TODO), ['a', 'b', 'c']);
    assert.equal(moveCards.TODO[0].updatedAt, undefined);
});

test('quick move validates stale entities, bounds and column locks', () => {
    for (const position of [-1, 4, 0.5, NaN]) {
        assert.throws(() => moves.moveBoardCard(moveCards, moveColumns, 'a', 'TODO', 'DONE', position), /valid card position/);
        assert.throws(() => moves.moveBoardColumn(moveColumns, 'TODO', position), /valid column position/);
    }
    assert.throws(() => moves.moveBoardCard(moveCards, moveColumns, 'missing', 'TODO', 'DONE', 0), /moved or was deleted/);
    assert.throws(() => moves.moveBoardCard(moveCards, moveColumns, 'a', 'TODO', 'missing', 0), /no longer exists/);
    assert.throws(() => moves.moveBoardColumn(moveColumns, 'OTHER', 0), /Unlock/);
    assert.throws(() => moves.moveBoardColumn(moveColumns, 'missing', 0), /no longer exists/);
    assert.deepEqual(Array.from(moves.moveBoardColumn(moveColumns, 'TODO', 2), column => column.id), ['DONE', 'OTHER', 'TODO']);
    assert.deepEqual(Array.from(moves.moveBoardColumn(moveColumns, 'DONE', 0), column => column.id), ['DONE', 'TODO', 'OTHER']);
    assert.deepEqual(moveColumns.map(column => column.id), ['TODO', 'DONE', 'OTHER']);
});

const holdSource = source.slice(source.indexOf('function holdRadialRadius('), source.indexOf('function HoldMoveRadial('));
const holdTools = vm.runInNewContext(holdSource + '\n({ holdRadialPositions, holdRadialRadius })');

test('hold-to-move lays columns out on a half circle beside the card and scales the radius', () => {
    const right = holdTools.holdRadialPositions(4, 100, 1);
    assert.equal(right.length, 4);
    assert.ok(right.every(point => point.x > 0));
    assert.ok(right.every((point, index) => index === 0 || point.y > right[index - 1].y));
    const left = holdTools.holdRadialPositions(4, 100, -1);
    assert.ok(left.every((point, index) => point.x === -right[index].x && point.y === right[index].y));
    assert.equal(JSON.stringify(holdTools.holdRadialPositions(0, 100, 1)), '[]');
    assert.ok(holdTools.holdRadialRadius(8) > holdTools.holdRadialRadius(4));
});

test('holding a card opens a radial column picker with a destination preview', () => {
    const card = source.slice(source.indexOf('function Card('), source.indexOf('/* ── COLUMN ── */'));
    const column = source.slice(source.indexOf('function Column('), source.indexOf('function moveBoardColumn('));
    assert.ok(card.includes('onPointerDown={e => onHoldStart(e, card)}'));
    assert.ok(card.includes('holding ? \' holding\''));
    assert.ok(card.includes('draggable={!holding}'));
    assert.ok(card.includes('if (holding) {'));
    assert.ok(!column.includes('col-hold-target'));
    assert.ok(column.includes('hold-preview'));
    assert.ok(source.includes('holdRadialRadius(cols.length)'));
    assert.ok(source.includes('ReactDOM.createPortal'));
    assert.ok(source.includes('HOLD_DELAY'));
    assert.ok(source.includes('data-radial-col='));
    assert.ok(source.includes("window.addEventListener('dragstart', h.dragStart, true)"));
    assert.ok(source.includes("window.removeEventListener('dragstart', h.dragStart, true)"));
});

test('feature launcher categorizes every registered feature in a scrollable dropdown', () => {
    const featureSource = source.slice(source.indexOf('const APP_FEATURES'), source.indexOf('const FEATURE_CATEGORIES'));
    const categorySource = source.slice(source.indexOf('const FEATURE_CATEGORIES'), source.indexOf('function useGuideFocus'));
    const context = {};
    vm.runInNewContext(featureSource + categorySource + '\nthis.featureIds = APP_FEATURES.map(feature => feature.id); this.categories = FEATURE_CATEGORIES;', context);
    const categorized = context.categories.flatMap(group => group.ids);
    assert.equal(new Set(categorized).size, categorized.length);
    assert.deepEqual([...categorized].sort(), [...context.featureIds].sort());
    assert.equal(JSON.stringify(context.categories.map(group => group.label)), JSON.stringify(['Project Management', 'Developer', 'Team', 'Design', 'HR', 'Personal', 'Tool']));
    assert.equal(JSON.stringify(context.categories[0].ids), JSON.stringify(['card', 'column', 'search']));
    assert.equal(JSON.stringify(context.categories[1].ids), JSON.stringify(['diff', 'base64', 'ocr', 'diagrams', 'files', 'json', 'xml', 'yaml', 'regex', 'case', 'sql', 'api', 'encoding', 'fakedata', 'devtoolkit', 'poker']));
    assert.equal(JSON.stringify(context.categories[2].ids), JSON.stringify(['collaborate', 'team', 'drawing', 'ai', 'calendar', 'sync']));
    assert.equal(JSON.stringify(context.categories[3].ids), JSON.stringify(['pdf', 'image', 'color', 'typo', 'layout', 'effects', 'assets', 'designsystem']));
    assert.equal(JSON.stringify(context.categories[4].ids), JSON.stringify(['hr-survey', 'hr-poll']));
    assert.equal(JSON.stringify(context.categories[5].ids), JSON.stringify(['personal-vault', 'personal-split', 'personal-conversion', 'personal-units']));
    assert.equal(context.categories[5].icon, 'UserRound');
    assert.equal(JSON.stringify(context.categories[6].ids), JSON.stringify(['scratch', 'history', 'conflicts', 'ages', 'theme', 'notifications', 'import', 'export', 'install', 'tools', 'tour', 'shortcuts']));
    assert.equal(context.categories[6].icon, 'Wrench');
    assert.ok(source.includes('className="feature-launcher"'));
    assert.ok(source.includes('className="feature-launcher-scroll"'));
    assert.ok(source.includes('overflow-y: auto'));
    assert.ok(source.includes('const renderFeatureCategories'));
    assert.ok(source.includes('icon={group.icon} label={group.label}'));
    assert.ok(source.includes('{renderFeatureCategories()}'));
    assert.ok(source.includes('function FeatureLauncher({ group, onClose, onAction })'));
    assert.ok(source.includes('function FeatureCategoryMenu('));
    assert.ok(source.includes('renderMobileFeatureCategoryMenu'));
    assert.ok(source.includes('@media(max-width:640px)'));
    assert.ok(source.includes('flex-wrap: wrap;'));
});

test('home is the initial view, the board lives under Project Management, and one feature fills the main area', () => {
    assert.ok(source.includes("const [baseView, setBaseView] = useState(startView)"));
    assert.ok(source.includes('daily_start_view'));
    assert.ok(source.includes('toggleStartView'));
    assert.ok(source.includes('home-start-pill'));
    assert.ok(source.includes('className="app-main"'));
    assert.ok(source.includes("activeView === 'board' ? '' : ' is-hidden'"));
    assert.ok(source.includes("(showImage || mountedViews.has('image'))"));
    assert.ok(source.includes("board: () => setBaseView('board')"));
    assert.ok(source.includes("label: 'Project Management'"));
    assert.ok(source.includes('fp fp-inline'));
    assert.ok(source.includes('function goHome()'));
    assert.ok(source.includes('function goBoard()'));
    /* The brand/logo is Home; there is no separate header Home icon. */
    assert.ok(source.includes('className="brand-home"'));
    assert.ok(source.includes('aria-label="Daily home"'));
});

function scratchBackupHarness() {
    let download, input;
    const calls = [];
    const context = {
        cols: moveColumns, cards: moveCards, scratch: 'Main notes',
        scratchTabs: [{ id: 'tab', label: 'Work', content: 'Extra notes' }],
        Blob, URL: { createObjectURL: blob => { download = blob; return 'blob:test'; } },
        document: { createElement: tag => {
            const element = { click() {} };
            if (tag === 'input') input = element;
            return element;
        } },
        FileReader: class {
            readAsText(text) { this.onload({ target: { result: text } }); }
        },
        setCols: value => calls.push(['cols', value]),
        setCards: value => calls.push(['cards', value]),
        setScratch: value => calls.push(['scratch', value]),
        setScratchTabs: value => calls.push(['tabs', value]),
        addToast: (...args) => calls.push(['toast', ...args]),
    };
    const backupSource = source.slice(source.indexOf('function exportJSON()'), source.indexOf('async function installPwa()'));
    vm.createContext(context);
    vm.runInContext(backupSource, context);
    return {
        calls,
        export: async () => { context.exportJSON(); return JSON.parse(await download.text()); },
        import: data => {
            context.importJSON();
            input.onchange({ target: { files: [JSON.stringify(data)] } });
        },
    };
}

test('JSON backup round-trips every Scratch tab while old board imports preserve current notes', async () => {
    const h = scratchBackupHarness();
    const exported = await h.export();
    assert.equal(exported.scratch, 'Main notes');
    assert.deepEqual(exported.scratchTabs, [{ id: 'tab', label: 'Work', content: 'Extra notes' }]);
    h.import(exported);
    assert.equal(h.calls.find(call => call[0] === 'tabs')[1][0].content, 'Extra notes');
    const legacy = scratchBackupHarness();
    legacy.import({ cols: moveColumns, cards: moveCards });
    assert.ok(legacy.calls.some(call => call[0] === 'cols'));
    assert.ok(!legacy.calls.some(call => ['scratch', 'tabs'].includes(call[0])));
});

test('invalid or duplicate imported Scratch tabs report an error before changing the board', () => {
    for (const tabs of [{}, [null], [{ id: 'shared', label: 'Reserved', content: '' }],
        [{ id: 'a', label: 'A', content: 3 }],
        [{ id: 'a', label: 'A', content: '' }, { id: 'a', label: 'B', content: '' }]]) {
        const h = scratchBackupHarness();
        h.import({ cols: moveColumns, cards: moveCards, scratchTabs: tabs });
        assert.deepEqual(h.calls, [['toast', 'Import failed: Invalid Scratch tabs', 'error']]);
    }
});

test('failed final commit rolls back original data and never silently acknowledges success', () => {
    for (const key of ['daily_device_commit_backup', 'daily_v5', 'daily_scratch', 'daily_sync_v2']) {
        const h = finalBoardHarness(key);
        assert.throws(() => h.save(h.records), /Storage full/);
        assert.equal(h.data.get('daily_v5'), 'old board');
        assert.equal(h.data.get('daily_scratch'), 'old scratch');
        assert.equal(h.data.get('daily_sync_v2'), 'old records');
    }
    const invalid = finalBoardHarness();
    assert.throws(() => invalid.save({ broken: {} }), /Invalid final board/);
});

test('calm home asks location once, shows no quote-source credit, and rotates a daily moment', () => {
    assert.ok(source.includes('daily_home_geo_decided'));
    assert.ok(source.includes("localStorage.setItem('daily_home_geo_decided', 'denied')"));
    assert.ok(source.includes("navigator.permissions.query({ name: 'geolocation' })"));
    assert.ok(source.includes('daily_home_coords'));
    assert.ok(!source.includes('Quote via'));
    assert.ok(source.includes('homeVisitStreak'));
    assert.ok(source.includes('daily_home_tool_counts'));
    assert.ok(source.includes('What should we call you?'));
    assert.ok(source.includes('wxg-rain-heavy'));
    assert.ok(source.includes('wxg-thunder'));
    assert.ok(source.includes('homeBreath'));
    assert.ok(source.includes('HOME_CUSTOM_QUOTES'));
    assert.ok(source.includes('homeWeatherSlot'));
    assert.ok(source.includes('daily_home_weather_cache'));
    assert.ok(source.includes('daily_home_weather_attempt'));
    assert.ok(source.includes("[[22, 'night'], [19, 'evening'], [14, 'afternoon'], [9, 'morning']]"));
    assert.ok(!source.includes('Weather via'));
    assert.ok(source.includes('home-streak-pill'));
    assert.ok(source.includes('home-logo-tile'));
    assert.ok(source.includes('--home-accent'));
});

test('universal command palette is toggleable with ctrl-k and searches every kind of item', () => {
    assert.ok(source.includes('function buildCommandResults'));
    assert.ok(source.includes('function CommandPalette'));
    assert.ok(source.includes("e.key.toLowerCase() !== 'k'"));
    assert.ok(source.includes('data-cmd-index'));
    assert.ok(source.includes('aria-label="Universal search"'));
    assert.ok(source.includes('onOpenScratchTab'));
    assert.ok(source.includes("homeFmtClock(evt.time)"));
    assert.ok(source.includes("label: 'Scratch tabs'"));
    assert.ok(source.includes("label: 'Events'"));
    assert.ok(source.includes("label: 'Cards'"));
    assert.ok(source.includes('COMMAND_SUBFEATURES'));
    assert.ok(source.includes("label: 'Inside features'"));
    assert.ok(source.includes('daily:open-subfeature'));
    assert.ok(source.includes("label: 'Hash Generator'"));
    assert.ok(source.includes("label: 'JWT Decoder'"));
});

test('scratch pad has find replace, slash commands, outline and tab powers', () => {
    assert.ok(source.includes('md-findbar'));
    assert.ok(source.includes('MD_SLASH_COMMANDS'));
    assert.ok(source.includes('daily:scratch-action'));
    assert.ok(source.includes('daily:open-scratch-label'));
    assert.ok(source.includes('daily:goto-line'));
    assert.ok(source.includes('scratch-outline'));
    assert.ok(source.includes('Download this tab as Markdown'));
    assert.ok(source.includes('daily_scratch_pinned'));
    assert.ok(source.includes('Reopen last closed tab'));
    assert.ok(source.includes('sendSelectionToBoard'));
    assert.ok(source.includes('daily_scratch_goal'));
    assert.ok(source.includes('Spellcheck (this device)'));
    assert.ok(source.includes('md-issue-card'));
    assert.ok(source.includes('daily:issue-created'));
    assert.ok(source.includes('data-scratch-link'));
    assert.ok(source.includes('md-toc'));
    assert.ok(source.includes('daily_scratch_versions_'));
    assert.ok(source.includes('daily_scratch_comments_'));
    assert.ok(source.includes('md-sel-toolbar'));
    assert.ok(source.includes('commandSnippet'));
    assert.ok(source.includes('recordPaletteRecent'));
    assert.ok(source.includes('daily_collapsed_cols'));
    assert.ok(source.includes('onDuplicateCard'));
    assert.ok(source.includes('RETRO_TEMPLATES'));
    assert.ok(source.includes('teamRetroTemplateMarkdown'));
    assert.ok(source.includes("id: 'sailboat'"));
    assert.ok(source.includes("id: 'brainstorm'"));
    assert.ok(source.includes("id: 'swot'"));
    assert.ok(source.includes('retro-whiteboard'));
    assert.ok(source.includes('retro-add'));
    assert.ok(source.includes('moveRetroNote'));
    assert.ok(source.includes('teamParseCustomRetro'));
    assert.ok(source.includes('RETRO_LAYOUTS'));
    assert.ok(source.includes("id: 'custom'"));
    assert.ok(source.includes('retroShapeRowSizes'));
    assert.ok(source.includes("id: 'diamond'"));
    assert.ok(source.includes("id: 'hexagon'"));
    assert.ok(source.includes("id: 'triangle'"));
    assert.ok(source.includes("id: 'masonry'"));
    assert.ok(source.includes('retro-shape-stage'));
    assert.ok(source.includes('removeRetroCard'));
    assert.ok(source.includes('findRetroSectionRange'));
    assert.ok(source.includes('daily_retro_text_'));
    assert.ok(source.includes('teamParseRetroHeadings'));
    assert.ok(source.includes('retroHeadings'));
    assert.ok(source.includes('col.placeholder ||'));
    assert.ok(source.includes('dailyResolveName'));
    assert.ok(source.includes('ig-comment'));
    assert.ok(source.includes('ig-composer'));
    assert.ok(source.includes('Add a comment as '));
    assert.ok(source.includes('DailyDesignSystem.DesignSystemStudio'));
    assert.ok(source.includes('showDesignSystem'));
    assert.ok(source.includes("id: 'designsystem'"));
    assert.ok(source.includes('design-system.js'));
    assert.ok(source.includes('design-system.css'));
    assert.ok(source.includes('cal2-month-grid'));
    assert.ok(source.includes('cal2-week-cols'));
    assert.ok(source.includes('cal2-agenda-day'));
    assert.ok(source.includes('calMonthWeeks'));
    assert.ok(source.includes('repeatUntil'));
    assert.ok(source.includes('daily_cal_view_v1'));
    assert.ok(source.includes('daily_holiday_country'));
    assert.ok(source.includes('cal2-holiday'));
    assert.ok(source.includes('tallyfy.com/national-holidays'));
    assert.ok(source.includes('date.nager.at/api/v3/PublicHolidays'));
    assert.ok(source.includes('indian-festival-api.vercel.app'));
    assert.ok(source.includes('addHolidayToCalendar'));
    assert.ok(source.includes('cal2-holiday-head'));
    assert.ok(source.includes('daily_holidays_expanded'));
    assert.ok(source.includes('daily_holiday_countries_v1'));
    assert.ok(source.includes("entry.source === 'Saved list'"), 'fallback holiday entries stay retryable, live entries are permanent');
    assert.ok(!source.includes("Date.now() - entry.fetchedAt > 30 * 864e5"), 'live holiday entries never expire by age');
    assert.ok(!source.includes("Date.now() - w.fetchedAt < 30 * 864e5"), 'holiday countries/feed caches have no expiry');
    assert.ok(source.includes('calBundledIndiaObservances'));
    assert.ok(source.includes('caldays.com/api/holidays'));
    assert.ok(source.includes('holidayexplore.com/api/v1/holidays'));
    assert.ok(source.includes('forceRefreshHolidays'));
    assert.ok(source.includes('cal2-plan-day'));
    assert.ok(source.includes('renderPlannerView'));
    assert.ok(source.includes('autoPlanDay'));
    assert.ok(source.includes('linkedCardId'));
    assert.ok(source.includes('daily_plan_duration'));
    assert.ok(source.includes('MOBILE EXPERIENCE PASS'));
    assert.ok(source.includes('.cal2-holiday-head'));
    assert.ok(source.includes('flex-wrap: nowrap; gap: 4px; padding-left: 8px'));
    assert.ok(source.includes('min-width: 82vw !important'));
    assert.ok(source.includes('gratOpen'));
    assert.ok(source.includes('ig-comments-toggle'));
    assert.ok(source.includes('commentsOpen'));
    assert.ok(source.includes('home-grat-form input { flex: 1;'));
    assert.ok(source.includes('MOBILE COMPACT PASS'));
    assert.ok(source.includes('maximum-scale=1.0'));
    assert.ok(source.includes('CardErrorBoundary'));
    assert.ok(source.includes('.ig-comment-text { font-size: 14.5px'));
    assert.ok(source.includes('font-size: 11.5px; font-weight: 600;'));
    assert.ok(source.includes('smartPastedText'));
    assert.ok(source.includes('historyStoreRef'));
    assert.ok(!source.includes('scratch-tab-filter'), 'scratch tab filter search input removed');
    assert.ok(!source.includes('tabFilter'), 'scratch tab filter state removed');
    assert.ok(source.includes("onClick={() => addTab('blank')}"), 'scratch + button creates a new tab directly');
    assert.ok(source.includes('Auto snapshot'));
    assert.ok(source.includes('diffLines'));
    assert.ok(source.includes('overflow-wrap: anywhere'));
    assert.ok(source.includes('title={colData.label}'));
});

function calCsvHarness() {
    const context = { console };
    vm.createContext(context);
    const start = source.indexOf('function parseCsvLine');
    assert.ok(start > -1);
    vm.runInContext(source.slice(start, source.indexOf('function loadEvents', start)), context);
    return context;
}

test('calendar CSV import parses dd/mm/yyyy,event,whom into whom+event titles', () => {
    const h = calCsvHarness();
    const one = h.parseCalendarCsv('25/12/2026, carnival, rahul');
    assert.equal(JSON.stringify(one.rows), JSON.stringify([{ date: '2026-12-25', title: 'Rahul carnival', whom: 'rahul', eventName: 'carnival' }]));
    assert.equal(one.invalid, 0);
    const mixed = h.parseCalendarCsv('date,event,whom\r\n01/01/2027, new year, shubham\n26/12/2026, "Dinner, party", rahul\n31/02/2026, bad, x\n25/12/2026');
    assert.equal(mixed.rows.length, 2);
    assert.equal(mixed.rows[0].title, 'Shubham new year');
    assert.equal(mixed.rows[1].date, '2026-12-26');
    assert.equal(mixed.rows[1].title, 'Rahul Dinner, party');
    assert.equal(mixed.invalid, 2);
    const twoCol = h.parseCalendarCsv('05/06/2027, founders day');
    assert.equal(twoCol.rows[0].title, 'founders day');
});

test('calendar CSV merge adds new events and skips duplicates', () => {
    const h = calCsvHarness();
    let n = 0;
    const merged = h.mergeCalendarCsvRows(
        [{ id: 'old', title: 'Rahul carnival', date: '2026-12-25' }],
        h.parseCalendarCsv('25/12/2026, carnival, rahul\n01/01/2027, new year, shubham').rows,
        () => 'id' + (++n)
    );
    assert.equal(merged.added.length, 1);
    assert.equal(merged.duplicates, 1);
    assert.equal(merged.events.length, 2);
    assert.equal(merged.added[0].id, 'id1');
    assert.equal(merged.added[0].title, 'Shubham new year');
    assert.equal(merged.added[0].notes, 'Imported from CSV');
    assert.equal(merged.added[0].repeat, 'none');
});

test('external (ICS) calendar events merge without duplicates and keep their id on update', () => {
    const h = calCsvHarness();
    const timed = {
        id: 'id1', title: 'Design review', date: '2026-12-20', time: '10:30', endTime: '11:30',
        allDay: false, notes: 'Location: Room 4', repeat: 'none', notifyBefore: 0,
        category: 'Meeting', source: 'Microsoft / Teams calendar (link)',
        externalId: 'ics:src1:ev1:U1766213400000'
    };
    const allDay = {
        id: 'id2', title: 'Holiday', date: '2026-12-25', time: '', endTime: '',
        allDay: true, notes: '', repeat: 'none', notifyBefore: 0,
        category: 'Work', source: 'Google Calendar (link)',
        externalId: 'ics:src2:ev2:D20261225'
    };
    const first = h.mergeExternalCalendarEvents([], [timed, allDay]);
    assert.equal(first.added, 2);
    assert.equal(first.updated, 0);
    const renamed = { ...timed, title: 'Design review v2' };
    const second = h.mergeExternalCalendarEvents(first.events, [renamed]);
    assert.equal(second.added, 0);
    assert.equal(second.updated, 1);
    assert.equal(second.events.length, 2);
    assert.equal(second.events[0].title, 'Design review v2');
    assert.equal(second.events[0].id, first.events[0].id);
});

test('calendar exposes a collapsed CSV import that keeps the saved CSV', () => {
    assert.ok(source.includes('daily_calendar_csv_v1'));
    assert.ok(source.includes('daily_calendar_csv_expanded'));
    assert.ok(source.includes('parseCalendarCsv'));
    assert.ok(source.includes('aria-label="Import events"'));
    assert.ok(!source.includes('>Mini calendar<'), 'mini calendar removed from the events screen sidebar');
    assert.ok(source.includes('aria-label="Connected calendars"'));
    assert.ok(source.includes('Calendar links (.ics) — Google & Teams'));
    assert.ok(source.includes('Paste a secret ICS link'));
    assert.ok(source.includes('Publish calendar'));
    assert.ok(!source.includes('Connect & sync Google Calendar'), 'Google OAuth block removed — ICS links only');
    assert.ok(!source.includes('chat.scheduledMessages.list'), 'Slack block removed — ICS links only');
});

function mdHarness(withHighlighter = true) {
    const context = { window: {}, console };
    vm.createContext(context);
    if (withHighlighter) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'code-highlight.js'), 'utf8'), context);
    }
    const start = source.indexOf('function escH(s)');
    const end = source.indexOf('function fitPanel(size)', start);
    vm.runInContext('var iconHTML = function () { return ""; }; var FONT_FAMILIES = {};', context);
    vm.runInContext(source.slice(start, end), context);
    return context;
}

test('markdown links cannot inject attributes or run javascript: URLs', () => {
    const h = mdHarness();
    const injected = h.inlineRender('[hover me](" onmouseover="alert&#40;1&#41;)');
    assert.ok(!injected.includes('" onmouseover="'), injected);
    assert.ok(injected.includes('%22 onmouseover=%22'), injected);
    assert.ok(h.inlineRender('[click](javascript:alert)').includes('href="#"'));
    assert.ok(h.inlineRender('[click](data:text/html;base64,xx)').includes('href="#"'));
    assert.ok(h.inlineRender('[ok](https://example.com/x)').includes('href="https://example.com/x"'));
});

test('markdown code fences are syntax-highlighted by language, including curl', () => {
    const h = mdHarness();
    const js = h.renderMd('```js\nconst x = "hi";\n```');
    assert.ok(js.includes('class="language-js"'), js);
    assert.ok(js.includes('data-lang="js"'), js);
    assert.ok(js.includes('tok-kw">const'), js);
    assert.ok(js.includes('tok-str">'), js);

    const curl = h.renderMd("```curl\ncurl 'https://api.example.com/items' \\\n  -X POST \\\n  -H 'Accept: application/json'\n```");
    assert.ok(curl.includes('tok-builtin">curl'), curl);
    assert.ok(curl.includes('tok-url">https://api.example.com/items'), curl);
    assert.ok(curl.includes('tok-flag">-X'), curl);
    assert.ok(curl.includes('tok-kw">POST'), curl);
    assert.ok(curl.includes('tok-prop">Accept'), curl);

    /* code content stays escaped, never raw HTML */
    const evil = h.renderMd('```js\nconst s = "<b>x</b>";\n```');
    assert.ok(!evil.includes('<b>x</b>'), evil);
    assert.ok(evil.includes('&lt;b&gt;'), evil);

    /* special fences keep working and are not highlighted as code */
    assert.ok(h.renderMd('```timeline\n2026-12-08 Shipped v1\n```').includes('Timeline'));
    assert.ok(h.renderMd('```issue\nmissing-id\n```').includes('Issue not found'));
});

test('markdown code fences fall back to plain escaped text without the highlighter', () => {
    const h = mdHarness(false);
    const html = h.renderMd('```js\nconst x = "<b>";\n```');
    assert.ok(html.includes('const x ='), html);
    assert.ok(!html.includes('tok-kw'), html);
    assert.ok(html.includes('&lt;b&gt;'), html);
});

test('code fence language suggestions filter, detect the fence line and apply cleanly', () => {
    const h = mdHarness();
    const ids = q => h.filterCodeLanguages(q).map(lang => lang.id);
    assert.equal(ids('')[0], 'js');
    assert.ok(ids('').length >= 35, ids('').join(','));
    assert.equal(ids('js')[0], 'js');
    assert.ok(ids('py').includes('python'), ids('py').join(','));
    assert.ok(ids('c').includes('curl') && ids('c').includes('cpp'), ids('c').join(','));
    assert.ok(ids('sh').includes('bash'), ids('sh').join(','));
    assert.equal(JSON.stringify(ids('zzzz')), JSON.stringify([]));

    const opening = h.findFenceLangQuery('```j', 4);
    assert.equal(opening.query, 'j');
    assert.equal(opening.lineStart, 0);
    const secondBlock = h.findFenceLangQuery('intro\n```py', 11);
    assert.equal(secondBlock.query, 'py');
    assert.equal(secondBlock.lineStart, 6);
    /* a closing fence (inside an open block) and mid-line backticks never suggest */
    const closed = '```js\ncode\n```';
    assert.equal(h.findFenceLangQuery(closed, closed.length), null);
    assert.equal(h.findFenceLangQuery('x ```j', 6), null);
    assert.equal(h.findFenceLangQuery('plain text', 5), null);

    const applied = h.applyCodeLanguageToText('```j', 4, 'js');
    assert.equal(applied.value, '```js\n\n```');
    assert.equal(applied.caret, 6);
    const withBody = h.applyCodeLanguageToText('```\ncode\n```', 3, 'python');
    assert.equal(withBody.value, '```python\n\ncode\n```');
    assert.equal(withBody.caret, 10);

    /* editor wiring is present */
    assert.ok(source.includes('aria-label="Code language"'));
    assert.ok(source.includes('updateLangQuery'));
    assert.ok(source.includes('applyCodeLanguage('));
});

test('info and danger panels render Confluence-style while legacy kinds still work', () => {
    const h = mdHarness();
    /* the text after [!kind] is the panel title; the kind name itself is never shown */
    const info = h.renderMd('> [!info] Heads up\n> Detail here');
    assert.ok(info.includes('md-panel-note'), info);
    assert.ok(info.includes('md-panel-title'), info);
    assert.ok(info.includes('Heads up'), info);
    assert.ok(!info.includes('Info'), info);
    assert.ok(info.includes('Detail here'), info);

    const danger = h.renderMd('> [!danger] Backups broken\n> Fix tonight');
    assert.ok(danger.includes('md-panel-error'), danger);
    assert.ok(danger.includes('Backups broken'), danger);
    assert.ok(!danger.includes('Danger'), danger);
    assert.ok(danger.includes('Fix tonight'), danger);

    const legacy = h.renderMd('> [!note] Old note\n> Body');
    assert.ok(legacy.includes('md-panel-note') && legacy.includes('Old note') && !legacy.includes('> Note<'), legacy);
    const warning = h.renderMd('> [!warning] Careful\n> Body');
    assert.ok(warning.includes('md-panel-warning') && warning.includes('Careful') && !warning.includes('Warning'), warning);

    /* no title written: no title row at all, body still renders */
    const untitled = h.renderMd('> [!warning]\n> Just the body');
    assert.ok(!untitled.includes('md-panel-title'), untitled);
    assert.ok(untitled.includes('Just the body'), untitled);

    assert.equal(h.panelSnippet('danger'), '> [!danger] Title\n> Write the panel text.\n');
    assert.ok(source.includes('panel-info') && source.includes('panel-danger'));
});

test('expandable panel renders as a collapsed details block with the written title', () => {
    const h = mdHarness();
    const html = h.renderMd('> [!expand] Shipping checklist\n> Item one\n> Item two');
    assert.ok(html.includes('<details class="md-panel md-panel-expand">'), html);
    assert.ok(html.includes('<summary>'), html);
    assert.ok(html.includes('md-expand-chevron'), html);
    assert.ok(html.includes('Shipping checklist'), html);
    assert.ok(html.includes('Item one') && html.includes('Item two'), html);
    assert.ok(!html.includes('>Expand<') && !html.includes('open='), html);

    /* aliases work the same; untitled expand still renders a clickable summary + body */
    const alias = h.renderMd('> [!details] More info\n> Body text');
    assert.ok(alias.includes('<details') && alias.includes('More info') && alias.includes('Body text'), alias);
    const untitled = h.renderMd('> [!toggle]\n> Body only');
    assert.ok(untitled.includes('<details') && untitled.includes('<summary>') && untitled.includes('Body only'), untitled);

    /* `>`-prefixed body: blank `>` separators keep paragraphs apart, nested code fences render */
    const multi = h.renderMd('> [!expand] Shubham\n> First para\n>\n> Second para\n>\n> ```js\n> const x = 1;\n> ```');
    assert.ok(multi.includes('<details') && multi.includes('Shubham'), multi);
    assert.ok(multi.includes('First para') && multi.includes('Second para'), multi);
    assert.ok(multi.includes('<pre') && multi.includes('tok-kw">const'), multi);

    /* free-form fence form: no `>` prefixes, body is full markdown incl. code blocks */
    const fenced = h.renderMd('````expand Fence title\nBody **bold** text\n\n```python\nprint("hi")\n```\n````');
    assert.ok(fenced.includes('<details') && fenced.includes('Fence title') && fenced.includes('Body'), fenced);
    assert.ok(fenced.includes('<pre') && fenced.includes('tok-builtin">print'), fenced);
    const simpleFence = h.renderMd('```expand Simple\nBody line\n```');
    assert.ok(simpleFence.includes('<details') && simpleFence.includes('Body line'), simpleFence);
    assert.ok(h.panelSnippet('expand').startsWith('````expand Title'));

    /* entry points: slash command, toolbar button, applyFmt case */
    assert.ok(source.includes("panelSnippet('expand')"));
    assert.ok(source.includes("case 'panel-expand'"));
    assert.ok(source.includes("'panel-expand': 'ChevronRight'"));
});

test('slash and language menus anchor at the caret; mobile toolbar overflows into a last-position menu', () => {
    assert.ok(source.includes('getCaretMenuPosition'));
    assert.ok(source.includes('createPortal'), 'menus escape the editor overflow clipping');
    assert.ok(source.includes('setCaretMenuPos(getCaretMenuPosition())'));
    assert.ok(source.includes('showToolsMenu'));
    assert.ok(source.includes('aria-label="More tools"'));
    assert.ok(source.includes('TOOLS.slice(0, 1)'), 'mobile shows only the primary tool group in the row');
    assert.ok(source.includes('TOOLS.slice(1)'), 'remaining groups live in the overflow menu');
    assert.ok(source.includes("overflowX: mobile ? 'auto' : 'visible'"));
    /* arrow-key navigation scrolls the active item into view; dropdowns are text-only */
    assert.ok(source.includes('scrollMenuToActive'));
    assert.ok(source.includes('slashMenuRef') && source.includes('langMenuRef'));
    assert.ok(!source.includes("command.icon || 'Sparkles'"), 'no sparkle/star icon in the slash dropdown');
    assert.ok(!source.includes('<Icon name="Code" size={14} />'), 'no icon in the language dropdown');
    /* keyup re-evaluation must not reset the selection back to the first item after ArrowDown */
    assert.ok(source.includes('slashQueryRef.current !== q'), 'slash index resets only when the filter query changes');
    assert.ok(source.includes('langQueryRef.current !== q'), 'language index resets only when the filter query changes');
});

test('feedback wake ping targets the relay root with no-cors so it cannot raise a CORS or 405 error', () => {
    assert.ok(source.includes("fetch(origin + '/', { cache: 'no-store', mode: 'no-cors' })"));
    assert.ok(!source.includes("fetch(origin + '/feedback'"));
});
