const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('../Backend/node_modules/ws');
const { diffChars } = require('../Backend/node_modules/diff');
const { createCache } = require('../Backend/cache');
const { createSyncServer } = require('../Backend/server');
const { createEngine } = require('../src/core/sync-engine');

/* Fake Redis: one hub = one shared Redis server. Each cache/server
   gets its own client instance (like separate processes would),
   duplicates share the hub for subscribe/psubscribe delivery. */
function glob(pattern) {
    return new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
}
class FakeRedis {
    constructor(hub) {
        this.hub = hub;
        this.subs = new Set();
        this.psubs = [];
        this.listeners = { message: [], pmessage: [] };
        hub.clients.add(this);
    }
    duplicate() { return new FakeRedis(this.hub); }
    on(event, cb) { (this.listeners[event] = this.listeners[event] || []).push(cb); return this; }
    _emit(event, ...args) { (this.listeners[event] || []).forEach(cb => cb(...args)); }
    _live(key) {
        const e = this.hub.strings.get(key);
        if (!e) return null;
        if (e.exp && e.exp <= Date.now()) { this.hub.strings.delete(key); return null; }
        return e;
    }
    async get(key) { const e = this._live(key); return e ? e.v : null; }
    async set(key, value, ...args) {
        let ttl = null, nx = false;
        for (let i = 0; i < args.length; i++) {
            if (args[i] === 'EX') ttl = Number(args[++i]);
            else if (args[i] === 'NX') nx = true;
        }
        if (nx && this._live(key)) return null;
        this.hub.strings.set(key, { v: String(value), exp: ttl ? Date.now() + ttl * 1000 : null });
        return 'OK';
    }
    async del(...keys) { let n = 0; keys.forEach(k => { if (this.hub.strings.delete(k)) n++; }); return n; }
    async incr(key) {
        const e = this._live(key);
        const v = (e ? Number(e.v) || 0 : 0) + 1;
        this.hub.strings.set(key, { v: String(v), exp: e ? e.exp : null });
        return v;
    }
    async expire(key, ttl) {
        const e = this._live(key);
        if (!e) return 0;
        e.exp = Date.now() + ttl * 1000;
        return 1;
    }
    async scan(cursor, ...rest) {
        const mi = rest.indexOf('MATCH');
        const re = glob(mi >= 0 ? rest[mi + 1] : '*');
        const keys = [...this.hub.strings.keys()].filter(k => re.test(k) && this._live(k));
        return ['0', keys];
    }
    async sadd(key, ...members) {
        let s = this.hub.sets.get(key);
        if (!s) { s = new Set(); this.hub.sets.set(key, s); }
        members.forEach(m => s.add(String(m)));
        return s.size;
    }
    async srem(key, ...members) { const s = this.hub.sets.get(key); if (s) members.forEach(m => s.delete(String(m))); return 1; }
    async smembers(key) { return [...(this.hub.sets.get(key) || [])]; }
    async hset(key, field, value) {
        let h = this.hub.hashes.get(key);
        if (!h) { h = new Map(); this.hub.hashes.set(key, h); }
        if (field && typeof field === 'object') Object.entries(field).forEach(([f, v]) => h.set(f, String(v)));
        else h.set(String(field), String(value));
        return 1;
    }
    async hdel(key, ...fields) { const h = this.hub.hashes.get(key); if (h) fields.forEach(f => h.delete(String(f))); return 1; }
    async hgetall(key) { const h = this.hub.hashes.get(key); return h ? Object.fromEntries(h) : {}; }
    async publish(channel, message) {
        for (const c of [...this.hub.clients]) {
            if (c.subs.has(channel)) c._emit('message', channel, String(message));
            for (const p of c.psubs) if (glob(p).test(channel)) c._emit('pmessage', p, channel, String(message));
        }
        return 1;
    }
    async subscribe(ch) { this.subs.add(ch); return ch; }
    async unsubscribe(ch) { if (ch) this.subs.delete(ch); else this.subs.clear(); }
    async psubscribe(p) { this.psubs.push(p); return p; }
    async punsubscribe() { this.psubs = []; }
    disconnect() { this.hub.clients.delete(this); this.subs.clear(); this.psubs = []; }
    async quit() { this.disconnect(); }
}
function makeHub() { return { strings: new Map(), sets: new Map(), hashes: new Map(), clients: new Set() }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function wsConnect(url, registry) {
    return new Promise((resolve, reject) => {
        const client = new WebSocket(url);
        if (registry) registry.add(client);
        const openTimer = setTimeout(() => reject(new Error('timed out opening ws connection')), 10000);
        const messages = [], waiters = [], connection = { client };
        client.on('message', raw => {
            const message = JSON.parse(raw.toString());
            const index = waiters.findIndex(w => w.predicate(message));
            if (index >= 0) waiters.splice(index, 1)[0].resolve(message);
            else messages.push(message);
        });
        connection.receive = (predicate, timeoutMs = 6000) => {
            const index = messages.findIndex(predicate);
            if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
            return Promise.race([
                new Promise((resolve2, reject2) => waiters.push({ predicate, resolve: resolve2 })),
                new Promise((_, reject2) => setTimeout(() => reject2(new Error('timed out waiting for ws message matching: ' + String(predicate).slice(0, 120))), timeoutMs))
            ]);
        };
        connection.send = message => client.send(JSON.stringify(message));
        client.once('open', () => { clearTimeout(openTimer); resolve(connection); });
        client.once('error', error => { clearTimeout(openTimer); reject(error); });
    });
}

async function startRelay(context, hub) {
    const relay = createSyncServer({ redisClient: new FakeRedis(hub) });
    const clients = new Set();
    context.after(async () => {
        // Terminate sockets first: wss.close() waits for clients to go away.
        clients.forEach(client => { try { client.terminate(); } catch { } });
        await new Promise(r => relay.wss.close(r));
        await new Promise(r => relay.server.close(r));
    });
    relay.server.listen(0, '127.0.0.1');
    await once(relay.server, 'listening');
    await sleep(60); // let pub/sub subscriptions register on the hub
    return { relay, port: relay.server.address().port, clients };
}

test('cache: memory fallback supports get/set/incr/sets/hashes/delPrefix', async () => {
    const cache = createCache({});
    assert.equal(cache.isRedis(), false);
    await cache.set('a:1', { x: 1 }, 60);
    assert.deepEqual(await cache.get('a:1'), { x: 1 });
    assert.equal(await cache.incr('count', 60), 1);
    assert.equal(await cache.incr('count', 60), 2);
    await cache.sadd('idx', 'tok1', 60);
    assert.deepEqual(await cache.smembers('idx'), ['tok1']);
    await cache.hset('h', 'f', 'v', 60);
    assert.deepEqual(await cache.hgetall('h'), { f: 'v' });
    assert.equal(await cache.setNx('nx', 'first', 60), true);
    assert.equal(await cache.setNx('nx', 'second', 60), false);
    await cache.delPrefix('a:');
    assert.equal(await cache.get('a:1'), null);
    await cache.close();
});

test('cache: two Redis-backed caches share data, and pub/sub does not echo to the publisher', async () => {
    const hub = makeHub();
    const a = createCache({ client: new FakeRedis(hub) });
    const b = createCache({ client: new FakeRedis(hub) });
    assert.equal(a.isRedis(), true);
    await a.set('shared', { v: 42 }, 60);
    assert.deepEqual(await b.get('shared'), { v: 42 });
    assert.equal(await b.incr('counter', 60), 1);
    assert.equal(await a.incr('counter', 60), 2);

    const seenByA = [], seenByB = [];
    await a.subscribe('chan', payload => seenByA.push(payload));
    await b.subscribe('chan', payload => seenByB.push(payload));
    await a.publish('chan', { hello: 'world' });
    await sleep(20);
    assert.deepEqual(seenByB, [{ hello: 'world' }]);
    assert.deepEqual(seenByA, [], 'publisher must not receive its own message');

    const patternSeen = [];
    await b.psubscribe('room:*', (payload, channel) => patternSeen.push([channel, payload]));
    await a.publish('room:42', { kind: 'x' });
    await sleep(20);
    assert.deepEqual(patternSeen, [['room:42', { kind: 'x' }]]);
    await a.close();
    await b.close();
});

test('cache: status() reports backend/readiness and never leaks REDIS_URL credentials', async () => {
    const memory = createCache({});
    assert.deepEqual(memory.status(), { backend: 'memory', ready: false, target: 'in-memory' });
    assert.equal(await memory.ping(), false);
    await memory.close();

    const bogus = createCache({ url: 'redis://user:supersecretvalue@127.0.0.1:6399' });
    const bogusStatus = bogus.status();
    assert.equal(bogusStatus.backend, 'redis');
    assert.equal(bogusStatus.target, 'redis://127.0.0.1:6399');
    assert.ok(!JSON.stringify(bogusStatus).includes('supersecretvalue'), 'status must not contain the password');
    assert.equal(await bogus.ping(), false, 'unreachable redis pings false instead of throwing');
    await bogus.close();
});

test('redis mode: scrum poker room spans two server instances (votes stay hidden until reveal)', async context => {
    const hub = makeHub();
    const one = await startRelay(context, hub);
    const two = await startRelay(context, hub);

    const host = await wsConnect(`ws://127.0.0.1:${one.port}/?mode=poker&room=K7P2QX&host=1`, one.clients);
    context.after(() => host.client.terminate());
    host.send({ type: 'join', id: 'host-1', name: 'Host', deckId: 'fibonacci' });
    const hostJoined = await host.receive(m => m.type === 'poker_state' && m.participants.length === 1);
    assert.equal(hostJoined.hostId, 'host-1');
    await sleep(100); // snapshot publish -> replica on instance 2

    const guest = await wsConnect(`ws://127.0.0.1:${two.port}/?mode=poker&room=K7P2QX`, two.clients);
    context.after(() => guest.client.terminate());
    guest.send({ type: 'join', id: 'guest-1', name: 'Guest' });
    const guestJoined = await guest.receive(m => m.type === 'poker_state' && m.participants.length === 2);
    assert.ok(guestJoined.participants.some(p => p.id === 'host-1'), 'guest on instance 2 sees host from instance 1');

    host.send({ type: 'vote', value: '5' });
    const guestSeesVote = await guest.receive(m => m.type === 'poker_state'
        && m.participants.find(p => p.id === 'host-1') && m.participants.find(p => p.id === 'host-1').voted);
    assert.equal(guestSeesVote.participants.find(p => p.id === 'host-1').vote, null, 'remote vote value stays hidden');

    guest.send({ type: 'vote', value: '8' });
    const hostSeesGuest = await host.receive(m => m.type === 'poker_state'
        && m.participants.find(p => p.id === 'guest-1') && m.participants.find(p => p.id === 'guest-1').voted);
    assert.equal(hostSeesGuest.participants.find(p => p.id === 'guest-1').vote, null);

    host.send({ type: 'reveal' });
    const revealed = await guest.receive(m => m.type === 'poker_state' && m.revealed
        && m.participants.find(p => p.id === 'host-1').vote === '5'
        && m.participants.find(p => p.id === 'guest-1').vote === '8');
    assert.equal(revealed.revealed, true);
});

test('redis mode: file-sharing signaling routes between instances and rejects a wrong room key', async context => {
    const hub = makeHub();
    const one = await startRelay(context, hub);
    const two = await startRelay(context, hub);
    const room = '11111111-2222-4333-8444-555555555555';
    const peerA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const peerB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const key = 'ab'.repeat(32);

    const a = await wsConnect(`ws://127.0.0.1:${one.port}/?mode=files&room=${room}&key=${key}&peer=${peerA}&name=Alice`, one.clients);
    context.after(() => a.client.terminate());
    const b = await wsConnect(`ws://127.0.0.1:${two.port}/?mode=files&room=${room}&key=${key}&peer=${peerB}&name=Bob`, two.clients);
    context.after(() => b.client.terminate());

    await b.receive(m => m.type === 'peers' && m.peers.some(p => p.id === peerA) && m.peers.some(p => p.id === peerB));

    a.send({ type: 'signal', to: peerB, signal: { kind: 'candidate', candidate: 'cand-1' } });
    const signal = await b.receive(m => m.type === 'signal');
    assert.equal(signal.from, peerA);
    assert.equal(signal.signal.candidate, 'cand-1');

    const intruder = new WebSocket(`ws://127.0.0.1:${two.port}/?mode=files&room=${room}&key=${'cd'.repeat(32)}&peer=cccccccc-cccc-4ccc-8ccc-cccccccccccc`);
    const [code] = await once(intruder, 'close');
    assert.equal(code, 1008);
});

test('redis mode: device sync state fans out and a two-instance device commit completes', async context => {
    const hub = makeHub();
    const one = await startRelay(context, hub);
    const two = await startRelay(context, hub);

    async function device(relayInfo, sid) {
        const conn = await wsConnect(`ws://127.0.0.1:${relayInfo.port}/?room=devroom&mode=device`, relayInfo.clients);
        context.after(() => conn.client.terminate());
        conn.send({ _type: 'request_state', _sid: sid, deviceCommit: 1 });
        await conn.receive(m => m._type === 'sync_capabilities');
        return conn;
    }
    const devA = await device(one, 'dev-a');
    const devB = await device(two, 'dev-b');
    await sleep(150); // let both sids land in the shared peers registry

    const empty = { cols: [], cards: {}, scratch: '' };
    const snapshot = { cols: [{ id: 'TODO', label: 'Todo' }], cards: { TODO: [{ id: 'card-a', task: 'Card A', content: 'abc' }] }, scratch: '' };
    const engine = createEngine({ actor: 'desktop', diffChars });
    engine.capture(empty, snapshot);
    devA.send({ _protocol: 2, _sync: { records: engine.getRecords() }, _messageId: 'm1' });
    const ack = await devA.receive(m => m._ack === 'm1');
    await devB.receive(m => m._type === 'sync_state' && m._sync && Object.keys(m._sync.records).length > 0);

    devA.send({ _type: 'device_commit_request', revision: ack._revision, records: ack._sync.records });
    const prepareA = await devA.receive(m => m._type === 'device_commit_prepare');
    const prepareB = await devB.receive(m => m._type === 'device_commit_prepare');
    assert.equal(prepareB.id, prepareA.id);

    devA.send({ _type: 'device_commit_ready', id: prepareA.id });
    devB.send({ _type: 'device_commit_ready', id: prepareA.id });
    const applyA = await devA.receive(m => m._type === 'device_commit_apply');
    const applyB = await devB.receive(m => m._type === 'device_commit_apply');
    assert.deepEqual(applyB.records, applyA.records);

    devA.send({ _type: 'device_commit_applied', id: prepareA.id });
    devB.send({ _type: 'device_commit_applied', id: prepareA.id });
    const completeA = await devA.receive(m => m._type === 'device_commit_status' && m.phase === 'complete');
    assert.equal(completeA.expected, 2);
    assert.equal(completeA.applied, 2);
    await devB.receive(m => m._type === 'device_commit_status' && m.phase === 'complete');
});
