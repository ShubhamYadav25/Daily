'use strict';
/* Shared cache / rate-limit / pub-sub layer.
 *
 * Two backends behind one async interface:
 *  - memory: per-process Map with lazy TTL expiry. Used when no
 *    REDIS_URL (and no injected client) is configured, so a
 *    single-instance deployment gets the DB relief with zero new
 *    infrastructure and exactly the pre-Redis behaviour otherwise.
 *  - redis: ioredis client. Used when REDIS_URL is set (or a client
 *    is injected, as in tests). Every operation fails open to the
 *    memory backend, so a missing/unreachable Redis degrades to
 *    single-process caching instead of errors.
 *
 * Values are JSON. Pub/sub payloads are wrapped with an origin id;
 * a cache never delivers its own publications back to itself. */

const PREFIX = 'daily:';
const CHANNEL_PREFIX = 'daily:';

let warned = false;
function warnOnce(message) {
    if (warned) return;
    warned = true;
    console.warn('[cache] ' + message + ' — falling back to in-process memory cache');
}

let warnedSub = false;
function warnSubOnce(message) {
    if (warnedSub) return;
    warnedSub = true;
    console.warn('[cache] ' + message + ' — ioredis auto-reconnects and resubscribes; pub/sub resumes shortly');
}

let warnedConn = false;
function warnConnOnce(message) {
    if (warnedConn) return;
    warnedConn = true;
    console.warn('[cache] ' + message + ' — ioredis auto-reconnects; commands fall back to memory only during the gap');
}

function patternToRegExp(pattern) {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp('^' + escaped + '$');
}

function createMemoryStore() {
    const entries = new Map(); // key -> {v: string, exp: number|null}
    const sets = new Map(); // key -> {members: Set<string>, exp: number|null}
    const hashes = new Map(); // key -> {fields: Map<string,string>, exp: number|null}
    const live = (map, key) => {
        const hit = map.get(key);
        if (!hit) return null;
        if (hit.exp !== null && hit.exp <= Date.now()) { map.delete(key); return null; }
        return hit;
    };
    return {
        async get(key) { const h = live(entries, key); return h ? h.v : null; },
        async set(key, value, ttlSeconds) {
            entries.set(key, { v: value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
        },
        async setNx(key, value, ttlSeconds) {
            if (live(entries, key)) return false;
            entries.set(key, { v: value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
            return true;
        },
        async del(...keys) { keys.forEach(k => { entries.delete(k); sets.delete(k); hashes.delete(k); }); },
        async keys(pattern) {
            const re = patternToRegExp(pattern);
            const out = [];
            for (const map of [entries, sets, hashes]) {
                for (const key of [...map.keys()]) if (re.test(key) && live(map, key)) out.push(key);
            }
            return [...new Set(out)];
        },
        async incr(key, ttlSeconds) {
            const hit = live(entries, key);
            const next = (hit ? Number(hit.v) || 0 : 0) + 1;
            entries.set(key, { v: String(next), exp: hit && ttlSeconds ? hit.exp : (ttlSeconds ? Date.now() + ttlSeconds * 1000 : null) });
            return next;
        },
        async sadd(key, member, ttlSeconds) {
            let hit = live(sets, key);
            if (!hit) { hit = { members: new Set(), exp: null }; sets.set(key, hit); }
            if (ttlSeconds) hit.exp = Date.now() + ttlSeconds * 1000;
            hit.members.add(String(member));
        },
        async srem(key, ...members) {
            const hit = live(sets, key);
            if (hit) members.forEach(m => hit.members.delete(String(m)));
        },
        async smembers(key) { const hit = live(sets, key); return hit ? [...hit.members] : []; },
        async hset(key, field, value, ttlSeconds) {
            let hit = live(hashes, key);
            if (!hit) { hit = { fields: new Map(), exp: null }; hashes.set(key, hit); }
            if (ttlSeconds) hit.exp = Date.now() + ttlSeconds * 1000;
            hit.fields.set(String(field), String(value));
        },
        async hdel(key, ...fields) {
            const hit = live(hashes, key);
            if (hit) fields.forEach(f => hit.fields.delete(String(f)));
        },
        async hgetall(key) {
            const hit = live(hashes, key);
            return hit ? Object.fromEntries(hit.fields) : {};
        }
    };
}

/* scheme://host:port only — never credentials. Logged at startup and
   exposed via status() so a wrong host/format in REDIS_URL is obvious
   from logs without leaking the password. */
function sanitizeRedisUrl(url) {
    try {
        const u = new URL(url);
        return u.protocol + '//' + u.hostname + ':' + (u.port || '6379');
    } catch { return 'unparseable REDIS_URL'; }
}

function createCache(options) {
    const opts = options || {};
    const instanceId = opts.instanceId || require('crypto').randomBytes(8).toString('hex');
    const memory = createMemoryStore();
    let client = opts.client || opts.redisClient || null;
    let ownedClient = false;
    let target = client ? 'injected client' : 'in-memory';
    if (!client) {
        const url = opts.url || opts.redisUrl || process.env.REDIS_URL || '';
        if (url) {
            target = sanitizeRedisUrl(url);
            console.log('[cache] redis target ' + target);
            try {
                const Redis = require('ioredis');
                client = new Redis(url, {
                    maxRetriesPerRequest: 1,
                    enableOfflineQueue: false,
                    retryStrategy(times) { return Math.min(times * 200, 2000); }
                });
                ownedClient = true;
                client.on('error', error => warnConnOnce('redis error: ' + error.message));
                if (typeof client.once === 'function') {
                    client.once('ready', () => console.log('[cache] redis connected (' + target + ')'));
                }
            } catch (error) {
                warnOnce('ioredis unavailable: ' + error.message);
                client = null;
                target = 'in-memory (ioredis unavailable)';
            }
        }
    }
    const isRedis = () => Boolean(client);

    // Diagnostic snapshot for health endpoints: configured ≠ connected.
    // ready=true only when the client socket completed handshake+AUTH.
    // Clients without a status property (test fakes) count as ready.
    function statusInfo() {
        if (!client) return { backend: 'memory', ready: false, target: 'in-memory' };
        return { backend: 'redis', ready: !client.status || client.status === 'ready', target };
    }
    async function ping() {
        if (!client || typeof client.ping !== 'function') return false;
        try { await client.ping(); return true; } catch { return false; }
    }

    const subClients = [];

    // Periodic PING keeps serverless proxies (e.g. Upstash) from reaping
    // the idle main connection; PING is free/unmetered there. Subscriber
    // duplicates rely on ioredis auto-reconnect + resubscribe instead.
    let keepAliveTimer = null;
    if (client && typeof client.ping === 'function') {
        keepAliveTimer = setInterval(() => { client.ping().catch(() => { }); }, 45000);
        if (typeof keepAliveTimer.unref === 'function') keepAliveTimer.unref();
    }

    // Run fn against Redis, falling back to memory on any failure.
    async function viaRedis(redisFn, memoryFn) {
        if (!client) return memoryFn();
        try { return await redisFn(client); }
        catch (error) { warnOnce('redis command failed: ' + (error && error.message)); return memoryFn(); }
    }
    const k = key => PREFIX + key;

    async function get(key) {
        const raw = await viaRedis(c => c.get(k(key)), () => memory.get(k(key)));
        if (raw == null) return null;
        try { return JSON.parse(raw); } catch { return null; }
    }
    async function set(key, value, ttlSeconds) {
        if (value === undefined) return;
        const raw = JSON.stringify(value);
        await viaRedis(
            c => (ttlSeconds ? c.set(k(key), raw, 'EX', ttlSeconds) : c.set(k(key), raw)),
            () => memory.set(k(key), raw, ttlSeconds));
    }
    async function setNx(key, value, ttlSeconds) {
        const raw = JSON.stringify(value);
        if (!client) return memory.setNx(k(key), raw, ttlSeconds);
        try {
            const args = ttlSeconds ? [k(key), raw, 'EX', ttlSeconds, 'NX'] : [k(key), raw, 'NX'];
            return (await client.set(...args)) === 'OK';
        } catch (error) {
            warnOnce('redis setNx failed: ' + (error && error.message));
            return memory.setNx(k(key), raw, ttlSeconds);
        }
    }
    async function del(...keys) {
        if (!keys.length) return;
        await viaRedis(c => c.del(...keys.map(k)), () => memory.del(...keys.map(k)));
    }
    async function delPrefix(prefix) {
        const pattern = k(prefix) + '*';
        if (!client) { const found = await memory.keys(pattern); if (found.length) await memory.del(...found); return; }
        try {
            let cursor = '0';
            do {
                const [next, found] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
                cursor = String(next);
                if (found.length) await client.del(...found);
            } while (cursor !== '0');
        } catch (error) {
            warnOnce('redis scan failed: ' + (error && error.message));
            const found = await memory.keys(pattern);
            if (found.length) await memory.del(...found);
        }
    }
    async function incr(key, ttlSeconds) {
        return viaRedis(async c => {
            const next = await c.incr(k(key));
            if (next === 1 && ttlSeconds) await c.expire(k(key), ttlSeconds);
            return next;
        }, () => memory.incr(k(key), ttlSeconds));
    }
    async function sadd(key, member, ttlSeconds) {
        await viaRedis(async c => {
            await c.sadd(k(key), String(member));
            if (ttlSeconds) await c.expire(k(key), ttlSeconds);
        }, () => memory.sadd(k(key), member, ttlSeconds));
    }
    async function srem(key, ...members) {
        if (!members.length) return;
        await viaRedis(c => c.srem(k(key), ...members.map(String)), () => memory.srem(k(key), ...members));
    }
    async function smembers(key) {
        return viaRedis(c => c.smembers(k(key)), () => memory.smembers(k(key)));
    }
    async function hset(key, field, value, ttlSeconds) {
        await viaRedis(async c => {
            await c.hset(k(key), String(field), String(value));
            if (ttlSeconds) await c.expire(k(key), ttlSeconds);
        }, () => memory.hset(k(key), field, value, ttlSeconds));
    }
    async function hdel(key, ...fields) {
        if (!fields.length) return;
        await viaRedis(c => c.hdel(k(key), ...fields.map(String)), () => memory.hdel(k(key), ...fields));
    }
    async function hgetall(key) {
        return viaRedis(c => c.hgetall(k(key)), () => memory.hgetall(k(key)));
    }

    async function publish(channel, payload) {
        if (!client) return false;
        try {
            await client.publish(CHANNEL_PREFIX + channel, JSON.stringify({ ...payload, _o: instanceId }));
            return true;
        } catch (error) {
            warnOnce('redis publish failed: ' + (error && error.message));
            return false;
        }
    }

    function parsePayload(raw) {
        try {
            const payload = JSON.parse(raw);
            if (!payload || payload._o === instanceId) return null;
            delete payload._o;
            return payload;
        } catch { return null; }
    }

    // Duplicate (pub/sub) clients are created at server startup, usually
    // before the TLS connection is established. With enableOfflineQueue
    // disabled, subscribing immediately rejects ("Stream isn't writeable")
    // and would never be retried — so wait for 'ready' first. Clients
    // without a status (test fakes) are treated as ready.
    function waitForReady(c, timeoutMs = 10000) {
        if (!c.status || c.status === 'ready') return Promise.resolve();
        if (c.status === 'end') return Promise.reject(new Error('redis connection ended'));
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (typeof c.off === 'function') c.off('ready', onReady);
                reject(new Error('redis connection not ready within ' + timeoutMs + 'ms'));
            }, timeoutMs);
            const onReady = () => { clearTimeout(timer); resolve(); };
            c.once('ready', onReady);
        });
    }

    let closed = false;
    const sleepMs = ms => new Promise(r => setTimeout(r, ms));

    // Subscriptions are registered fire-and-forget at startup while the
    // duplicate client may still be connecting (or getting reset by the
    // serverless proxy). ioredis keeps reconnecting underneath, so retry
    // wait+subscribe with backoff until it sticks or the cache closes —
    // a one-shot attempt would leave pub/sub dead until restart.
    async function subscribeWithRetry(sub, doSubscribe) {
        let attempt = 0;
        while (!closed) {
            attempt += 1;
            try {
                await waitForReady(sub, 5000);
                await doSubscribe();
                return true;
            } catch (error) {
                warnSubOnce('redis subscription pending: ' + (error && error.message));
                await sleepMs(Math.min(1000 * attempt, 5000));
            }
        }
        return false;
    }

    async function subscribe(channel, handler) {
        if (!client || typeof client.duplicate !== 'function') return () => { };
        const sub = client.duplicate();
        subClients.push(sub);
        sub.on('error', error => warnSubOnce('redis subscribe error: ' + (error && error.message)));
        sub.on('message', (chan, raw) => {
            const payload = parsePayload(raw);
            if (payload) handler(payload, channel);
        });
        await subscribeWithRetry(sub, () => sub.subscribe(CHANNEL_PREFIX + channel));
        return async () => { try { await sub.unsubscribe(); sub.disconnect(); } catch { } };
    }

    async function psubscribe(pattern, handler) {
        if (!client || typeof client.duplicate !== 'function') return () => { };
        const sub = client.duplicate();
        subClients.push(sub);
        sub.on('error', error => warnSubOnce('redis subscribe error: ' + (error && error.message)));
        sub.on('pmessage', (pat, chan, raw) => {
            const payload = parsePayload(raw);
            if (!payload) return;
            const stripped = chan.startsWith(CHANNEL_PREFIX) ? chan.slice(CHANNEL_PREFIX.length) : chan;
            handler(payload, stripped);
        });
        await subscribeWithRetry(sub, () => sub.psubscribe(CHANNEL_PREFIX + pattern));
        return async () => { try { await sub.punsubscribe(); sub.disconnect(); } catch { } };
    }

    async function close() {
        closed = true;
        if (keepAliveTimer) clearInterval(keepAliveTimer);
        for (const sub of subClients.splice(0)) { try { sub.disconnect(); } catch { } }
        if (ownedClient && client) { try { client.disconnect(); } catch { } }
    }

    return {
        get, set, setNx, del, delPrefix, incr,
        sadd, srem, smembers, hset, hdel, hgetall,
        publish, subscribe, psubscribe,
        isRedis, status: statusInfo, ping, close, instanceId
    };
}

module.exports = { createCache, createMemoryStore };
