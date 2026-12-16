const test = require('node:test');
const assert = require('node:assert/strict');
const { diffChars } = require('../Backend/node_modules/diff');
const { createEngine, settleRecords } = require('../src/core/sync-engine');
const WebSocket = require('../Backend/node_modules/ws');
const { once } = require('node:events');
const { createSyncServer } = require('../Backend/server');

async function deviceRoom(context) {
    const relay = createSyncServer();
    const clients = [];
    context.after(async () => {
        clients.forEach(connection => connection.client.terminate());
        await new Promise(resolve => relay.wss.close(resolve));
        await new Promise(resolve => relay.server.close(resolve));
    });
    relay.server.listen(0, '127.0.0.1');
    await once(relay.server, 'listening');
    async function connect(id, mode = 'device', expectCapabilities = mode === 'device') {
        const client = new WebSocket(`ws://127.0.0.1:${relay.server.address().port}/?room=devices&mode=${mode}`);
        const messages = [], waiters = [];
        client.on('message', raw => {
            const message = JSON.parse(raw.toString());
            const index = waiters.findIndex(waiter => waiter.predicate(message));
            if (index >= 0) waiters.splice(index, 1)[0].resolve(message);
            else messages.push(message);
        });
        const receive = predicate => {
            const index = messages.findIndex(predicate);
            return index >= 0 ? Promise.resolve(messages.splice(index, 1)[0])
                : new Promise(resolve => waiters.push({ predicate, resolve }));
        };
        const send = message => client.send(JSON.stringify(message));
        const connection = { client, send, receive };
        clients.push(connection);
        await once(client, 'open');
        send({ _type: 'request_state', _sid: id, deviceCommit: 1 });
        if (expectCapabilities) {
            const capabilities = await receive(message => message._type === 'sync_capabilities');
            assert.equal(capabilities.deviceCommit, 1);
        }
        return connection;
    }
    return { ...relay, connect };
}

const empty = () => ({ cols: [], cards: {}, scratch: '' });
const snapshot = content => ({ cols: [{ id: 'TODO', label: 'Todo' }], cards: { TODO: [{ id: 'card-a', task: 'Card A', content }] }, scratch: '' });
const peer = actor => createEngine({ actor, diffChars });
const contentOf = engine => engine.materialize().cards.TODO[0].content;

test('CORS headers cover the feedback preflight, root page and fallback (cross-origin Vercel frontend)', async context => {
    const relay = await deviceRoom(context);
    const origin = `http://127.0.0.1:${relay.server.address().port}`;
    const crossOrigin = { Origin: 'https://daily-six-sand.vercel.app' };

    const preflight = await fetch(origin + '/feedback', {
        method: 'OPTIONS',
        headers: { ...crossOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.ok((preflight.headers.get('access-control-allow-methods') || '').includes('POST'));

    const root = await fetch(origin + '/', { headers: crossOrigin });
    assert.equal(root.status, 200);
    assert.equal(root.headers.get('access-control-allow-origin'), '*');

    const wakePing = await fetch(origin + '/feedback', { method: 'GET', headers: crossOrigin });
    assert.equal(wakePing.status, 200);
    assert.equal(wakePing.headers.get('access-control-allow-origin'), '*');
    const wakeBody = await wakePing.json();
    assert.equal(wakeBody.ok, true);
    assert.equal(wakeBody.service, 'daily-feedback');
    assert.equal(typeof wakeBody.dbConfigured, 'boolean');

    const wrongMethod = await fetch(origin + '/feedback', { method: 'PUT', headers: crossOrigin });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('access-control-allow-origin'), '*');

    const fallback = await fetch(origin + '/no-such-path', { headers: crossOrigin });
    assert.equal(fallback.status, 200);
    assert.equal(fallback.headers.get('access-control-allow-origin'), '*');
});

test('PDF editor and module unlock worker are served with executable MIME types', async context => {
    const relay = await deviceRoom(context);
    const origin = `http://127.0.0.1:${relay.server.address().port}`;
    for (const [asset, type, text] of [
        ['/src/editors/pdf-editor.js', 'text/javascript', 'DailyPdfTools'],
        ['/src/editors/pdf-editor.css', 'text/css', '.pdf-window'],
        ['/src/editors/pdf-unlock-worker.js', 'text/javascript', 'qpdf.decrypt']
    ]) {
        const response = await fetch(origin + asset);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('content-type'), type);
        assert.ok((await response.text()).includes(text));
    }
});

function paired(content = 'abc') {
    const desktop = peer('desktop');
    const mobile = peer('mobile');
    desktop.capture(empty(), snapshot(content), false);
    mobile.merge(desktop.getRecords());
    return { desktop, mobile };
}

test('independent boards merge all cards, columns and comments', () => {
    const desktop = peer('desktop');
    const mobile = peer('mobile');
    const first = snapshot('abc');
    first.cards.TODO[0].comments = [{ id: 'comment-a', text: 'Desktop note' }];
    const second = { cols: [{ id: 'OTHER', label: 'Other' }], cards: { OTHER: [{ id: 'card-b', task: 'Mobile task', content: 'def' }] }, scratch: '' };
    desktop.capture(empty(), first, false);
    mobile.capture(empty(), second, false);
    desktop.merge(mobile.getRecords());
    mobile.merge(desktop.getRecords());
    assert.equal(desktop.materialize().cards.OTHER[0].id, 'card-b');
    assert.equal(mobile.materialize().cards.TODO[0].comments[0].id, 'comment-a');
    assert.equal(desktop.materialize().conflicts.length, 0);
});

test('append and disjoint insertions converge without a prompt', () => {
    const { desktop, mobile } = paired();
    desktop.capture(snapshot('abc'), snapshot('abcd'));
    mobile.capture(snapshot('abc'), snapshot('Xabc'));
    desktop.merge(mobile.getRecords());
    mobile.merge(desktop.getRecords());
    assert.equal(contentOf(desktop), 'Xabcd');
    assert.equal(contentOf(mobile), 'Xabcd');
    assert.equal(desktop.materialize().conflicts.length, 0);
});

test('removal and same-field replacement retain both alternatives', () => {
    for (const [before, after] of [['abc', 'ab'], ['shubham', 'shabam']]) {
        const { desktop, mobile } = paired(before);
        mobile.capture(snapshot(before), snapshot(after));
        desktop.merge(mobile.getRecords());
        const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
        assert.deepEqual(conflict.values, [before, after]);
        assert.equal(desktop.materialize().cards.TODO.length, 1);
    }
});

test('offline replacements made before joining do not silently overwrite a peer', () => {
    const { desktop, mobile } = paired('shubham');
    mobile.capture(snapshot('shubham'), snapshot('shabam'), false);
    desktop.merge(mobile.getRecords());
    assert.ok(desktop.materialize().conflicts.some(item => item.field === 'content'));
});

test('different initial text without shared history requires a decision, even when one is a prefix', () => {
    for (const value of ['ab', 'abcd']) {
        const desktop = peer('desktop');
        const mobile = peer('mobile');
        desktop.capture(empty(), snapshot('abc'));
        mobile.capture(empty(), snapshot(value));
        desktop.merge(mobile.getRecords());
        const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
        assert.ok(conflict);
        assert.ok(conflict.values.includes('abc'));
        assert.ok(conflict.values.includes(value));
    }
});

test('card deletion remains visible until resolved and stale peers cannot resurrect it', () => {
    const { desktop, mobile } = paired();
    const stale = structuredClone(desktop.getRecords());
    mobile.capture(snapshot('abc'), { cols: snapshot('abc').cols, cards: { TODO: [] }, scratch: '' });
    desktop.merge(mobile.getRecords());
    const conflict = desktop.materialize().conflicts.find(item => item.field === '__deleted');
    assert.equal(desktop.materialize().cards.TODO.length, 1);
    const decision = desktop.resolve(conflict, true);
    mobile.merge(decision);
    mobile.merge(stale);
    assert.equal(mobile.materialize().cards.TODO.length, 0);
});

test('confirmed deletions survive a reload and stay approved for peers without newer edits', () => {
    const mobile = peer('mobile');
    mobile.capture(empty(), snapshot('abc'));
    mobile.capture(snapshot('abc'), { cols: snapshot('abc').cols, cards: { TODO: [] }, scratch: '' }, { confirmDeletions: true });
    assert.equal(mobile.materialize().cards.TODO.length, 0);
    assert.equal(mobile.materialize().conflicts.length, 0);

    const reloaded = createEngine({ actor: 'mobile-next-session', records: JSON.parse(JSON.stringify(mobile.getRecords())), diffChars });
    assert.equal(reloaded.materialize().cards.TODO.length, 0);
    assert.equal(reloaded.materialize().conflicts.length, 0);

    const desktop = createEngine({ actor: 'desktop', records: JSON.parse(JSON.stringify(mobile.getRecords())), diffChars });
    assert.equal(desktop.materialize().cards.TODO.length, 0);
    assert.equal(desktop.materialize().conflicts.length, 0);
});

test('confirmed deletion of every card in a column clears the column without pending conflicts', () => {
    const engine = peer('solo');
    const before = { cols: snapshot('abc').cols, cards: { TODO: [snapshot('abc').cards.TODO[0], { ...snapshot('abc').cards.TODO[0], id: 'card-b', task: 'Card B' }] }, scratch: '' };
    engine.capture(empty(), before);
    engine.capture(before, { cols: before.cols, cards: { TODO: [] }, scratch: '' }, { confirmDeletions: true });
    assert.equal(engine.materialize().cards.TODO.length, 0);
    assert.equal(engine.materialize().conflicts.length, 0);

    const reloaded = createEngine({ actor: 'solo-next-session', records: JSON.parse(JSON.stringify(engine.getRecords())), diffChars });
    assert.equal(reloaded.materialize().cards.TODO.length, 0);
    assert.equal(reloaded.materialize().conflicts.length, 0);
});

test('a peer with unsynced edits keeps a confirmed deletion for review', () => {
    const mobile = peer('mobile');
    mobile.capture(empty(), snapshot('abc'));
    const offline = peer('laptop');
    offline.capture(empty(), snapshot('abc'));
    offline.capture(snapshot('abc'), { ...snapshot('def'), cards: { TODO: [{ ...snapshot('abc').cards.TODO[0], content: 'def' }] }, scratch: '' });
    mobile.capture(snapshot('abc'), { cols: snapshot('abc').cols, cards: { TODO: [] }, scratch: '' }, { confirmDeletions: true });
    offline.merge(mobile.getRecords());
    assert.equal(offline.materialize().cards.TODO.length, 1);
    assert.ok(offline.materialize().conflicts.some(item => item.field === '__deleted'));
});

test('conflict choices converge across three devices and survive serialization', () => {
    const { desktop, mobile } = paired();
    const laptop = peer('laptop');
    laptop.merge(desktop.getRecords());
    mobile.capture(snapshot('abc'), snapshot('ab'));
    laptop.capture(snapshot('abc'), snapshot('xyz'));
    desktop.merge(mobile.getRecords());
    desktop.merge(laptop.getRecords());
    const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
    assert.equal(conflict.values.length, 3);
    const decision = desktop.resolve(conflict, 'chosen');
    mobile.merge(decision);
    laptop.merge(decision);
    const restored = createEngine({ actor: 'restored', records: JSON.parse(JSON.stringify(laptop.getRecords())), diffChars });
    assert.equal(contentOf(mobile), 'chosen');
    assert.equal(contentOf(restored), 'chosen');
    assert.equal(restored.materialize().conflicts.length, 0);
});

test('simultaneous different resolutions reopen a conflict; stale dialog choices are rejected', () => {
    const { desktop, mobile } = paired();
    mobile.capture(snapshot('abc'), snapshot('ab'));
    desktop.merge(mobile.getRecords());
    const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
    const first = desktop.resolve(conflict, 'abc');
    const second = mobile.resolve(mobile.materialize().conflicts.find(item => item.field === 'content'), 'ab');
    desktop.merge(second);
    mobile.merge(first);
    assert.ok(desktop.materialize().conflicts.some(item => item.field === 'content'));
    assert.ok(mobile.materialize().conflicts.some(item => item.field === 'content'));
    assert.equal(desktop.resolve(conflict, 'old decision'), null);
});

test('duplicates and reordered delivery do not lose pending alternatives', () => {
    const { desktop, mobile } = paired();
    const base = structuredClone(desktop.getRecords());
    mobile.capture(snapshot('abc'), snapshot('ab'));
    const removal = structuredClone(mobile.getRecords());
    mobile.capture(snapshot('ab'), snapshot('abX'));
    const latest = structuredClone(mobile.getRecords());
    desktop.merge(latest);
    desktop.merge(base);
    desktop.merge(removal);
    desktop.merge(latest);
    const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
    assert.ok(conflict.values.includes('abc'));
    assert.ok(conflict.values.includes('abX'));
});

test('WebSocket relay acknowledges updates, isolates rooms and replays pending conflicts to a third peer', { timeout: 10000 }, async context => {
    const { server, wss } = createSyncServer();
    const clients = [];
    context.after(async () => {
        clients.forEach(client => client.terminate());
        await new Promise(resolve => wss.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `ws://127.0.0.1:${server.address().port}/?room=`;
    async function connect(actor, room = 'shared') {
        const client = new WebSocket(url + room);
        const messages = [];
        const waiting = [];
        clients.push(client);
        client.on('message', raw => {
            const message = JSON.parse(raw.toString());
            messages.push(message);
            waiting.forEach(waiter => { if (waiter.predicate(message)) waiter.resolve(message); });
        });
        const receive = predicate => {
            const existing = messages.find(predicate);
            return existing ? Promise.resolve(existing) : new Promise(resolve => waiting.push({ predicate, resolve }));
        };
        await once(client, 'open');
        client.send(JSON.stringify({ _type: 'request_state', _sid: actor, _protocol: 2 }));
        const peers = await receive(message => message._type === 'peers');
        assert.equal(peers._protocol, 2);
        await receive(message => message._type === 'sync_capabilities');
        return { client, receive };
    }
    const { desktop, mobile } = paired();
    const first = await connect('desktop');
    const second = await connect('mobile');
    const send = (connection, engine, id) => connection.client.send(JSON.stringify({
        _type: 'sync_state', _protocol: 2, _sync: { records: engine.getRecords() }, _sid: id, _messageId: id
    }));
    send(first, desktop, 'initial');
    await first.receive(message => message._ack === 'initial');
    mobile.capture(snapshot('abc'), snapshot('ab'));
    send(second, mobile, 'removal');
    const acknowledged = await second.receive(message => message._ack === 'removal');
    desktop.merge(acknowledged._sync.records);
    assert.ok(desktop.materialize().conflicts.length);
    const third = await connect('laptop');
    const replay = await third.receive(message => message._sync && Object.keys(message._sync.records).length > 0);
    const laptop = peer('laptop');
    laptop.merge(replay._sync.records);
    assert.ok(laptop.materialize().conflicts.length);
    const other = await connect('other', 'isolated');
    const isolated = await other.receive(message => message._type === 'sync_state');
    assert.equal(Object.keys(isolated._sync.records).length, 0);
    const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
    desktop.resolve(conflict, 'abc');
    send(first, desktop, 'resolved');
    const resolution = await first.receive(message => message._ack === 'resolved');
    mobile.merge(resolution._sync.records);
    laptop.merge(resolution._sync.records);
    assert.equal(mobile.materialize().conflicts.length, 0);
    assert.equal(contentOf(laptop), 'abc');
});

test('deletion concurrent with an edit or new comment reopens deletion review', () => {
    for (const comment of [false, true]) {
        const { desktop, mobile } = paired();
        desktop.capture(snapshot('abc'), { cols: snapshot('abc').cols, cards: { TODO: [] }, scratch: '' });
        const deletion = desktop.materialize().conflicts.find(item => item.field === '__deleted');
        desktop.resolve(deletion, true);
        const edited = snapshot(comment ? 'abc' : 'abcd');
        if (comment) edited.cards.TODO[0].comments = [{ id: 'new-comment', text: 'Do not lose this' }];
        mobile.capture(snapshot('abc'), edited);
        desktop.merge(mobile.getRecords());
        mobile.merge(desktop.getRecords());
        assert.equal(desktop.materialize().cards.TODO.length, 1);
        assert.equal(mobile.materialize().cards.TODO.length, 1);
        const reopened = desktop.materialize().conflicts.find(item => item.field === '__deleted');
        assert.ok(reopened);
        const confirmed = desktop.resolve(reopened, true);
        mobile.merge(confirmed);
        assert.equal(mobile.materialize().cards.TODO.length, 0);
    }
});

test('shared board applies ordinary replacements, moves and deletions immediately without changing device-sync rules', () => {
    const host = createEngine({ actor: 'host', diffChars, collaborative: true });
    host.capture(empty(), snapshot('original'));
    const guest = createEngine({ actor: 'guest', diffChars, collaborative: true, records: host.getRecords() });
    guest.capture(snapshot('original'), snapshot('rewritten'));
    host.merge(guest.getRecords());
    assert.equal(contentOf(host), 'rewritten');
    assert.equal(host.materialize().conflicts.length, 0);
    const moved = { cols: [...snapshot('').cols, { id: 'DONE', label: 'Done' }],
        cards: { TODO: [], DONE: [{ id: 'card-a', task: 'Card A', content: 'rewritten' }] }, scratch: 'Shared notes' };
    guest.capture(guest.materialize(), moved);
    host.merge(guest.getRecords());
    assert.equal(host.materialize().cards.DONE[0].id, 'card-a');
    assert.equal(host.materialize().scratch, 'Shared notes');
    guest.capture(moved, { ...moved, cards: { TODO: [], DONE: [] } });
    host.merge(guest.getRecords());
    assert.equal(host.materialize().cards.DONE.length, 0);
    assert.equal(host.materialize().conflicts.length, 0);
});

test('shared board preserves simultaneous replacements and can restore an isolated personal board', () => {
    const { desktop, mobile } = paired();
    const original = desktop.getRecords();
    desktop.replace(original, true);
    mobile.replace(original, true);
    desktop.capture(snapshot('abc'), snapshot('first'));
    mobile.capture(snapshot('abc'), snapshot('second'));
    desktop.merge(mobile.getRecords());
    mobile.merge(desktop.getRecords());
    const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
    assert.deepEqual(new Set(conflict.values), new Set(['first', 'second']));
    const decision = desktop.resolve(conflict, 'together');
    mobile.merge(decision);
    assert.equal(contentOf(mobile), 'together');
    desktop.replace(original);
    assert.equal(contentOf(desktop), 'abc');
    desktop.capture(snapshot('abc'), snapshot('ab'));
    assert.ok(desktop.materialize().conflicts.length);
    desktop.replace({}, true);
    assert.deepEqual(desktop.materialize(), { ...empty(), scratchTabs: [], conflicts: [] });
    assert.throws(() => desktop.replace({ invalid: {} }), /Invalid sync records/);
});

test('Scratch tabs migrate legacy notes, merge independent tabs and retain personal tabs after collaboration', () => {
    const desktop = peer('desktop');
    desktop.capture(empty(), { ...snapshot('abc'), scratch: 'Legacy notes' });
    assert.equal(desktop.materialize().scratch, 'Legacy notes');
    assert.deepEqual(desktop.materialize().scratchTabs, []);
    const original = desktop.getRecords();
    const mobile = peer('mobile');
    mobile.merge(original);
    const before = desktop.materialize();
    desktop.capture(before, { ...before, scratchTabs: [{ id: 'a', label: 'Laptop', content: 'First note' }] });
    mobile.capture(before, { ...before, scratchTabs: [{ id: 'b', label: 'Phone', content: 'Second note' }] });
    desktop.merge(mobile.getRecords());
    mobile.merge(desktop.getRecords());
    assert.deepEqual(desktop.materialize().scratchTabs, mobile.materialize().scratchTabs);
    assert.deepEqual(new Set(desktop.materialize().scratchTabs.map(tab => tab.id)), new Set(['a', 'b']));
    assert.equal(desktop.materialize().scratch, 'Legacy notes');
    assert.equal(desktop.materialize().conflicts.length, 0);
    desktop.replace(original, true);
    assert.deepEqual(desktop.materialize().scratchTabs, []);
    assert.equal(desktop.materialize().scratch, 'Legacy notes');
});

test('Scratch tab edits and deletion follow collaboration and Device Sync conflict rules', () => {
    const laptop = peer('laptop');
    const initial = { ...empty(), scratchTabs: [{ id: 'a', label: 'Notes', content: 'abc' }] };
    laptop.capture(empty(), initial);
    const original = laptop.getRecords();
    laptop.replace(original, true);
    const phone = createEngine({ actor: 'phone', records: original, collaborative: true, diffChars });
    laptop.capture(initial, { ...initial, scratchTabs: [{ id: 'a', label: 'Work', content: 'first' }] });
    phone.capture(initial, { ...initial, scratchTabs: [{ id: 'a', label: 'Notes', content: 'second' }] });
    laptop.merge(phone.getRecords());
    const conflict = laptop.materialize().conflicts.find(item => item.entity === 'scratchTab' && item.field === 'content');
    assert.ok(conflict);
    const resolved = laptop.resolve(conflict, 'agreed');
    phone.merge(laptop.getRecords());
    assert.ok(resolved);
    assert.equal(phone.materialize().scratchTabs[0].content, 'agreed');
    assert.equal(phone.materialize().scratchTabs[0].label, 'Work');
    const before = phone.materialize();
    phone.capture(before, { ...before, scratchTabs: [] });
    laptop.merge(phone.getRecords());
    assert.deepEqual(laptop.materialize().scratchTabs, []);
    laptop.replace(original);
    laptop.capture(initial, { ...initial, scratchTabs: [] });
    const deletion = laptop.materialize().conflicts.find(item => item.entity === 'scratchTab' && item.field === '__deleted');
    assert.ok(deletion);
    laptop.resolve(deletion, true);
    assert.deepEqual(laptop.materialize().scratchTabs, []);
});

test('ordinary Scratch tab renames, replacements and closes persist across reload without artificial conflicts', () => {
    const engine = peer('writer');
    const initial = { ...empty(), scratch: 'Original text', scratchTabs: [{ id: 'tab', label: 'Untitled', content: 'abc' }] };
    engine.capture(empty(), initial);
    const edited = { ...initial, scratch: 'Replaced text', scratchTabs: [{ id: 'tab', label: 'Work notes', content: 'Replaced tab text' }] };
    engine.capture(initial, edited, { reviewScratch: false });
    const reloaded = createEngine({ actor: 'new-session', records: engine.getRecords(), diffChars });
    assert.equal(reloaded.materialize().scratch, 'Replaced text');
    assert.equal(reloaded.materialize().scratchTabs[0].label, 'Work notes');
    assert.equal(reloaded.materialize().scratchTabs[0].content, 'Replaced tab text');
    assert.equal(reloaded.materialize().conflicts.length, 0);
    reloaded.capture(edited, { ...edited, scratchTabs: [] }, { reviewScratch: false });
    assert.deepEqual(reloaded.materialize().scratchTabs, []);
});

test('personal edits that delete or replace text persist across reload instead of reverting', () => {
    const personal = { review: false, reviewScratch: false, reviewDeletions: false };
    const engine = peer('first-session');
    const initial = snapshot('keep this\n[ ] buy milk\n');
    engine.capture(empty(), initial);
    const toggled = structuredClone(initial);
    toggled.cards.TODO[0].content = 'keep this\n[x] buy milk\n';
    engine.capture(initial, toggled, personal);
    assert.equal(contentOf(engine), 'keep this\n[x] buy milk\n');
    assert.equal(engine.materialize().conflicts.length, 0);

    const reloaded = createEngine({ actor: 'next-session', records: JSON.parse(JSON.stringify(engine.getRecords())), diffChars });
    assert.equal(contentOf(reloaded), 'keep this\n[x] buy milk\n');
    assert.equal(reloaded.materialize().conflicts.length, 0);

    const shortened = structuredClone(toggled);
    shortened.cards.TODO[0].content = 'keep this\n';
    reloaded.capture(toggled, shortened, personal);
    assert.equal(contentOf(reloaded), 'keep this\n');
    const again = createEngine({ actor: 'third-session', records: JSON.parse(JSON.stringify(reloaded.getRecords())), diffChars });
    assert.equal(contentOf(again), 'keep this\n');
    assert.equal(again.materialize().conflicts.length, 0);
});

test('a personal edit replaces a legacy review conflict and survives reload', () => {
    const personal = { review: false, reviewScratch: false, reviewDeletions: false };
    const engine = peer('old-session');
    const initial = snapshot('[ ] buy milk');
    engine.capture(empty(), initial);
    const toggled = structuredClone(initial);
    toggled.cards.TODO[0].content = '[x] buy milk';
    engine.capture(initial, toggled);
    assert.ok(engine.materialize().conflicts.some(item => item.field === 'content'));

    const reloaded = createEngine({ actor: 'new-session', records: JSON.parse(JSON.stringify(engine.getRecords())), diffChars });
    assert.equal(contentOf(reloaded), '[ ] buy milk');
    const before = reloaded.materialize();
    const after = structuredClone(before);
    after.cards.TODO[0].content = '[x] buy milk';
    reloaded.capture(before, after, personal);
    assert.equal(contentOf(reloaded), '[x] buy milk');
    assert.equal(reloaded.materialize().conflicts.length, 0);

    const again = createEngine({ actor: 'third-session', records: JSON.parse(JSON.stringify(reloaded.getRecords())), diffChars });
    assert.equal(contentOf(again), '[x] buy milk');
    assert.equal(again.materialize().conflicts.length, 0);
});

test('personal card and text deletions survive reload without review conflicts', () => {
    const personal = { review: false, reviewScratch: false, reviewDeletions: false };
    const engine = peer('first-session');
    const initial = snapshot('delete me');
    engine.capture(empty(), initial);
    engine.capture(initial, { cols: initial.cols, cards: { TODO: [] }, scratch: '' }, personal);
    assert.equal(engine.materialize().cards.TODO.length, 0);
    assert.equal(engine.materialize().conflicts.length, 0);

    const reloaded = createEngine({ actor: 'next-session', records: JSON.parse(JSON.stringify(engine.getRecords())), diffChars });
    assert.equal(reloaded.materialize().cards.TODO.length, 0);
    assert.equal(reloaded.materialize().conflicts.length, 0);
});

test('legacy personal conflicts do not resurrect deletions or reset checkbox ticks after reload', () => {
    const records = {
        [JSON.stringify(['column', 'TODO', 'label'])]: { clock: { old: 1 }, heads: [{ actor: 'old', sequence: 1, value: 'Todo', previous: [], base: null }] },
        [JSON.stringify(['card', 'card-a', 'task'])]: { clock: { old: 1 }, heads: [{ actor: 'old', sequence: 1, value: 'Card A', previous: [], base: null }] },
        [JSON.stringify(['card', 'card-a', 'column'])]: { clock: { old: 1 }, heads: [{ actor: 'old', sequence: 1, value: 'TODO', previous: [], base: null }] },
        [JSON.stringify(['card', 'card-a', 'content'])]: { clock: { old: 2 }, heads: [{ actor: 'old', sequence: 2, value: '[x] buy milk', previous: ['[ ] buy milk'], base: '[ ] buy milk', resolution: false }] },
    };
    const deleted = {
        ...records,
        [JSON.stringify(['card', 'card-a', '__deleted'])]: { clock: { old: 3 }, heads: [{ actor: 'old', sequence: 3, value: true, previous: [false], base: false, resolution: false }] },
    };
    const legacy = JSON.parse(JSON.stringify(deleted));
    const stale = createEngine({ actor: 'next-session', records: legacy, diffChars });
    assert.equal(stale.materialize().cards.TODO.length, 1, 'old records resurrect the card without migration');
    assert.equal(contentOf(stale), '[ ] buy milk', 'old records reset the checkbox without migration');

    const settled = settleRecords(legacy, 'next-session');
    assert.deepEqual(settleRecords(settled, 'next-session'), settled, 'migration is idempotent');
    const reloaded = createEngine({ actor: 'next-session', records: settled, diffChars });
    assert.equal(reloaded.materialize().cards.TODO.length, 0);
    assert.equal(reloaded.materialize().conflicts.length, 0);

    reloaded.merge(legacy);
    assert.equal(reloaded.materialize().cards.TODO.length, 0, 'old peer records must not revive the deletion');
    assert.equal(reloaded.materialize().conflicts.length, 0);

    const unchecked = settleRecords(records, 'next-session');
    const checkedReload = createEngine({ actor: 'next-session', records: unchecked, diffChars });
    assert.equal(contentOf(checkedReload), '[x] buy milk');
    assert.equal(checkedReload.materialize().conflicts.length, 0);
    checkedReload.merge(records);
    assert.equal(contentOf(checkedReload), '[x] buy milk', 'old peer records must not reset the checkbox');
});

test('legacy migration preserves genuine conflicts between devices', () => {
    const desktop = peer('desktop');
    const mobile = peer('mobile');
    desktop.capture(empty(), snapshot('from desktop'), { review: false, reviewScratch: false, reviewDeletions: false });
    desktop.merge(mobile.getRecords());
    mobile.capture(snapshot('from desktop'), snapshot('from mobile'), { review: false, reviewScratch: false, reviewDeletions: false });
    desktop.merge(mobile.getRecords());
    assert.ok(desktop.materialize().conflicts.some(item => item.field === 'content'));

    const records = JSON.parse(JSON.stringify(desktop.getRecords()));
    const settled = settleRecords(records, 'laptop');
    const reloaded = createEngine({ actor: 'laptop', records: settled, diffChars });
    assert.ok(reloaded.materialize().conflicts.some(item => item.field === 'content'));
    assert.equal(contentOf(reloaded), desktop.materialize().cards.TODO[0].content);
});

    test('Device Sync stages conflicts, rejects stale commits and confirms only after every device saves', { timeout: 10000 }, async context => {
        const { connect } = await deviceRoom(context);
        const laptop = await connect('laptop');
        const mobile = await connect('mobile');
        const { desktop, mobile: phoneEngine } = paired();
        phoneEngine.capture(snapshot('abc'), snapshot('different value'));
        const publish = async (client, engine, id) => {
            client.send({ _protocol: 2, _sync: { records: engine.getRecords() }, _messageId: id });
            return client.receive(message => message._ack === id);
        };
        const first = await publish(laptop, desktop, 'initial');
        const merged = await publish(mobile, phoneEngine, 'conflicting');
        laptop.send({ _type: 'device_commit_request', revision: merged._revision, records: merged._sync.records });
        assert.match((await laptop.receive(message => message._type === 'sync_error')).message, /Resolve all conflicts/);
        desktop.merge(merged._sync.records);
        const conflict = desktop.materialize().conflicts.find(item => item.field === 'content');
        desktop.resolve(conflict, 'Agreed on laptop and mobile');
        const resolved = await publish(laptop, desktop, 'resolved-final');
        laptop.send({ _type: 'device_commit_request', revision: first._revision, records: first._sync.records });
        assert.match((await laptop.receive(message => message._type === 'sync_error')).message, /preview changed/);
        laptop.send({ _type: 'device_commit_request', revision: resolved._revision, records: resolved._sync.records });
        const prepare = await laptop.receive(message => message._type === 'device_commit_prepare');
        assert.equal((await mobile.receive(message => message._type === 'device_commit_prepare')).id, prepare.id);
        laptop.send({ _type: 'device_commit_ready', id: prepare.id });
        mobile.send({ _type: 'device_commit_ready', id: prepare.id });
        const apply = await laptop.receive(message => message._type === 'device_commit_apply');
        const phoneApply = await mobile.receive(message => message._type === 'device_commit_apply');
        assert.deepEqual(apply.records, phoneApply.records);
        phoneEngine.replace(phoneApply.records);
        assert.equal(contentOf(phoneEngine), 'Agreed on laptop and mobile');
        laptop.send({ _type: 'device_commit_applied', id: prepare.id });
        const partial = await mobile.receive(message => message._type === 'device_commit_status' && message.applied === 1);
        assert.equal(partial.phase, 'applying');
        mobile.send({ _type: 'device_commit_applied', id: prepare.id });
        const complete = await laptop.receive(message => message._type === 'device_commit_status' && message.phase === 'complete');
        assert.equal(complete.expected, 2);
        assert.equal(complete.applied, 2);
        await mobile.receive(message => message._type === 'device_commit_status' && message.phase === 'complete');
    });

    test('Device Sync cancels preparation on new edits or disconnect and reports failed persistence honestly', { timeout: 10000 }, async context => {
        const { connect } = await deviceRoom(context);
        const laptop = await connect('laptop');
        const mobile = await connect('mobile');
        const engine = peer('laptop');
        engine.capture(empty(), snapshot('base'));
        laptop.send({ _protocol: 2, _sync: { records: engine.getRecords() }, _messageId: 'base' });
        let update = await laptop.receive(message => message._ack === 'base');
        const request = () => laptop.send({ _type: 'device_commit_request', revision: update._revision, records: update._sync.records });
        request();
        let prepare = await laptop.receive(message => message._type === 'device_commit_prepare');
        engine.capture(snapshot('base'), snapshot('base plus unsent edit'));
        mobile.send({ _protocol: 2, _sync: { records: engine.getRecords() }, _messageId: 'new-edit' });
        assert.match((await laptop.receive(message => message._type === 'device_commit_status' && message.phase === 'aborted')).error, /preview changed/);
        update = await mobile.receive(message => message._ack === 'new-edit');
        request();
        prepare = await laptop.receive(message => message._type === 'device_commit_prepare');
        const closed = once(mobile.client, 'close');
        mobile.client.close();
        await closed;
        assert.match((await laptop.receive(message => message._type === 'device_commit_status' && message.phase === 'aborted')).error, /disconnected/);
        const replacement = await connect('mobile-reconnected');
        request();
        prepare = await laptop.receive(message => message._type === 'device_commit_prepare');
        await replacement.receive(message => message._type === 'device_commit_prepare');
        laptop.send({ _type: 'device_commit_ready', id: prepare.id });
        replacement.send({ _type: 'device_commit_ready', id: prepare.id });
        await laptop.receive(message => message._type === 'device_commit_apply');
        laptop.send({ _type: 'device_commit_applied', id: prepare.id });
        replacement.send({ _type: 'device_commit_reject', id: prepare.id });
        const incomplete = await laptop.receive(message => message._type === 'device_commit_status' && message.phase === 'incomplete');
        assert.match(incomplete.error, /could not accept or save/);
        assert.equal(incomplete.applied, 1);
        assert.equal(incomplete.expected, 2);
    });

    test('Device Sync requires two devices and cannot be joined as collaboration or legacy auto-sync', { timeout: 10000 }, async context => {
        const { connect } = await deviceRoom(context);
        const laptop = await connect('laptop');
        laptop.send({ _type: 'device_commit_request', revision: 0, records: {} });
        assert.match((await laptop.receive(message => message._type === 'sync_error')).message, /at least two/);
        for (const mode of ['collaborate', 'legacy']) {
            const incompatible = await connect('incompatible', mode);
            const error = await incompatible.receive(message => message._type === 'sync_error');
            assert.equal(error.fatal, true);
            assert.match(error.message, /different sharing mode/);
        }
    });
test('shared relay hosts, joins, tracks presence, replays edits and survives all clients leaving', { timeout: 10000 }, async context => {
    const { server, wss } = createSyncServer();
    const clients = [];
    context.after(async () => {
        clients.forEach(client => client.terminate());
        await new Promise(resolve => wss.close(resolve));
        await new Promise(resolve => server.close(resolve));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const frontend = await fetch(base);
    assert.equal(frontend.status, 200);
    assert.match(await frontend.text(), /window\.DAILY_RELAY/);
    assert.match(await (await fetch(base + '/src/core/sync-engine.js')).text(), /createEngine/);
    async function connect(id, { host = false, room = 'board-live', records } = {}) {
        const client = new WebSocket(base.replace('http:', 'ws:') + `/?room=${room}&mode=collaborate${host ? '&host=1' : ''}`);
        clients.push(client);
        const messages = [];
        const waiters = [];
        client.on('message', raw => {
            const message = JSON.parse(raw.toString());
            messages.push(message);
            waiters.forEach(waiter => { if (waiter.predicate(message)) waiter.resolve(message); });
        });
        const receive = predicate => {
            const existing = messages.find(predicate);
            return existing ? Promise.resolve(existing) : new Promise(resolve => waiters.push({ predicate, resolve }));
        };
        await once(client, 'open');
        if (room !== 'missing') client.send(JSON.stringify({ _type: 'request_state', _sid: id, name: id,
            ...(records ? { _sync: { records } } : {}) }));
        return { client, receive };
    }
    const hostEngine = createEngine({ actor: 'host', diffChars, collaborative: true });
    hostEngine.capture(empty(), snapshot('Host board'));
    const host = await connect('host', { host: true, records: hostEngine.getRecords() });
    assert.equal((await host.receive(message => message._type === 'sync_capabilities')).collaborative, true);
    const guest = await connect('guest');
    const initial = await guest.receive(message => message.initial);
    const guestEngine = createEngine({ actor: 'guest', diffChars, collaborative: true, records: initial._sync.records });
    assert.equal(contentOf(guestEngine), 'Host board');
    const third = await connect('third');
    assert.ok((await third.receive(message => message._type === 'peers' && message.peers.length === 3))
        .participants.some(person => person.name === 'host' && person.host));
    guest.client.send(JSON.stringify({ _type: 'presence', _sid: 'guest', cardId: 'card-a', name: 'Writer' }));
    await host.receive(message => message.participants?.some(person => person.name === 'Writer' && person.cardId === 'card-a'));
    const cursor = { anchor: 'card:card-a', x: 0.25, y: 0.6 };
    const recordsBeforeCursor = JSON.stringify(initial._sync.records);
    guest.client.send(JSON.stringify({ _type: 'cursor', _sid: 'spoofed', cursor }));
    const pointer = await host.receive(message => message._type === 'cursor' && message.cursor?.x === 0.25);
    assert.equal(pointer.id, 'guest', 'Cursor identity comes from the registered socket');
    assert.deepEqual(pointer.cursor, cursor);
    assert.deepEqual((await third.receive(message => message._type === 'cursor' && message.cursor?.x === 0.25)).cursor, cursor);
    guest.client.send(JSON.stringify({ _type: 'cursor', cursor: { anchor: 'board', x: -1, y: 0 } }));
    assert.equal((await guest.receive(message => message._type === 'sync_error')).message, 'Invalid cursor position');
    guest.client.send(JSON.stringify({ _type: 'cursor', cursor: null }));
    await host.receive(message => message._type === 'cursor' && message.cursor === null);
    const replayDuringPresence = await connect('cursor-observer');
    assert.equal(JSON.stringify((await replayDuringPresence.receive(message => message.initial))._sync.records), recordsBeforeCursor);
    assert.equal((await replayDuringPresence.receive(message => message._type === 'peers')).participants
        .some(person => Object.hasOwn(person, 'cursor')), false, 'Cursor positions are not retained');
    replayDuringPresence.client.close();
    guestEngine.capture(snapshot('Host board'), snapshot('Guest is typing'));
    const sentAt = Date.now();
    guest.client.send(JSON.stringify({ _protocol: 2, _sync: { records: guestEngine.getRecords() }, _messageId: 'typed' }));
    const update = await third.receive(message => message._sync?.records
        && JSON.stringify(message._sync.records).includes('Guest is typing'));
    assert.ok(Date.now() - sentAt < 2000, 'Live updates must arrive without polling');
    hostEngine.merge(update._sync.records);
    assert.equal(contentOf(hostEngine), 'Guest is typing');
    assert.equal(hostEngine.materialize().conflicts.length, 0);
    await guest.receive(message => message._ack === 'typed');
    const missing = await connect('missing', { room: 'missing' });
    assert.equal((await missing.receive(message => message._type === 'sync_error')).fatal, true);
    const closures = [host, guest, third].map(connection => {
        const closed = once(connection.client, 'close');
        connection.client.close();
        return closed;
    });
    await Promise.all(closures);
    const returning = await connect('returning');
    const replay = await returning.receive(message => message.initial);
    const restored = createEngine({ actor: 'returning', diffChars, collaborative: true, records: replay._sync.records });
    assert.equal(contentOf(restored), 'Guest is typing');
    const hostReturning = await connect('new-host-session', { host: true, records: hostEngine.getRecords() });
    const peers = await hostReturning.receive(message => message.participants?.some(person => person.id === 'new-host-session' && person.host));
    assert.equal(peers.host, 'new-host-session');
});

test('new participants invalidate preparation and cannot join midway through saving', { timeout: 10000 }, async context => {
    const { connect } = await deviceRoom(context);
    const first = await connect('first');
    const second = await connect('second');
    first.send({ _type: 'device_commit_request', revision: 0, records: {} });
    await first.receive(message => message._type === 'device_commit_prepare');
    const third = await connect('third');
    const aborted = await first.receive(message => message._type === 'device_commit_status' && message.phase === 'aborted');
    assert.match(aborted.error, /device joined/);
    first.send({ _type: 'device_commit_request', revision: 0, records: {} });
    const prepare = await first.receive(message => message._type === 'device_commit_prepare');
    for (const connection of [first, second, third]) {
        connection.send({ _type: 'device_commit_ready', id: prepare.id });
    }
    await first.receive(message => message._type === 'device_commit_apply');
    const late = await connect('late', 'device', false);
    const error = await late.receive(message => message._type === 'sync_error');
    assert.equal(error.fatal, true);
    assert.match(error.message, /Join again after/);
    for (const connection of [first, second, third]) {
        connection.send({ _type: 'device_commit_applied', id: prepare.id });
    }
    const complete = await first.receive(message => message._type === 'device_commit_status' && message.phase === 'complete');
    assert.equal(complete.expected, 3);
    assert.equal(complete.applied, 3);
});

/* ── Anonymous surveys & polls (Postgres store, fake pool) ─────── */

function fakeSurveyPool() {
    const surveys = new Map();
    const responses = new Map();
    return {
        async query(sql, params) {
            params = params || [];
            if (sql.includes('CREATE TABLE') || sql.includes('CREATE INDEX')) return { rows: [] };
            if (sql.includes('INSERT INTO surveys')) {
                const [id, kind, title, templateJson, mgmtHash] = params;
                if (surveys.has(id)) return { rows: [] };
                surveys.set(id, { id, kind, title, template: JSON.parse(templateJson), status: 'open', mgmt_hash: mgmtHash, created_at: new Date().toISOString() });
                return { rows: [{ id }] };
            }
            if (sql.includes('FROM surveys WHERE')) {
                const row = surveys.get(params[0]);
                return { rows: row ? [row] : [] };
            }
            if (sql.includes('UPDATE surveys')) {
                const row = surveys.get(params[0]);
                if (row) row.status = 'closed';
                return { rows: row ? [{ id: row.id }] : [] };
            }
            if (sql.includes('INSERT INTO responses')) {
                const [surveyId, hash, answersJson] = params;
                const key = surveyId + '|' + hash;
                const inserted = !responses.has(key);
                responses.set(key, { survey_id: surveyId, answers: JSON.parse(answersJson), created_at: new Date().toISOString() });
                return { rows: [{ inserted }] };
            }
            if (sql.includes('jsonb_array_elements_text')) {
                const counts = {};
                for (const r of responses.values()) {
                    if (r.survey_id !== params[0]) continue;
                    (r.answers.choiceIds || []).forEach(id => { counts[id] = (counts[id] || 0) + 1; });
                }
                return { rows: Object.keys(counts).map(id => ({ option_id: id, votes: counts[id] })) };
            }
            if (sql.includes('count(*)')) {
                let total = 0;
                for (const r of responses.values()) if (r.survey_id === params[0]) total++;
                return { rows: [{ total }] };
            }
            if (sql.includes('FROM responses')) {
                const rows = [...responses.values()]
                    .filter(r => r.survey_id === params[0])
                    .map(r => ({ answers: r.answers, created_at: r.created_at }));
                return { rows };
            }
            throw new Error('unexpected SQL: ' + sql.slice(0, 80));
        }
    };
}

test('survey endpoints store one deduped response per respondent and aggregate counts', async context => {
    const relay = createSyncServer({ surveyPool: fakeSurveyPool() });
    context.after(async () => {
        await new Promise(resolve => relay.wss.close(resolve));
        await new Promise(resolve => relay.server.close(resolve));
    });
    relay.server.listen(0, '127.0.0.1');
    await once(relay.server, 'listening');
    const base = `http://127.0.0.1:${relay.server.address().port}`;
    const postJson = async (path, body, headers) => {
        const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) });
        return { status: res.status, data: await res.json().catch(() => null) };
    };

    const pollBody = { id: 'poll-1', kind: 'poll', title: 'Lunch?', template: { multiple: false, options: [{ id: 'a', text: 'Pizza' }, { id: 'b', text: 'Sushi' }] } };
    const created = await postJson('/surveys', pollBody);
    assert.equal(created.status, 201);
    assert.ok(created.data.mgmtToken);
    const again = await postJson('/surveys', pollBody);
    assert.equal(again.data.created, false);
    assert.equal(again.data.mgmtToken, undefined);

    let vote = await postJson('/surveys/poll-1/responses', { respondentToken: 'device-token-aaaa', answers: { choiceIds: ['a'] } });
    assert.equal(vote.data.inserted, true);
    vote = await postJson('/surveys/poll-1/responses', { respondentToken: 'device-token-aaaa', answers: { choiceIds: ['b'] } });
    assert.equal(vote.data.inserted, false);
    await postJson('/surveys/poll-1/responses', { respondentToken: 'device-token-bbbb', answers: { choiceIds: ['b'] } });

    const sharePage = await fetch(base + '/poll/poll-1');
    assert.equal(sharePage.status, 200);
    const shareHtml = await sharePage.text();
    assert.ok(shareHtml.includes('daily-icon.png'), 'share page carries Daily branding');
    assert.ok(shareHtml.includes('Anonymous Poll'), 'share page is the branded voting page');

    const results = await (await fetch(base + '/surveys/poll-1/results')).json();
    assert.equal(results.total, 2);
    assert.deepEqual(results.counts.map(c => [c.optionId, c.votes]), [['a', 0], ['b', 2]]);

    const denied = await fetch(base + '/surveys/poll-1/responses');
    assert.equal(denied.status, 403);
    const raw = await fetch(base + '/surveys/poll-1/responses', { headers: { 'x-survey-token': created.data.mgmtToken } });
    assert.equal(raw.status, 200);
    assert.equal((await raw.json()).total, 2);

    const closed = await postJson('/surveys/poll-1/close', {}, { 'x-survey-token': created.data.mgmtToken });
    assert.equal(closed.data.closed, true);
    const late = await postJson('/surveys/poll-1/responses', { respondentToken: 'device-token-cccc', answers: { choiceIds: ['a'] } });
    assert.equal(late.status, 409);

    await postJson('/surveys', { id: 'survey-1', kind: 'survey', title: 'Pulse', template: { questions: [{ id: 'q1', type: 'rating', label: 'Satisfied?', scaleMax: 5 }, { id: 'q2', type: 'nps', label: 'Recommend?' }] } });
    await postJson('/surveys/survey-1/responses', { respondentToken: 'device-token-aaaa', answers: { q1: 4, q2: 9 } });
    await postJson('/surveys/survey-1/responses', { respondentToken: 'device-token-bbbb', answers: { q1: 2, q2: 6 } });
    const surveyPage = await fetch(base + '/survey/survey-1');
    assert.equal(surveyPage.status, 200);
    const surveyHtml = await surveyPage.text();
    assert.ok(surveyHtml.includes('daily-icon.png'), 'survey share page carries Daily branding');
    assert.ok(surveyHtml.includes('Anonymous Survey'), 'survey share page is the branded survey page');

    const surveyResults = await (await fetch(base + '/surveys/survey-1/results')).json();
    assert.equal(surveyResults.total, 2);
    assert.equal(surveyResults.questions[0].average, 3);
    assert.equal(surveyResults.questions[1].npsScore, 0);
});