'use strict';
/* One-command Redis connectivity diagnostics.
 * Run from Backend/:  node scripts/check-redis.js
 * Reads REDIS_URL from Backend/.env (same loader as server.js) or the
 * environment. Prints ONLY scheme/host/port — never the password — so
 * the output is safe to paste into a chat/issue. */
const { loadEnvFile } = require('../server');
loadEnvFile();

const url = process.env.REDIS_URL || '';
if (!url) {
    console.log('FAIL: REDIS_URL is not set (checked environment and Backend/.env)');
    process.exit(1);
}

let parsed = null;
try { parsed = new URL(url); } catch { /* handled below */ }
if (!parsed) {
    console.log('FAIL: REDIS_URL is not a parseable URL');
    process.exit(1);
}
const target = parsed.protocol + '//' + parsed.hostname + ':' + (parsed.port || '6379');
const secret = parsed.password ? decodeURIComponent(parsed.password) : '';
const redact = text => (secret ? String(text).split(secret).join('****') : String(text));

console.log('target:    ' + target);
console.log('protocol:  ' + parsed.protocol + (parsed.protocol === 'rediss:' ? ' (TLS, correct for Upstash)' : '  <-- WARNING: Upstash TCP requires rediss:// (TLS)'));
console.log('username:  ' + (parsed.username || '(none — Upstash expects default:<token>)'));
console.log('password:  ' + (secret ? 'present (' + secret.length + ' chars)' : '(none — Upstash requires default:<token>@)'));
if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
    console.log('FAIL: this is the REST URL — ioredis needs the TLS endpoint: rediss://default:<token>@<host>:6379');
    process.exit(1);
}

const { createCache } = require('../cache');
const cache = createCache({ url });

const withTimeout = (promise, label, ms = 8000) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timed out after ' + ms + 'ms')), ms))
]);

async function step(label, fn) {
    try {
        const result = await withTimeout(Promise.resolve().then(fn), label);
        console.log('PASS  ' + label + (result !== undefined ? ' -> ' + JSON.stringify(result) : ''));
        return true;
    } catch (error) {
        console.log('FAIL  ' + label + ' -> ' + redact(error && error.message));
        return false;
    }
}

(async () => {
    // NOTE: cache set/get/incr fail open to memory, so they "succeed" even
    // with Redis down. Only ping() (no fallback) and status().ready prove
    // a real connection — every step below requires ready === true.
    const requireReady = () => {
        if (!cache.status().ready) throw new Error('not connected (ready=false) — value would only exist in memory fallback');
    };
    const results = [];
    await step('wait for connection ready', async () => {
        const deadline = Date.now() + 15000;
        while (!cache.status().ready && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 250));
        }
        if (!cache.status().ready) throw new Error('still not ready after 15s (see [cache] errors above)');
        return 'ready';
    });
    const pingOk = await step('ping (connect + AUTH + TLS)', async () => {
        const ok = await cache.ping();
        if (!ok) throw new Error('ping returned false — connection never became ready (see [cache] errors above)');
        return 'PONG';
    });
    results.push(pingOk);
    results.push(await step('set healthcheck key', async () => { requireReady(); await cache.set('healthcheck', { at: Date.now() }, 60); requireReady(); }));
    results.push(await step('get healthcheck key back', async () => {
        requireReady();
        const value = await cache.get('healthcheck');
        if (!value || !value.at) throw new Error('key missing or wrong shape: ' + JSON.stringify(value));
        return 'found';
    }));
    results.push(await step('incr counter (rate-limit path)', async () => { requireReady(); return cache.incr('healthcheck:counter', 60); }));
    results.push(await step('psubscribe ready (area 9 path)', async () => {
        const unsubscribe = await cache.psubscribe('healthcheck:*', () => { });
        await unsubscribe();
        return 'subscribed';
    }));
    console.log('status:  ' + JSON.stringify(cache.status()));
    await cache.close();
    const ok = pingOk && results[1] && results[2];
    console.log(ok
        ? '\nRESULT: Redis reachable and authenticated. If the Upstash console still shows 0 reads/writes, you are looking at a different database than this endpoint — compare the host above with the console database you opened.'
        : '\nRESULT: Redis NOT usable with this REDIS_URL — see FAIL lines above. Most common causes: redis:// instead of rediss://, REST https URL instead of TLS endpoint, or missing/wrong default:<token> password.');
    process.exit(ok ? 0 : 1);
})().catch(error => {
    console.log('FAIL  unexpected: ' + redact(error && error.message));
    process.exit(1);
});
